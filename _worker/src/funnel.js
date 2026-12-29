// Conversion-Trichter der Buchungsseite: Termin ausgewählt → Daten eingegeben → gebucht.
//
// Gespeichert werden ausschließlich anonyme Tageszähler (Tag, Stufe, Anzahl, dazu die Stunde des ersten gezählten
// Ereignisses für „gezählt seit“) – keine IP, kein Besucher-Kennzeichen, keine Buchungsdaten, kein genauer Zeitpunkt.
// Gezählt wird pro Seitenaufruf (wie „Sitzungen“ bei Shopify), nicht pro eindeutiger Person:
//   'slot' = erste Terminauswahl eines Seitenaufrufs,
//   'form' = mit der Eingabe des Namens begonnen (je gewähltem Termin einmal, also höchstens zweimal je Seitenaufruf,
//            wenn jemand nach dem Tippen noch den Termin wechselt).
// Beides sind Untergrenzen: Signale, die die Push-Bremse je Besucher (3 bzw. 2 in 10 Min.) verwirft, fehlen auch hier.
// „Gebucht“ wird nicht mitgezählt, sondern beim Abruf aus den Buchungen ermittelt – der Buchungs- und Bezahlweg
// bleibt dadurch unberührt.
//
// db = D1-Datenbank (env.DB). Die Zeit-Helfer kommen vom Aufrufer, damit dieses Modul für sich testbar bleibt.

export const FUNNEL_STAGES = ['slot', 'form'];

// Einen Tageszähler um eins erhöhen. day = JJJJ-MM-TT (deutsche Zeit), nowIso = Zeitpunkt des Ereignisses (ISO, UTC).
// Abgelegt wird davon nur die volle Stunde – der genaue Zeitpunkt eines einzelnen Besuchs wird nicht gespeichert.
export async function funnelCount(db, stage, day, nowIso) {
  if (!FUNNEL_STAGES.includes(stage)) return;
  await db.prepare('INSERT INTO funnel_days (day, stage, n, first_at) VALUES (?, ?, 1, ?) ON CONFLICT(day, stage) DO UPDATE SET n = n + 1')
    .bind(day, stage, `${String(nowIso).slice(0, 13)}:00:00.000Z`).run();
}

// Zahlen für den Admin: { today, since, total: { slot, form, booked }, days: [{ day, slot, form, booked }] } (Tage aufsteigend).
// dayOf(iso) → JJJJ-MM-TT in deutscher Zeit (oder null). since = erster gezählter Tag; davor liegende Buchungen zählen nicht mit,
// weil es für sie keine Vorstufen gibt (sonst wäre die Quote sinnlos).
// Fehlt die Tabelle noch (Migration 028 nicht eingespielt), kommt die leere Antwort; jeder andere Datenbankfehler wird
// weitergereicht (→ 500), damit der Admin seine zuletzt geladenen Zahlen behält statt fälschlich „0“ zu sehen.
export async function funnelData(db, today, dayOf) {
  const empty = { today, since: null, total: { slot: 0, form: 0, booked: 0 }, days: [] };
  let rows;
  try { rows = (await db.prepare('SELECT day, stage, n, first_at FROM funnel_days').all()).results || []; }
  catch (e) { if (/no such table/i.test(String((e && e.message) || e))) return empty; throw e; }
  rows = rows.filter((r) => FUNNEL_STAGES.includes(r.stage) && typeof r.day === 'string' && Number(r.n) > 0);
  if (!rows.length) return empty;

  const days = new Map();
  const at = (day) => { if (!days.has(day)) days.set(day, { day, slot: 0, form: 0, booked: 0 }); return days.get(day); };
  for (const r of rows) at(r.day)[r.stage] += Number(r.n);

  // Beginn der Zählung: früheste (volle) Stunde eines gezählten Ereignisses
  const sinceAt = rows.map((r) => r.first_at).filter((v) => typeof v === 'string' && v).sort()[0] || '';
  const since = rows.map((r) => r.day).sort()[0];

  // Verbindliche Kundenbuchungen seit Beginn der Zählung, eine je Buchungsvorgang (mehrere Fahrzeuge = eine Buchung),
  // am Tag der Buchung. Nicht mitgezählt: vom Admin angelegte Termine (kein terms_version), Sperren, unbezahlte
  // Reservierungen und offene Anfragen. Später stornierte echte Buchungen bleiben eine Buchung.
  // Bewusst nur über created_at – nie über date/hour (geparkte Termine tragen dort einen Platzhalter).
  const [bk, cx] = await Promise.all([
    db.prepare("SELECT code, group_code, created_at FROM bookings WHERE terms_version IS NOT NULL AND status NOT IN ('reserviert', 'anfrage', 'blockiert') AND created_at >= ?").bind(sinceAt).all(),
    db.prepare("SELECT code, created_at, snapshot FROM cancellations WHERE reason = 'storniert' AND COALESCE(status_before, '') NOT IN ('reserviert', 'anfrage') AND created_at >= ?").bind(sinceAt).all(),
  ]);
  const seen = new Set();
  const book = (key, createdAt) => {
    if (!key || seen.has(key)) return;
    const day = dayOf(createdAt);
    if (!day || day < since) return;
    seen.add(key);
    at(day).booked += 1;
  };
  for (const b of bk.results || []) book(b.group_code || b.code, b.created_at);
  for (const c of cx.results || []) {
    let snap = null;
    try { snap = c.snapshot ? JSON.parse(c.snapshot) : null; } catch { snap = null; }
    if (!snap || !snap.terms_version) continue; // ohne Schnappschuss nicht als Kundenbuchung erkennbar
    book(snap.group_code || c.code, c.created_at);
  }

  const list = [...days.values()].sort((a, b) => a.day.localeCompare(b.day));
  const total = list.reduce((t, d) => ({ slot: t.slot + d.slot, form: t.form + d.form, booked: t.booked + d.booked }), { slot: 0, form: 0, booked: 0 });
  return { today, since, total, days: list };
}
