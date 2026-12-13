#!/usr/bin/env node
// Erzeugt assets/apps/apps.json + assets/apps/icons/* für den Apps-Tab der Startseite.
// Quelle: die öffentlichen App-Repos, aus denen der MGU-Store installiert.
// Aufruf: node tools/apps/build.mjs   (GITHUB_TOKEN optional, gegen das API-Limit)
// Schreibt nur, wenn sich etwas geändert hat; "updated" bleibt sonst stehen.
import { readFile, writeFile, mkdir, readdir, unlink } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const OUT_DIR = join(ROOT, "assets", "apps");
const ICON_DIR = join(OUT_DIR, "icons");
const OUT = join(OUT_DIR, "apps.json");

// repo, Autor (Anzeige), HMI-Ersatz falls app.json kein mguHmi hat (per README belegt)
const SOURCES = [
  { repo: "cauliflowermossgrape/idrive7-apps", author: "cauliflowermossgrape" },
  { repo: "IterioDev/car-apps", author: "IterioDev" },
  { repo: "bimmer-lab/apps", author: "bimmer-lab", hmi: ["ID7"] },          // README: iDrive 7 (MGU)
  { repo: "JustAnotherPU/ridetube", author: "JustAnotherPU", hmi: ["ID7"] }, // RideTube für iDrive 7
  { repo: "waliworld/BeeMTube", author: "waliworld", hmi: ["ID8"] },         // Remake für iDrive 8
  { repo: "robertnisipeanu/idrive-apps", author: "robertnisipeanu", hmi: ["ID7"] } // Waze: README iDrive 7
];
// Werkzeuge/Bibliotheken, die keine eigene App-Kachel sind
const SKIP = new Set([]);

const headers = { "User-Agent": "vectratech-apps-build", Accept: "application/vnd.github+json" };
if (process.env.GITHUB_TOKEN) headers.Authorization = "Bearer " + process.env.GITHUB_TOKEN;

async function get(url, as = "json") {
  for (let i = 0; i < 3; i++) {
    const r = await fetch(url, { headers });
    if (r.ok) return as === "json" ? r.json() : Buffer.from(await r.arrayBuffer());
    if (r.status === 404) return null;
    if (i === 2) throw new Error(url + " -> " + r.status);
    await new Promise(res => setTimeout(res, 1500 * (i + 1)));
  }
}

const clean = s => String(s || "").replace(/\s+/g, " ").trim();
function shortText(s) {
  s = clean(s);
  const cut = s.search(/[.;:](\s|$)/);
  if (cut > 30) s = s.slice(0, cut);
  if (s.length > 120) s = s.slice(0, 117).replace(/\s+\S*$/, "") + " …";
  return s;
}

async function main() {
  const texts = JSON.parse(await readFile(join(ROOT, "tools", "apps", "texts.json"), "utf8"));
  await mkdir(ICON_DIR, { recursive: true });
  const apps = [];
  const icons = new Set();
  for (const src of SOURCES) {
    const info = await get(`https://api.github.com/repos/${src.repo}`);
    if (!info) { console.warn("Repo fehlt:", src.repo); continue; }
    const br = info.default_branch;
    const tree = await get(`https://api.github.com/repos/${src.repo}/git/trees/${br}?recursive=1`);
    const paths = tree.tree.map(t => t.path);
    const manifests = paths.filter(p => /^apps\/[^/]+\/(mgu-)?app\.json$/.test(p));
    for (const mf of manifests) {
      const dir = mf.replace(/\/[^/]+$/, "");
      // Gibt es app.json und mgu-app.json, zählt app.json
      if (mf.endsWith("mgu-app.json") && paths.includes(dir + "/app.json")) continue;
      const m = await get(`https://raw.githubusercontent.com/${src.repo}/${br}/${mf}`);
      if (!m || !m.id || SKIP.has(m.id)) continue;
      let title = clean(m.title || m.name);
      let desc = clean(m.description);
      if (!title) { // mgu-app.json hat keinen Titel: aus locales/en.json oder README
        const en = await get(`https://raw.githubusercontent.com/${src.repo}/${br}/${dir}/locales/en.json`).catch(() => null);
        title = clean(en && (en.title || en.app_title || en.appTitle)) || m.id.replace(/^[a-z]+_/, "").replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase());
      }
      let hmi = Array.isArray(m.mguHmi) ? m.mguHmi : m.mguHmi ? [m.mguHmi] : null;
      if (!hmi || !hmi.length) hmi = src.hmi || ["ID7", "ID8"];
      hmi = ["ID7", "ID8"].filter(h => hmi.includes(h));
      if (!hmi.length) continue;
      const iconPath = ["png", "svg"].map(e => `${dir}/icon.${e}`).find(p => paths.includes(p));
      let icon = "";
      if (iconPath) {
        const buf = await get(`https://raw.githubusercontent.com/${src.repo}/${br}/${iconPath}`, "buf");
        if (buf && buf.length < 400000) {
          const ext = iconPath.split(".").pop();
          const name = `${m.id}.${ext}`;
          const file = join(ICON_DIR, name);
          let old = null; try { old = await readFile(file); } catch {}
          if (!old || !old.equals(buf)) await writeFile(file, buf);
          icons.add(name);
          icon = `assets/apps/icons/${name}?v=${createHash("sha1").update(buf).digest("hex").slice(0, 8)}`;
        }
      }
      const t = texts[m.id] || {};
      if (t.title) title = t.title;
      apps.push({
        id: m.id, title, version: clean(m.version), hmi,
        de: t.de || null, en: t.en || shortText(desc),
        author: src.author, url: `https://github.com/${src.repo}/tree/${br}/${dir}`, icon
      });
    }
  }
  if (apps.length < 10) throw new Error("Nur " + apps.length + " Apps gefunden – breche ab, alte Liste bleibt.");
  apps.sort((a, b) => a.title.localeCompare(b.title, "en", { sensitivity: "base" }) || a.author.localeCompare(b.author));

  // alte Icons von verschwundenen Apps entfernen
  for (const f of await readdir(ICON_DIR)) if (!icons.has(f)) await unlink(join(ICON_DIR, f));

  let prev = null; try { prev = JSON.parse(await readFile(OUT, "utf8")); } catch {}
  const same = prev && JSON.stringify(prev.apps) === JSON.stringify(apps);
  const today = new Date().toISOString().slice(0, 10);
  const data = { updated: same ? prev.updated : today, count: apps.length, apps };
  if (!same) await writeFile(OUT, JSON.stringify(data, null, 1) + "\n");
  console.log(same ? "Keine Änderung" : "Aktualisiert", "-", apps.length, "Apps",
    "(ID7:", apps.filter(a => a.hmi.includes("ID7")).length + ", ID8:", apps.filter(a => a.hmi.includes("ID8")).length + ")");
  const missing = apps.filter(a => !a.de).map(a => a.id);
  if (missing.length) console.log("Ohne deutschen Kurztext (tools/apps/texts.json):", missing.join(", "));
}
main().catch(e => { console.error(e); process.exit(1); });
