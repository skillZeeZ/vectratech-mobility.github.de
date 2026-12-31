// VectraTech Terminbuchung – Cloudflare Worker + D1 (Backend für die GitHub-Pages-Seite)
// Port von ../server.js. Unterschiede: Zeitzone per Intl (Worker laufen in UTC), Admin-Login per
// signiertem Bearer-Token (Cookies gehen zwischen github.io und workers.dev nicht), Rate-Limits in D1.
import { LANGS, LOCALES, LANG_NAMES_DE, normLang, m } from './mail-i18n.js';
const mailText = m; // in handle() gibt es eine lokale Variable m
// Mails per Resend (SMTP-Fallback), Zahlung per SumUp Hosted Checkout (im Voraus; vor Ort mit Karte).
import { WorkerMailer } from 'worker-mailer';
// AGB und Widerrufsbelehrung als PDF (Base64) für die Bestätigungsmail; erzeugt mit tools/recht/build.mjs
import { LEGAL_PDFS } from './legal-pdf.js';
import { parseAmountCents, stripeRefundTarget, stripePerformRefund, sumupRefundTarget, sumupPerformRefund } from './refund.js';
import { funnelCount, funnelData } from './funnel.js';

const CONFIG = {
  businessName: 'VectraTech',
  // Öffnungszeiten pro Wochentag (0 = Sonntag … 6 = Samstag): [ersteStunde, Ende) — Ende exklusiv, letzter Slot ist Ende-1 Uhr
  openingHours: { 0: [10, 20], 1: [10, 20], 2: [10, 20], 3: [10, 20], 4: [10, 20], 5: [10, 20], 6: [10, 20] },
  bookingHorizonDays: 60,
  minLeadMinutes: 3 * 60, // Standard-Vorlaufzeit (frühester buchbarer Termin ab jetzt); im Admin änderbar (Tabelle settings)
  timezone: 'Europe/Berlin',
  // Buchbare Leistungen (id -> Text + Preis in €). Die ids werden gespeichert, also nicht nachträglich umbenennen.
  // Ein neuer Preis gilt nur für neue Buchungen: Der Listenpreis wird bei der Buchung festgeschrieben (list_price).
  // needsVin: VIN Pflicht · lc: bekommt nach Zahlung die LiveCockpit-Freischaltung (Fullscreen View)
  // request: wird erst als Anfrage gebucht (Status 'anfrage'): wir prüfen die VIN, bezahlt wird erst nach der Freigabe
  // base: Kombi aus Store-Installation + Remote Start (auf der Seite ein Häkchen unter der Store-Leistung)
  // noteKey: Hinweis unter der Leistung auf der Buchungsseite · mailNote: Hinweis hinter der Leistung in Mails
  services: {
    // CarPlay & Android Auto für ältere BMW: feste Buchung mit Zahlung wie die Store-Leistungen (VIN Pflicht, damit wir vor dem Termin prüfen können)
    carplay_id3_6: { label: 'CarPlay & Android Auto für iDrive 3 bis 6 (CIC, NBT, NBT EVO)', price: 79, needsVin: true,
      note: "Bei iDrive 5 und 6 muss CarPlay schon freigeschaltet sein, bei iDrive 3 geht es nur mit dem 8,8-Zoll-Bildschirm. Passt dein BMW nicht, bekommst du dein Geld zurück",
      noteEn: "With iDrive 5 and 6, CarPlay must already be activated; with iDrive 3 it only works with the 8.8-inch screen. If your BMW isn't compatible, you get your money back", noteKey: 'noteCarplay', reqKey: 'requirementsCarplay' },
    mgu_standard: { label: 'Installation MGU-Store inkl. CarPlay & Android Auto Standard View', price: 89 },
    mgu_fullscreen: { label: 'Installation MGU-Store inkl. CarPlay & Android Auto Fullscreen View (nur iDrive 7)', price: 119, needsVin: true, lc: true },
    fullscreen_only: { label: 'Freischaltung CarPlay & Android Auto Fullscreen View (nur iDrive 7)', price: 45, needsVin: true, lc: true,
      note: 'Voraussetzung: MGU-Store ist bereits installiert', noteEn: 'Requires MGU-Store to be installed already', noteKey: 'noteMguStore', mailNote: 'noteMguStore' },
    // Remote Start (Motor-Fernstart), nur BMW G-Reihe mit Benzinmotor (und nicht alle): einzeln 299 €, zusammen mit der Store-Installation insgesamt 329 € (Standard) bzw. 350 € (Fullscreen)
    remote_start: { label: 'Remote Start (nur BMW G-Reihe, Benziner)', price: 299, needsVin: true, request: true,
      note: 'Nur Benziner der G-Reihe, aber auch nicht alle – wir prüfen vorab anhand der VIN, ob dein BMW kompatibel ist. Bezahlt wird erst nach unserer Bestätigung',
      noteEn: 'Petrol G series only, and not all of them – we check compatibility using your VIN first. You only pay after we confirm', noteKey: 'noteRemoteStart' },
    mgu_standard_rs: { label: 'Installation MGU-Store inkl. CarPlay & Android Auto Standard View + Remote Start (nur G-Reihe, Benziner)', price: 329,
      needsVin: true, request: true, base: 'mgu_standard' },
    mgu_fullscreen_rs: { label: 'Installation MGU-Store inkl. CarPlay & Android Auto Fullscreen View (nur iDrive 7) + Remote Start (nur G-Reihe, Benziner)', price: 350,
      needsVin: true, lc: true, request: true, base: 'mgu_fullscreen' },
  },
  rescheduleCutoffHours: 24, // Kunden können bis so viele Stunden vor dem Termin selbst verschieben
  // Mit aktivierter Online-Zahlung wird ein Slot erst nach erfolgter Zahlung gebucht. Bis dahin ist er
  // so lange reserviert; danach wird die Reservierung verworfen (SumUp-Checkout läuft zur selben Zeit ab).
  paymentHoldMinutes: 30,
};
const SERVICE_EN = {
  carplay_id3_6: 'CarPlay & Android Auto for iDrive 3 to 6 (CIC, NBT, NBT EVO)',
  mgu_standard: 'MGU-Store installation incl. CarPlay & Android Auto Standard View',
  mgu_fullscreen: 'MGU-Store installation incl. CarPlay & Android Auto Fullscreen View (iDrive 7 only)',
  fullscreen_only: 'CarPlay & Android Auto Fullscreen View unlock (iDrive 7 only)',
  remote_start: 'Remote Start (BMW G series only)',
  mgu_standard_rs: 'MGU-Store installation incl. CarPlay & Android Auto Standard View + Remote Start (G series only)',
  mgu_fullscreen_rs: 'MGU-Store installation incl. CarPlay & Android Auto Fullscreen View (iDrive 7 only) + Remote Start (G series only)',
};
const serviceLabel = (id, lang) => (!CONFIG.services[id] ? '' : lang ? m(normLang(lang), `svc_${id}`) : CONFIG.services[id].label);
const servicePrice = (id) => CONFIG.services[id]?.price || 0;
// Sonstige Leistung: nur im Admin angelegt, nicht in CONFIG.services (also nie auf der Buchungsseite).
// Titel steht in custom_title, der Preis in list_price (price_service = 'custom').
const CUSTOM = 'custom';
const CUSTOM_LABEL = 'Sonstige Leistung';
// Name der Leistung einer Buchung (für Mails, Admin, CSV, Kalender, Bezahlseite)
const svcName = (b, lang) => (b?.service === CUSTOM ? (b.custom_title || CUSTOM_LABEL) : serviceLabel(b?.service, lang));
// Gutscheine liegen in der Tabelle coupons (im Admin verwaltbar). Der Rabatt wird bei der Buchung festgeschrieben
// (coupon_discount, coupon_service): spätere Änderungen am Code ändern bestehende Buchungen nicht. Wechselt die
// Leistung einer Buchung, entfällt der Rabatt. min_vehicles: Gutschein gilt erst ab so vielen Fahrzeugen in einer Buchung
// (zählt alle Fahrzeuge; der Rabatt bleibt einmal pro Buchung). Fällt eine Buchung später darunter, bleibt der Rabatt.
const normCoupon = (code) => String(code || '').toUpperCase().replace(/\s/g, '').slice(0, 30);
const COUPON_RE = /^[A-Z0-9_-]{3,30}$/;
const COUPON_USED = "status IN ('anfrage', 'reserviert', 'offen', 'erledigt', 'nicht_erschienen')";
// Gutschein für eine Leistung: auch für die Kombi mit Remote Start, wenn er für die Store-Leistung gilt
const couponFits = (c, id) => Boolean(c && id && (c.services.includes(id) || (CONFIG.services[id]?.base && c.services.includes(CONFIG.services[id].base))));
const couponRow = (r) => (r ? { code: r.code, amount: Number(r.amount), services: String(r.services || '').split(',').filter(Boolean), active: Boolean(r.active),
  validUntil: r.valid_until || null, maxUses: r.max_uses == null ? null : Number(r.max_uses), minVehicles: Number(r.min_vehicles) > 1 ? Number(r.min_vehicles) : null,
  note: r.note || '', createdAt: r.created_at, uses: Number(r.uses || 0) } : null);
const couponMinText = (L, n) => tr(L, `Dieser Gutscheincode gilt erst ab ${n} Fahrzeugen in einer Buchung.`, `This voucher code only applies to bookings with at least ${n} vehicles.`);
// Einlösbarer Gutschein (aktiv, nicht abgelaufen, Kontingent frei) oder null
async function loadCoupon(env, code) {
  const c = normCoupon(code);
  if (!COUPON_RE.test(c)) return null;
  const r = couponRow(await env.DB.prepare(`SELECT c.*, (SELECT COUNT(*) FROM bookings b WHERE b.coupon = c.code AND b.${COUPON_USED}) AS uses FROM coupons c WHERE c.code = ?`).bind(c).first().catch(() => null));
  if (!r || !r.active || (r.validUntil && r.validUntil < todayYMD()) || (r.maxUses != null && r.uses >= r.maxUses)) return null;
  return r;
}
// Admin: Gutschein nachträglich bzw. beim Anlegen. Der Inhaber darf auch inaktive, abgelaufene oder ausgeschöpfte Codes
// eintragen (Kulanz) – das steht dann im Protokoll; die Leistung muss aber passen.
async function adminCoupon(env, code, service) {
  const c = normCoupon(code);
  if (!COUPON_RE.test(c)) return { error: 'Ungültiger Gutscheincode.' };
  const r = couponRow(await env.DB.prepare(`SELECT c.*, (SELECT COUNT(*) FROM bookings b WHERE b.coupon = c.code AND b.${COUPON_USED}) AS uses FROM coupons c WHERE c.code = ?`).bind(c).first());
  if (!r) return { error: `Gutschein ${c} gibt es nicht.` };
  if (!couponFits(r, service)) return { error: `Gutschein ${c} gilt nicht für ${serviceLabel(service) || 'diese Leistung'}.` };
  const notes = [];
  if (!r.active) notes.push('inaktiv');
  if (r.validUntil && r.validUntil < todayYMD()) notes.push('abgelaufen');
  if (r.maxUses != null && r.uses >= r.maxUses) notes.push('Kontingent ausgeschöpft');
  return { coupon: r, discount: Math.min(r.amount, servicePrice(service)), note: notes.length ? ` (trotz ${notes.join(', ')})` : '' };
}
const bookingDiscount = (b) => (b.coupon && b.coupon_service === b.service ? Number(b.coupon_discount) || 0 : 0);
// Listenpreis dieser Buchung: bei der Buchung festgeschrieben (list_price, price_service). Wechselt die Leistung, gilt der aktuelle Preis
const listPrice = (b) => (b.list_price != null && b.price_service === b.service ? Number(b.list_price) : servicePrice(b.service));
// Preis dieser Buchung (Listenpreis abzüglich Gutschein) – Grundlage für Zahlung, Mails, Admin und Statistik
const bookingPrice = (b) => Math.max(0, listPrice(b) - bookingDiscount(b));
const euro = (n) => `${Number.isInteger(Number(n)) ? Number(n) : Number(n).toFixed(2).replace('.', ',')} €`;
const SESSION_MS = 12 * 3_600_000;
// anfrage: Remote-Start-Anfrage, Slot blockiert, noch nicht bezahlbar (erst nach Freigabe im Admin → reserviert mit approved_at)
const STATUSES = ['anfrage', 'reserviert', 'offen', 'erledigt', 'nicht_erschienen', 'blockiert'];
// Noch kein bestätigter Auftrag (Anfrage oder wartet auf Zahlung)
const unconfirmed = (b) => b.status === 'anfrage' || b.status === 'reserviert';
const VIN_RE = /^[A-HJ-NPR-Z0-9]{17}$/; // 17 Zeichen, ohne I, O, Q
// Länder für die Rechnungsadresse: alle (ISO-Codes inkl. Kosovo XK)
const COUNTRIES = 'AD AE AF AG AI AL AM AO AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GT GU GW GY HK HN HR HT HU ID IE IL IM IN IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW'.split(' ');
// Länder ohne Postleitzahlsystem: PLZ darf leer bleiben
const NO_ZIP = 'AE AG AO AW BF BI BJ BO BS BW BZ CD CF CG CI CK CM DJ DM ER FJ GA GD GH GM GQ GY HK KI KM KN KP LY ML MO MR MW NR NU QA RW SB SC SL SR SS ST SY TD TG TK TL TO TV UG VU YE ZW'.split(' ');
const STATE_REQUIRED = ['US', 'CA', 'AU'];
const ZIP_RE = { DE: /^\d{5}$/, AT: /^\d{4}$/, CH: /^\d{4}$/, LI: /^\d{4}$/, US: /^\d{5}(-\d{4})?$/, AU: /^\d{4}$/, CA: /^[A-Z]\d[A-Z] ?\d[A-Z]\d$/i };
const countryName = (code) => { try { return new Intl.DisplayNames(['de'], { type: 'region' }).of(code) || code; } catch { return code; } };
// Kurze API-Meldungen: Deutsch für 'de', sonst Englisch. Mailtexte kommen aus mail-i18n.js.
const tr = (lang, de, en) => (!lang || lang === 'de' ? de : en);

// ───────────────────────── Zeit (immer deutsche Zeit) ─────────────────────────
const pad = (n) => String(n).padStart(2, '0');
const berlinFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: CONFIG.timezone, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});
function berlinParts(ms) {
  const o = {};
  for (const p of berlinFmt.formatToParts(new Date(ms))) o[p.type] = p.value;
  return { y: +o.year, m: +o.month, d: +o.day, h: +o.hour, min: +o.minute, s: +o.second };
}
const todayYMD = () => { const p = berlinParts(Date.now()); return `${p.y}-${pad(p.m)}-${pad(p.d)}`; };

// Epoch-ms für eine deutsche Uhrzeit (berücksichtigt Sommer-/Winterzeit)
function berlinEpoch(ymd, hour) {
  const [y, m, d] = ymd.split('-').map(Number);
  let t = Date.UTC(y, m - 1, d, hour);
  for (let i = 0; i < 2; i++) {
    const p = berlinParts(t);
    const offset = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s) - t;
    t = Date.UTC(y, m - 1, d, hour) - offset;
  }
  return t;
}

function parseYMD(str) {
  if (typeof str !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return null;
  const [y, m, d] = str.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
  return t; // Mitternacht UTC dieses Kalendertags – nur für Kalender-Arithmetik
}
const ymdOf = (t) => `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
const addDays = (ymd, n) => { const t = parseYMD(ymd); t.setUTCDate(t.getUTCDate() + n); return ymdOf(t); };
const fmtDE = (ymd) => { const [y, m, d] = ymd.split('-'); return `${d}.${m}.${y}`; };

function dayInfo(dateStr, { ignoreHorizon = false } = {}) {
  const date = parseYMD(dateStr);
  if (!date) return { error: 'Ungültiges Datum.' };
  const today = todayYMD();
  if (dateStr < today) return { error: 'Datum liegt in der Vergangenheit.' };
  if (!ignoreHorizon && dateStr > addDays(today, CONFIG.bookingHorizonDays))
    return { error: 'Datum liegt außerhalb des Buchungszeitraums.' };
  return { hours: CONFIG.openingHours[date.getUTCDay()] };
}

// Vorlaufzeit in Minuten: Admin-Einstellung aus D1, sonst CONFIG-Standard
const LEAD_MAX_MIN = 14 * 24 * 60;
async function leadMinutes(env) {
  try {
    const r = await env.DB.prepare("SELECT value FROM settings WHERE key = 'lead_minutes'").first();
    const n = Number(r?.value);
    if (r && Number.isInteger(n) && n >= 0 && n <= LEAD_MAX_MIN) return n;
  } catch { /* Tabelle fehlt noch → Standard */ }
  return CONFIG.minLeadMinutes;
}

async function slotsFor(env, dateStr, opts) {
  const info = dayInfo(dateStr, opts);
  if (info.error) return info;
  if (!info.hours) return { date: dateStr, closed: true, slots: [] };
  await purgeExpiredHolds(env, opts?.ctx);
  const { results } = await env.DB.prepare('SELECT hour FROM bookings WHERE date = ?').bind(dateStr).all();
  const taken = new Set(results.map((r) => r.hour));
  const cutoff = Date.now() + (await leadMinutes(env)) * 60_000;
  const slots = [];
  for (let h = info.hours[0]; h < info.hours[1]; h++) {
    const status = taken.has(h) ? 'booked' : berlinEpoch(dateStr, h) < cutoff ? 'past' : 'free';
    slots.push({ hour: h, label: `${pad(h)}:00 – ${pad(h + 1)}:00`, status });
  }
  return { date: dateStr, closed: false, slots };
}

// ───────────────────────── Krypto (Web Crypto) ─────────────────────────
const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const randomCode = () => hex(crypto.getRandomValues(new Uint8Array(4))).toUpperCase();
async function hmacHex(key, msg) {
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode(msg)));
}
async function safeEqual(a, b) {
  const [ha, hb] = await Promise.all([String(a), String(b)].map((s) => crypto.subtle.digest('SHA-256', enc.encode(s))));
  const x = new Uint8Array(ha), y = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}
// Admin-Token: "<ablauf>.<hmac>" – zustandslos, wird mit Passwortwechsel automatisch ungültig
async function makeToken(env, remember = false) {
  const exp = Date.now() + (remember ? 30 * 24 * 3_600_000 : SESSION_MS); // „Angemeldet bleiben“: 30 Tage
  return `${exp}.${await hmacHex(env.ADMIN_PASSWORD, `admin-session:${exp}`)}`;
}
async function isAdmin(req, env) {
  const m = (req.headers.get('Authorization') || '').match(/^Bearer (\d+)\.([a-f0-9]{64})$/);
  if (!m || Number(m[1]) < Date.now()) return false;
  return safeEqual(m[2], await hmacHex(env.ADMIN_PASSWORD, `admin-session:${m[1]}`));
}
const feedToken = async (env) => (await hmacHex(env.ADMIN_PASSWORD, 'vectratech-calendar-feed')).slice(0, 32);

// ───────────────────────── Rate-Limiting (D1) ─────────────────────────
async function limited(env, key, max, windowMs) {
  const now = Date.now();
  const [, count] = await env.DB.batch([
    env.DB.prepare("DELETE FROM hits WHERE ts < ? OR (ts < ? AND key NOT LIKE 'review-mail:%' AND key NOT LIKE 'widerruf-mail:%')").bind(now - 86_400_000, now - 3_600_000),
    env.DB.prepare('SELECT COUNT(*) AS n FROM hits WHERE key = ? AND ts >= ?').bind(key, now - windowMs),
    env.DB.prepare('INSERT INTO hits (key, ts) VALUES (?, ?)').bind(key, now),
  ]);
  return count.results[0].n + 1 > max;
}

// ───────────────────────── ICS ─────────────────────────
const icsEscape = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
const icsStamp = (ymd, h) => `${ymd.replace(/-/g, '')}T${pad(h)}0000`;
const VTIMEZONE = [
  'BEGIN:VTIMEZONE', 'TZID:Europe/Berlin',
  'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'TZNAME:CEST',
  'DTSTART:19700329T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
  'BEGIN:STANDARD', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'TZNAME:CET',
  'DTSTART:19701025T030000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD',
  'END:VTIMEZONE',
];
function buildIcs(rows, { forOwner }) {
  const now = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//VectraTech//Terminbuchung//DE', 'CALSCALE:GREGORIAN',
    `X-WR-CALNAME:${CONFIG.businessName} Termine`, ...VTIMEZONE];
  for (const b of rows) {
    const summary = forOwner ? (b.status === 'blockiert' ? 'Blockiert' : `Termin: ${b.name}`) : `Termin bei ${CONFIG.businessName}`;
    const desc = forOwner
      ? [b.service && `Leistung: ${svcName(b)}`, `Code: ${b.code}`, b.email && `E-Mail: ${b.email}`, b.phone && `Telefon: ${b.phone}`, addressText(b) && `Adresse: ${addressText(b)}`, b.note && `Anmerkung: ${b.note}`]
          .filter(Boolean).join('\n')
      : [b.service && svcName(b), `Buchungscode: ${b.code}`].filter(Boolean).join('\n');
    lines.push('BEGIN:VEVENT', `UID:${b.code}@vectratech-termine`, `DTSTAMP:${now}`,
      `DTSTART;TZID=Europe/Berlin:${icsStamp(b.date, b.hour)}`, `DTEND;TZID=Europe/Berlin:${icsStamp(b.date, b.hour + 1)}`,
      `SUMMARY:${icsEscape(summary)}`, `DESCRIPTION:${icsEscape(desc)}`, 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

// ───────────────────────── E-Mail ─────────────────────────
// Weg 1 (aktiv): Resend-HTTP-API – Secret RESEND_API_KEY, Absender MAIL_FROM (Domain bei Resend verifiziert).
// Weg 2: SMTP (worker-mailer) – nur mit SMTP_ENABLED = "1". IONOS-SMTP ist aus Cloudflare Workers derzeit
//        nicht erreichbar ("proxy request failed"), deshalb standardmäßig aus.
const useResend = (env) => Boolean(env.RESEND_API_KEY && env.MAIL_FROM);
const useSmtp = (env) => env.SMTP_ENABLED === '1' && Boolean(env.SMTP_USER && env.SMTP_PASS);
// MAIL_LOG=1 (nur lokal): Mails nicht senden, sondern ins Log schreiben
const mailEnabled = (env) => env.MAIL_LOG === '1' || useResend(env) || useSmtp(env);
const logShort = (k, v) => (k === 'content' && typeof v === 'string' && v.length > 100 ? `[${v.length} Zeichen]` : v); // Anhänge im lokalen Log kürzen
const ownerEmail = (env) => env.OWNER_EMAIL || env.SMTP_USER;

// ── Mailverlauf ──
// Antwortadresse pro Buchung (z. B. 36b06cbe@antwort.vectratech.de), sobald REPLY_DOMAIN gesetzt ist
const replyAddress = (env, code) => (env.REPLY_DOMAIN && code ? code.toLowerCase() + '@' + env.REPLY_DOMAIN : '');
async function logMessage(env, r) {
  try {
    await env.DB.prepare('INSERT INTO messages (booking_code, direction, from_addr, to_addr, subject, body, created_at, read_at, resend_id, attachments) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(r.code || null, r.direction, r.from || null, r.to || null, r.subject || null, r.body || null, r.at || new Date().toISOString(), r.readAt || null, r.resendId || null, r.attachments?.length ? JSON.stringify(r.attachments) : null).run();
  } catch (e) { console.error('Verlauf speichern fehlgeschlagen:', e?.message || e); }
}
const logOut = (env, m) => (m.code ? logMessage(env, { code: m.code, direction: 'out', from: env.MAIL_FROM, to: m.to, subject: m.subject, body: m.text }) : null);

async function sendMails(env, mails) {
  const list = mails.filter((m) => m && m.to);
  if (!mailEnabled(env) || !list.length) return;
  if (env.MAIL_LOG === '1') { for (const m of list) { console.log('MAIL ' + JSON.stringify(m, logShort)); await logOut(env, m); } return; }
  if (useResend(env)) {
    for (const m of list) {
      try {
        const send = (bare = false) => fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ from: `${CONFIG.businessName} <${env.MAIL_FROM}>`, to: [m.to], subject: m.subject, text: m.text,
            ...(m.replyTo ? { reply_to: m.replyTo } : {}), ...(m.attachments?.length && !bare ? { attachments: m.attachments } : {}) }),
        });
        let r = await send();
        if (!r.ok && m.attachments?.length) { console.error('Mail mit Anhang abgelehnt, neuer Versuch ohne:', r.status, (await r.text()).slice(0, 300)); r = await send(true); }
        if (!r.ok) console.error('Mailversand fehlgeschlagen:', r.status, await r.text());
        else await logOut(env, m);
      } catch (e) {
        console.error('Mailversand fehlgeschlagen:', e?.message || e);
      }
    }
    return;
  }
  let mailer;
  try {
    mailer = await WorkerMailer.connect({
      host: env.SMTP_HOST || 'smtp.ionos.de',
      port: Number(env.SMTP_PORT) || 465,
      secure: (Number(env.SMTP_PORT) || 465) === 465,
      credentials: { username: env.SMTP_USER, password: env.SMTP_PASS },
      authType: ['plain', 'login'],
      responseTimeoutMs: 15_000,
    });
    for (const m of list) {
      await mailer.send({
        from: { name: CONFIG.businessName, email: env.SMTP_USER },
        to: { email: m.to },
        ...(m.replyTo ? { reply: { email: m.replyTo } } : {}),
        subject: m.subject,
        text: m.text,
      });
    }
  } catch (e) {
    console.error('Mailversand fehlgeschlagen:', e?.message || e);
  } finally {
    try { await mailer?.close(); } catch { /* egal */ }
  }
}

// „Zu verschieben“: geparkte Termine mit freigegebenem Slot stehen als Platzhalter mit hour = -id in der DB; der
// echte Termin liegt in parked_slot ("YYYY-MM-DD H"). slotOf liefert stets den anzuzeigenden Slot (sonst date/hour selbst).
const slotOf = (b) => { if (b && b.parked_slot) { const [d, h] = String(b.parked_slot).split(' '); return { date: d, hour: Number(h) }; } return { date: b.date, hour: b.hour }; };
const whenText = (b, lang) => { const s = slotOf(b); return `${fmtDE(s.date)}, ${pad(s.hour)}:00–${pad(s.hour + 1)}:00 ${m(normLang(lang), 'timeSuffix')}`; };
// Ortszeit des Kunden (falls andere Zeitzone als Deutschland), z. B. "Mo., 21.12., 04:00–05:00 (America/New_York)"
const validTz = (tz) => { try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; } };
function localTimeText(b, L) {
  if (!b.tz || b.tz === CONFIG.timezone || !validTz(b.tz)) return '';
  const s = slotOf(b); const start = berlinEpoch(s.date, s.hour);
  const fmt = (ms, withDate) => new Intl.DateTimeFormat(LOCALES[L] || 'de-DE', { timeZone: b.tz,
    ...(withDate ? { weekday: 'short', day: '2-digit', month: '2-digit' } : {}), hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms));
  const same = (z) => new Intl.DateTimeFormat('en', { timeZone: z, day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(start));
  if (same(b.tz) === same(CONFIG.timezone)) return ''; // gleiche Uhrzeit wie in Deutschland
  return `${fmt(start, true)}–${fmt(start + 3_600_000, false)} (${b.tz})`;
}
const langParam = (b) => (LANGS.includes(b.lang) ? `&lang=${b.lang}` : ''); // auch Deutsch: sonst zeigt die Seite die Sprache des Geräts
const manageUrl = (env, b) => (env.PUBLIC_URL ? `${env.PUBLIC_URL}?code=${b.code}${langParam(b)}` : '');
// Fassung der AGB (agb.html), wird pro Online-Buchung in bookings.terms_version gespeichert. Bei Änderung der AGB anpassen.
const TERMS_VERSION = '2026-12-25';
const termsUrl = (L) => 'https://vectratech.de/agb.html' + (L === 'de' ? '' : '#en');
// Letzte Zeile der Buchungsdaten: hängen AGB und Widerrufsbelehrung als PDF an (Vertragsbestätigung, § 312f Abs. 2 BGB), reicht der kurze Hinweis, sonst Link zu den AGB
const termsLine = (L, attached) => (attached ? m(L, 'legalAttached') : `${m(L, 'lblTerms')}: ${termsUrl(L)}`);
const bindingText = (lang) => m(lang, 'binding', { h: CONFIG.rescheduleCutoffHours });
// Zusatz je Leistung (reqKey), z. B. USB-Stick bei CarPlay für iDrive 3 und 4
const requirementsText = (lang, rows = []) => [m(lang, 'requirements'), ...new Set(rows.map((r) => CONFIG.services[r.service]?.reqKey).filter(Boolean).map((k) => m(lang, k)))].join(' ');

// Wartung (wrangler.toml MAINTENANCE = "1"): keine neuen Buchungen, Verwalten/Verschieben/Bezahlen offener Reservierungen geht weiter
const maintenanceOn = (env) => env.MAINTENANCE === "1";
// Direkter Windows-Download, steht in jeder Bestätigung für Remote-Termine
const ANYDESK_URL = 'https://anydesk.com/de/downloads/thank-you?dv=win_exe';
// Preiszeile mit Zahlungsstand (bezahlt / angezahlt / Anzahlung offen / zahlt vor Ort)
const priceLine = (b, L) => `${m(L, 'lblPrice')}: ${euro(bookingPrice(b))}${b.payment_status === 'bezahlt' ? m(L, 'paidSuffix') : b.payment_status === 'angezahlt' ? m(L, b.location === 'remote' ? 'depositPaidRemoteSuffix' : 'depositPaidSuffix', { paid: euro(amountDue(b)), rest: euro(restDue(b)) }) : isDeposit(b) ? m(L, 'depositDueSuffix', { paid: euro(amountDue(b)), rest: euro(restDue(b)) }) : b.pay_method === 'vorort' ? m(L, 'payOnSiteSuffix') : ''}`;
const serviceLine = (b, L) => `${m(L, 'lblService')}: ${svcName(b, L)}${CONFIG.services[b.service]?.mailNote ? ` (${m(L, CONFIG.services[b.service].mailNote)})` : ''}`;
// mode: 'request' = Anfrage eingegangen (ohne Zahlungs-, Verschieben- und Kalenderlink, ohne Vorbereitung),
// 'approved' = Anfrage freigegeben, jetzt bezahlen (mit Zahlungslink, ohne Verschieben/Kalender – fest erst nach Zahlung)
// Mehrere Fahrzeuge: je Fahrzeug Termin, Leistung, VIN, Preis, Code und Verwalten-Link; Ort, Summe und Hinweise einmal
function groupDetails(env, rows, origin, L, mode = '', attached = false) {
  const b = rows[0];
  const lines = [];
  rows.forEach((r, i) => {
    lines.push(`── ${m(L, 'lblVehicle', { n: i + 1 })} ──`, `${m(L, 'lblAppointment')}: ${whenText(r, L)}`,
      ...(localTimeText(r, L) ? [`${m(L, 'lblLocalTime')}: ${localTimeText(r, L)}`] : []),
      serviceLine(r, L), ...(r.vin ? [`${m(L, 'lblVin')}: ${r.vin}`] : []), priceLine(r, L),
      ...(bookingDiscount(r) ? [`${m(L, 'lblCoupon')}: ${r.coupon} (−${euro(bookingDiscount(r))})`] : []),
      `${m(L, 'lblCode')}: ${r.code}`, ...(manageUrl(env, r) && !mode ? [`${m(L, 'lblReschedule')}: ${manageUrl(env, r)}`] : []), '');
  });
  const total = rows.reduce((s, r) => s + bookingPrice(r), 0);
  lines.push(`${m(L, 'lblLocation')}: ${locationText(b, L)}`, ...(b.location === 'vorort' ? meetingLines(L) : []),
    `${m(L, 'lblTotal')}: ${euro(Math.round(total * 100) / 100)}${rows.every((r) => r.payment_status === 'bezahlt') ? m(L, 'paidSuffix') : ''}`,
    KU_NOTE[L] || KU_NOTE.de, ...(rows.some(isDeposit) ? [m(L, 'depositNote')] : []), '');
  if (mode !== 'request' && rows.some((r) => !isSettled(r) && r.pay_method !== 'vorort') && payEnabled(env)) lines.push(`${m(L, 'lblPayOnline')}: ${origin}/api/bookings/${b.code}/pay`, '');
  if (mode === 'request') lines.push(`${m(L, 'lblTerms')}: ${termsUrl(L)}`);
  else lines.push(...(mode ? [] : [`${m(L, 'lblCalendar')}: ${origin}/api/bookings/${b.code}.ics`, '']), ...(b.location === 'vorort' ? [] : [requirementsText(L, rows), '', `${m(L, 'lblAnyDesk')}: ${ANYDESK_URL}`, '']), ...(mode ? [] : [bindingText(L), '']), termsLine(L, attached));
  return lines.join('\n');
}
function customerDetails(env, b, origin, L = normLang(b.lang), mode = '', attached = false) {
  const lines = [
    `${m(L, 'lblAppointment')}: ${whenText(b, L)}`,
    ...(localTimeText(b, L) ? [`${m(L, 'lblLocalTime')}: ${localTimeText(b, L)}`] : []),
    serviceLine(b, L),
    `${m(L, 'lblLocation')}: ${locationText(b, L)}`,
    ...(b.location === 'vorort' ? meetingLines(L) : []),
    ...(b.vin ? [`${m(L, 'lblVin')}: ${b.vin}`] : []),
    priceLine(b, L),
    KU_NOTE[L] || KU_NOTE.de,
    ...(bookingDiscount(b) ? [`${m(L, 'lblCoupon')}: ${b.coupon} (−${euro(bookingDiscount(b))})`] : []),
    ...(isDeposit(b) ? [m(L, 'depositNote')] : []),
    `${m(L, 'lblCode')}: ${b.code}`,
    '',
  ];
  if (mode !== 'request' && !isSettled(b) && payEnabled(env) && b.pay_method !== 'vorort') lines.push(`${m(L, 'lblPayOnline')}: ${origin}/api/bookings/${b.code}/pay`, '');
  if (mode === 'request') { lines.push(`${m(L, 'lblTerms')}: ${termsUrl(L)}`); return lines.join('\n'); }
  if (manageUrl(env, b) && !mode) lines.push(`${m(L, 'lblReschedule')}: ${manageUrl(env, b)}`, '');
  // freigegebene Anfrage: noch nicht verbindlich (erst mit der Zahlung) – Hinweis „Die Buchung ist verbindlich …“ kommt mit der Bestätigung
  lines.push(...(mode ? [] : [`${m(L, 'lblCalendar')}: ${origin}/api/bookings/${b.code}.ics`, '']), ...(b.location === 'vorort' ? [] : [requirementsText(L, [b]), '', `${m(L, 'lblAnyDesk')}: ${ANYDESK_URL}`, '']), ...(mode ? [] : [bindingText(L), '']), termsLine(L, attached));
  return lines.join('\n');
}
function ownerDetails(b) {
  return [`Termin: ${whenText(b)}`, `Leistung: ${svcName(b)} (${euro(bookingPrice(b))})`,
    `Ort: ${locationText(b)}`, `Bezahlt: ${b.payment_status === 'bezahlt' ? `ja (${providerName(b.checkout_id)})` : b.payment_status === 'angezahlt' ? `Anzahlung ${euro(amountDue(b))} (${providerName(b.checkout_id)}), Rest ${euro(restDue(b))} mit Karte vor Ort` : isDeposit(b) ? `nein – Anzahlung ${euro(amountDue(b))} offen` : b.pay_method === 'vorort' ? 'nein – zahlt vor Ort mit Karte' : 'nein'}`, ...(b.vin ? [`VIN: ${b.vin}`] : []), ...(b.coupon ? [`Gutschein: ${b.coupon} (−${euro(bookingDiscount(b))})`] : []), `Name: ${b.name}`,
    `E-Mail: ${b.email}`, `Telefon: ${b.phone || '–'}`, `Adresse: ${addressText(b) || '–'}`, ...(localTimeText(b) ? [`Ortszeit Kunde: ${localTimeText(b)}`] : []), `Anmerkung: ${b.note || '–'}`, `Sprache: ${LANG_NAMES_DE[b.lang] || 'Deutsch'}`,
    `Code: ${b.code}`].join('\n');
}
const addressText = (b) => [b.street, [b.zip, b.city, b.state].filter(Boolean).join(' '), b.country].filter(Boolean).join(', ');
const locationText = (b, L) => (b.location === 'vorort' ? m(normLang(L), 'locOnSite') : b.location === 'remote' ? m(normLang(L), 'locRemote') : '–');
// Koreanische Namen: Nachname zuerst und zusammengeschrieben (Vorname „민준“, Nachname „김“ → „김민준“)
const HANGUL_NAME = /^[가-힣\s]+$/;
const localName = (n, L) => {
  const p = String(n || '').trim().split(/\s+/).filter(Boolean);
  return L === 'ko' && p.length > 1 && HANGUL_NAME.test(p.join('')) ? p[p.length - 1] + p.slice(0, -1).join('') : String(n || '');
};
const greet = (b, L) => m(L, 'hello', { name: localName(b.name, L) });
const bye = (L) => `${m(L, 'bye')}\n${CONFIG.businessName}`;
// Kundenmails kommen zweisprachig: zuerst in der bei der Buchung gewählten Sprache, darunter auf Deutsch
// (bei deutschen Buchungen darunter auf Englisch)
function bilingual(b, subject, body) {
  const a = normLang(b.lang), z = a === 'de' ? 'en' : 'de';
  return { subject: `${subject(a)} / ${subject(z)} – ${CONFIG.businessName}`, text: `${body(a)}\n\n\n──────────  ${m(z, 'version')}  ──────────\n\n${body(z)}` };
}
// Einzelne Mail mit Rückmeldung, ob sie rausging (für Nachrichten aus dem Admin-Bereich)
async function sendOne(env, m) {
  if (env.MAIL_LOG === '1') { console.log('MAIL ' + JSON.stringify(m, logShort)); await logOut(env, m); return { ok: true }; }
  if (!useResend(env)) { await sendMails(env, [m]); return { ok: mailEnabled(env) }; }
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: `${CONFIG.businessName} <${env.MAIL_FROM}>`, to: [m.to], subject: m.subject, text: m.text,
        ...(m.replyTo ? { reply_to: m.replyTo } : {}), ...(m.attachments?.length ? { attachments: m.attachments } : {}) }),
    });
    if (!r.ok) { console.error('Mailversand fehlgeschlagen:', r.status, await r.text()); return { ok: false }; }
    await logOut(env, m);
    return { ok: true };
  } catch (e) { console.error('Mailversand fehlgeschlagen:', e?.message || e); return { ok: false }; }
}
const customerMail = (env, b, m) => ({ to: b.email, replyTo: replyAddress(env, b.code) || env.MAIL_FROM || ownerEmail(env), code: b.code, ...m });

// ── Web-Push an die Admin-App (RFC 8291 aes128gcm + VAPID, nur Web Crypto) ──
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((String(s).length + 3) % 4)), (c) => c.charCodeAt(0));
const cat = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
async function hkdf(salt, ikm, info, len) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, len * 8));
}
async function encryptPush(sub, payload) {
  const uaPub = unb64u(sub.p256dh), authSecret = unb64u(sub.auth);
  const ua = await crypto.subtle.importKey('raw', uaPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const eph = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', eph.publicKey));
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: ua }, eph.privateKey, 256));
  const te = new TextEncoder();
  const ikm = await hkdf(authSecret, secret, cat(te.encode('WebPush: info\0'), uaPub, asPub), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, cat(te.encode(payload), new Uint8Array([2]))));
  const header = new Uint8Array(21); header.set(salt, 0); new DataView(header.buffer).setUint32(16, 4096); header[20] = 65;
  return cat(header, asPub, ct);
}
async function vapidAuth(env, endpoint) {
  const jwk = JSON.parse(env.VAPID_PRIVATE_JWK);
  const key = await crypto.subtle.importKey('jwk', { ...jwk, ext: true }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const te = new TextEncoder();
  const head = b64u(te.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const body = b64u(te.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'mailto:' + (env.MAIL_FROM || 'terminbuchung@vectratech.de') })));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, te.encode(head + '.' + body));
  return 'vapid t=' + head + '.' + body + '.' + b64u(sig) + ', k=' + env.VAPID_PUBLIC_KEY;
}
const pushEnabled = (env) => Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_JWK);
// Benachrichtigung an alle angemeldeten Admin-Geräte; abgelaufene Anmeldungen werden entfernt
async function pushOwner(env, msg) {
  if (!pushEnabled(env)) return;
  let subs;
  try { subs = (await env.DB.prepare('SELECT endpoint, p256dh, auth FROM push_subs').all()).results; } catch { return; }
  const payload = JSON.stringify({ title: msg.title, body: String(msg.body || '').slice(0, 300), url: msg.url || 'admin.html', tag: msg.tag || undefined });
  // Ergebnis je Gerät speichern (Fehlersuche: SELECT label, last_status, last_error, last_at FROM push_subs)
  const record = (endpoint, status, error) => env.DB.prepare('UPDATE push_subs SET last_status = ?, last_error = ?, last_at = ? WHERE endpoint = ?')
    .bind(status, error ? String(error).slice(0, 300) : null, new Date().toISOString(), endpoint).run().catch(() => {});
  await Promise.all(subs.map(async (s) => {
    try {
      const r = await fetch(s.endpoint, { method: 'POST', body: await encryptPush(s, payload), headers: {
        Authorization: await vapidAuth(env, s.endpoint), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'high' } });
      if (r.status === 404 || r.status === 410) await env.DB.prepare('DELETE FROM push_subs WHERE endpoint = ?').bind(s.endpoint).run();
      else if (!r.ok) {
        const err = (await r.text()).slice(0, 200);
        console.error('Push fehlgeschlagen:', r.status, err);
        await record(s.endpoint, r.status, err || 'HTTP ' + r.status);
      } else await record(s.endpoint, r.status, null);
    } catch (e) {
      console.error('Push fehlgeschlagen:', e?.message || e);
      await record(s.endpoint, 0, e?.message || e);
    }
  }));
}
const pushWhen = (b) => (b ? whenText(b) + ' · ' + svcName(b) : '');

// ── Remote Start: Anfrage → Freigabe (dann bezahlen) oder Absage ──
// Datum/Uhrzeit (deutsche Zeit) für die Bezahlfrist, z. B. "Mi., 23.12., 14:00 Uhr"
const untilText = (ms, L) => `${new Intl.DateTimeFormat(LOCALES[L] || 'de-DE', { timeZone: CONFIG.timezone, weekday: 'short', day: '2-digit', month: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms))} ${m(L, 'timeSuffix')}`;
const detailsFor = (env, rows, origin, L, mode) => (rows.length > 1 ? groupDetails(env, rows, origin, L, mode) : customerDetails(env, rows[0], origin, L, mode));
const msgLines = (L, msg) => (msg ? `${m(L, 'lblOurMessage')}:\n${msg}\n\n` : '');
// „Ohne Remote Start“ im Admin steht im Verlauf der Buchung (admin_note) – daran erkennt die Freigabe,
// dass der Kunde statt „gute Nachricht“ den Text „eine gute, eine schlechte Nachricht“ in seiner Sprache bekommt
const RS_REMOVED = 'Remote Start herausgenommen';
const rsRemoved = (rows) => rows.some((r) => String(r.admin_note || '').includes(RS_REMOVED));
// Anfrage eingegangen: Kunde (noch nichts zu zahlen), Inhaber (VIN prüfen) und Push
function notifyRequest(env, rows, origin) {
  const b = rows[0], n = rows.length;
  return sendMails(env, [
    customerMail(env, b, bilingual(b, (L) => m(L, 'subjRequest'),
      (L) => `${greet(b, L)}\n\n${m(L, n > 1 ? 'introRequestMulti' : 'introRequest', { n })}\n\n${detailsFor(env, rows, origin, L, 'request')}\n\n${bye(L)}`)),
    { to: ownerEmail(env), replyTo: b.email, subject: `Neue Anfrage (Remote Start, VIN prüfen): ${b.name} – ${whenText(b)}`,
      text: `Neue Anfrage – noch nicht bezahlt. Bitte die VIN prüfen und im Admin „Freigeben“ (Kunde bekommt den Zahlungslink) oder „Absagen“ wählen.\n\n${rows.map((r, i) => (n > 1 ? `── Fahrzeug ${i + 1} ──\n` : '') + ownerDetails(r)).join('\n\n')}` },
  ]).finally(() => pushOwner(env, { title: `🔎 Anfrage Remote Start: ${b.name}${n > 1 ? ` (${n} Fahrzeuge)` : ''}`, body: 'VIN prüfen · ' + rows.map(pushWhen).join(' | ') + (b.visitor ? ' · 👤 ' + b.visitor : ''), tag: 'r-' + b.code }));
}
// Freigegeben: Kunde soll bis zur Frist bezahlen; fest gebucht (Bestätigungsmail) wird erst mit der Zahlung
function notifyApproved(env, rows, origin, msg = '') {
  const b = rows[0], until = Math.min(...rows.map(holdUntilMs));
  return sendMails(env, [customerMail(env, b, bilingual(b, (L) => m(L, 'subjApproved'),
    (L) => `${greet(b, L)}\n\n${m(L, rsRemoved(rows) ? (rows.length > 1 ? 'introApprovedNoRsMulti' : 'introApprovedNoRs') : 'introApproved', { until: untilText(until, L) })}\n\n${msgLines(L, msg)}${detailsFor(env, rows, origin, L, 'approved')}\n\n${bye(L)}`))]);
}
// Link für eine neue Buchung mit derselben Leistung (und Sprache)
const newBookingUrl = (env, b) => `${env.PUBLIC_URL || 'https://vectratech.de/terminbuchung/'}?leistung=${b.service}${langParam(b)}`;
const whenList = (rows, L) => rows.map((r) => whenText(r, L)).join('; ');
// Anfrage nicht rechtzeitig geprüft (verfällt zum Terminbeginn): Entschuldigung statt Absage, mit Link zum Neu-Buchen
function notifyExpiredRequest(env, rows) {
  const b = rows[0], url = newBookingUrl(env, b);
  return sendMails(env, [customerMail(env, b, bilingual(b, (L) => m(L, 'subjExpiredRequest'),
    (L) => `${greet(b, L)}\n\n${m(L, 'introExpiredRequest', { when: whenList(rows, L), url })}\n\n${bye(L)}`))]);
}
// Freigegeben, aber bis zur Frist nicht bezahlt: Termin ist wieder frei, nichts berechnet
function notifyPayExpired(env, rows) {
  const b = rows[0], url = newBookingUrl(env, b), until = Math.min(...rows.map(holdUntilMs));
  return sendMails(env, [customerMail(env, b, bilingual(b, (L) => m(L, 'subjPayExpired'),
    (L) => `${greet(b, L)}\n\n${m(L, 'introPayExpired', { until: untilText(until, L), when: whenList(rows, L), url })}\n\n${bye(L)}`))]);
}
// Abgesagt im Admin: nichts berechnet
function notifyDeclined(env, rows, msg = '') {
  const b = rows[0];
  return sendMails(env, [customerMail(env, b, bilingual(b, (L) => m(L, 'subjDeclined'),
    (L) => `${greet(b, L)}\n\n${m(L, 'introDeclined', { when: rows.map((r) => whenText(r, L)).join('; ') })}\n\n${msgLines(L, msg)}${bye(L)}`))]);
}

// Bestätigung: eine Buchung oder mehrere Fahrzeuge (Array) – bei mehreren eine Sammelmail an Kunde und Inhaber
function notifyBooked(env, bs, origin, noRs = false) {
  const rows = Array.isArray(bs) ? bs : [bs];
  const b = rows[0];
  if (rows.length > 1) {
    const n = rows.length;
    return sendMails(env, [
      customerMail(env, b, { attachments: LEGAL_PDFS, ...bilingual(b, (L) => m(L, 'subjBooked'),
        (L) => `${greet(b, L)}\n\n${m(L, noRs ? 'introBookedNoRsMulti' : 'introBookedMulti', { n })}\n\n${groupDetails(env, rows, origin, L, '', true)}\n\n${bye(L)}`) }),
      { to: ownerEmail(env), replyTo: b.email, subject: `Neue Buchung (${n} Fahrzeuge): ${b.name} – ${whenText(b)}`,
        text: `Neue Online-Buchung mit ${n} Fahrzeugen (gemeinsam bezahlt)\n\n${rows.map((r, i) => `── Fahrzeug ${i + 1} ──\n${ownerDetails(r)}`).join('\n\n')}` },
    ]).finally(() => pushOwner(env, { title: `📅 Neue Buchung (${n} Fahrzeuge): ${b.name}`, body: rows.map(pushWhen).join(' | ') + (b.visitor ? ' · 👤 ' + b.visitor : ''), tag: 'b-' + b.code }));
  }
  return sendMails(env, [
    customerMail(env, b, { attachments: LEGAL_PDFS, ...bilingual(b, (L) => m(L, 'subjBooked'),
      (L) => `${greet(b, L)}\n\n${m(L, noRs ? 'introBookedNoRs' : 'introBooked')}\n\n${customerDetails(env, b, origin, L, '', true)}\n\n${bye(L)}`) }),
    { to: ownerEmail(env), replyTo: b.email, subject: `Neue Buchung: ${whenText(b)} – ${svcName(b)}`,
      text: `Neue Online-Buchung\n\n${ownerDetails(b)}` },
  ]).finally(() => pushOwner(env, { title: '📅 Neue Buchung: ' + b.name, body: pushWhen(b) + (b.visitor ? ' · 👤 ' + b.visitor : ''), tag: 'b-' + b.code }));
}
// Besucher-Spitzname für Admin-Pushes: gleiche Person (IP-Netz + Browser) bekommt am selben Tag denselben Namen,
// damit man mehrere Klicks einer Person zuordnen kann. Nichts davon wird gespeichert; der Name wechselt täglich.
const V_ADJ = ['Blauer', 'Roter', 'Grüner', 'Gelber', 'Lila', 'Oranger', 'Grauer', 'Weißer', 'Schwarzer', 'Goldener', 'Silberner', 'Türkiser', 'Brauner', 'Rosa', 'Bunter', 'Kleiner'];
const V_NOUN = ['Fuchs', 'Bär', 'Wolf', 'Adler', 'Falke', 'Luchs', 'Dachs', 'Hirsch', 'Biber', 'Otter', 'Rabe', 'Igel', 'Tiger', 'Panther', 'Hase', 'Hai'];
async function visitorTag(env, req, ip) {
  const ua = req.headers.get('User-Agent') || '';
  const day = new Date().toISOString().slice(0, 10);
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('visitor|' + (env.CATALOG_PEPPER || env.ADMIN_PASSWORD || 'vt')), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${day}|${ip}|${ua}`)));
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
  const br = /Edg\//.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : '';
  const dev = [os, br].filter(Boolean).join('/');
  return `${V_ADJ[h[0] % 16]} ${V_NOUN[h[1] % 16]} #${(h[2] * 256 + h[3]).toString(36).toUpperCase().padStart(2, '0').slice(-3)}${dev ? ' (' + dev + ')' : ''}`;
}
// Ort umgestellt (Admin): Kunde bekommt die aktualisierten Termindaten, ggf. mit Link für den Restbetrag
function notifyLocation(env, b, origin, restUrl) {
  const to = b.location === 'remote' ? 'Remote' : 'OnSite';
  // sendOne liefert { ok } zurück (sendMails gibt nichts zurück → .ok warf einen Serverfehler nach dem Versand)
  return sendOne(env, customerMail(env, b, bilingual(b, (L) => m(L, 'subjTo' + to),
    (L) => `${greet(b, L)}\n\n${m(L, 'introTo' + to)}\n\n${restUrl ? `${m(L, 'lblPayRest')} (${euro(restDue(b))}): ${restUrl}\n\n` : ''}${customerDetails(env, b, origin, L)}\n\n${bye(L)}`)));
}
// Remote <-> vor Ort umstellen, inkl. Bezahlung:
//  → remote: bezahlt bleibt bezahlt · angezahlt: Rest per Zahlungslink (Anzahlung bleibt angerechnet) · offen: voller Preis online über den Buchungslink
//  → vor Ort: bezahlt bleibt bezahlt · angezahlt: Rest beim Termin (offener Rest-Link wird storniert) · offen: Anzahlung online oder alles vor Ort mit Karte
async function switchLocation(env, ctx, b, to, opts, origin) {
  if (b.location === to) return { error: 'Der Termin ist schon ' + (to === 'remote' ? 'remote.' : 'vor Ort.') };
  if (b.checkout_id && !isSettled(b) && payEnabled(env)) b = (await markPaidIfPaid(env, ctx, b.checkout_id, origin, b.code)) || b; // vielleicht gerade bezahlt
  const upd = { location: to }, log = [];
  let restUrl = null;
  if (b.payment_status === 'bezahlt') {
    log.push('bereits bezahlt');
  } else if (b.payment_status === 'angezahlt') {
    if (to === 'remote') {
      const linked = await restLinkedOf(env, b.code), rest = Math.round((restDue(b) - linked) * 100) / 100;
      if (rest >= 1) {
        if (!payEnabled(env)) return { error: 'Online-Zahlung ist nicht eingerichtet – der Restbetrag kann nicht per Link bezahlt werden.' };
        const provider = autoProviderName(env, b, rest);
        const ins = await env.DB.prepare('INSERT INTO extra_payments (booking_code, date, amount, title, status, provider, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .bind(b.code, b.date, rest, REST_TITLE, 'offen', provider, new Date().toISOString()).run();
        restUrl = await extraUrl(env, origin, ins.meta.last_row_id);
        log.push(`Rest ${euro(rest)} per Zahlungslink (${provider})`);
      } else log.push('Rest bereits per Link');
    } else {
      const c = await env.DB.prepare("UPDATE extra_payments SET status = 'storniert' WHERE booking_code = ? AND title = ? AND status = 'offen'").bind(b.code, REST_TITLE).run();
      log.push(`Rest ${euro(Math.max(0, restDue(b) - await restLinkedOf(env, b.code)))} beim Termin${c.meta?.changes ? ', offener Rest-Link storniert' : ''}`);
    }
  } else {
    // noch nichts bezahlt: alte Checkout-Session schließen, damit nicht der alte Betrag gezahlt wird
    if (isStripeId(b.checkout_id)) await stripeExpire(env, b.checkout_id).catch(() => {});
    upd.checkout_id = null;
    await clearGroupCheckout(env, b);
    if (to === 'remote') { upd.pay_method = 'online'; log.push(`${euro(bookingPrice(b))} online über den Buchungslink`); }
    else if (opts.onsitePay === 'vorort' || !payEnabled(env)) { upd.pay_method = 'vorort'; log.push(`${euro(bookingPrice(b))} vor Ort mit Karte`); }
    else { upd.pay_method = 'anzahlung'; log.push(`Anzahlung ${euro(Math.min(DEPOSIT_EUR, bookingPrice(b)))} online, Rest vor Ort`); }
    // Reservierung (wartet auf Zahlung): der Inhaber übernimmt sie fest – sonst würde sie nach Ablauf der Frist gelöscht.
    // Bezahlt wird dann wie bei jeder offenen Buchung (Buchungslink, Anzahlung bzw. vor Ort).
    if (b.status === 'reserviert') { upd.status = 'offen'; log.push('Reservierung fest übernommen'); }
  }
  const keys = Object.keys(upd);
  await env.DB.prepare(`UPDATE bookings SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE code = ?`).bind(...keys.map((k) => upd[k]), b.code).run();
  const nb = { ...b, ...upd };
  await addAdminLog(env, nb, `⇄ Umgestellt auf ${to === 'remote' ? 'remote' : 'vor Ort'}: ${log.join(', ')}`);
  let mailed = false;
  if (opts.notify && nb.email && mailEnabled(env)) mailed = (await notifyLocation(env, nb, origin, restUrl)).ok;
  return { booking: await byCode(env, b.code), mailed, restUrl };
}
function notifyRescheduled(env, oldB, b, origin) {
  return sendMails(env, [
    customerMail(env, b, bilingual(b, (L) => m(L, 'subjRescheduled'),
      (L) => `${greet(b, L)}\n\n${m(L, 'introRescheduled', { old: whenText(oldB, L) })}\n\n${customerDetails(env, b, origin, L)}\n\n${bye(L)}`)),
    { to: ownerEmail(env), replyTo: b.email, subject: `Verschoben: ${whenText(oldB)} → ${whenText(b)}`,
      text: `Kunde hat den Termin verschoben.\n\nVorher: ${whenText(oldB)}\n\n${ownerDetails(b)}` },
  ]).finally(() => pushOwner(env, { title: '⇄ Verschoben: ' + b.name, body: whenText(oldB) + ' → ' + whenText(b), tag: 'b-' + b.code }));
}
// Auftrag abgeschlossen: Bestätigung der vereinbarten und erbrachten Leistung an den Kunden
async function notifyCompleted(env, b) {
  const rUrl = await reviewUrl(env, b).catch(() => '');
  const ask = (L) => (rUrl ? `\n\n⭐ ${m(L, 'reviewAsk')}:\n${rUrl}` : '');
  const paid = b.payment_status === 'bezahlt';
  const details = (L) => [
    `${m(L, 'lblAppointment')}: ${whenText(b, L)}`,
    `${m(L, 'lblService')}: ${svcName(b, L)}`,
    `${m(L, 'lblLocation')}: ${locationText(b, L)}`,
    ...(b.vin ? [`${m(L, 'lblVin')}: ${b.vin}`] : []),
    `${m(L, 'lblPrice')}: ${euro(bookingPrice(b))}${paid ? m(L, 'paidSuffix') : ` – ${m(L, 'unpaidSuffix')}`}`,
    KU_NOTE[L] || KU_NOTE.de,
    `${m(L, 'lblCode')}: ${b.code}`,
  ].join('\n');
  return sendOne(env, customerMail(env, b, bilingual(b, (L) => m(L, 'subjDone'),
    (L) => `${greet(b, L)}\n\n${m(L, 'introDone')}\n\n${details(L)}${ask(L)}\n\n${m(L, 'outroDone')}\n\n${bye(L)}`)));
}
// Nachträgliche Bitte um eine Bewertung (einmalig, vom Admin ausgelöst)
async function sendReviewInvite(env, b) {
  const url = await reviewUrl(env, b).catch(() => '');
  if (!url) return { ok: false };
  return sendOne(env, customerMail(env, b, bilingual(b, (L) => m(L, 'subjInvite'),
    (L) => `${greet(b, L)}\n\n${m(L, 'invite1', { service: svcName(b, L) })}\n\n${m(L, 'invite2')}\n\n⭐ ${m(L, 'inviteLink')}:\n${url}\n\n${m(L, 'inviteHonest')}\n\n${bye(L)}\n\n${m(L, 'inviteOptOut')}`)));
}
// Wer darf (noch) um eine Bewertung gebeten werden: abgeschlossen, E-Mail vorhanden, noch nicht bewertet, noch nicht angefragt;
// pro E-Mail-Adresse nur die jüngste Buchung
async function reviewInviteCandidates(env) {
  const { results } = await env.DB.prepare(`SELECT b.* FROM bookings b WHERE b.status = 'erledigt' AND COALESCE(b.email, '') != ''
    AND b.review_invited_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM reviews r WHERE r.booking_code = b.code OR lower(r.email) = lower(b.email))
    AND NOT EXISTS (SELECT 1 FROM bookings o WHERE lower(o.email) = lower(b.email) AND o.review_invited_at IS NOT NULL)
    ORDER BY b.date DESC, b.hour DESC`).all();
  const seen = new Set();
  return results.filter((b) => { const k = b.email.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
}
// Vom Admin verschoben: nur der Kunde bekommt eine Mail
function notifyMovedByAdmin(env, oldB, b, origin, reason = '') {
  // Die Begründung steht im Abschnitt in der Sprache der Buchung (sie ist ja nur in einer Sprache geschrieben)
  const why = (L) => (reason && L === normLang(b.lang) ? `${m(L, 'lblMessage')}:\n${reason}\n\n` : '');
  return sendOne(env, customerMail(env, b, bilingual(b, (L) => m(L, 'subjRescheduled'),
    (L) => `${greet(b, L)}\n\n${why(L)}${m(L, 'introRescheduled', { old: whenText(oldB, L) })}\n\n${customerDetails(env, b, origin, L)}\n\n${bye(L)}`)));
}
// ── LiveCockpit-Freischaltung (gleiche Rechnung wie tools/gate/gate.js im livecockpit-Repo) ──
const LC_REPO = 'skillZeeZ/livecockpit';
const lcEligible = (b) => Boolean(b && b.vin && CONFIG.services[b.service]?.lc && VIN_RE.test(b.vin));
async function lcCode(vin) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('livecockpit-vin-v1:' + String(vin).trim().toUpperCase()));
  return hex(d).slice(0, 12).toUpperCase();
}
const lcFormat = (c) => c.slice(0, 4) + '-' + c.slice(4, 8) + '-' + c.slice(8, 12);
async function lcCatalogUrl(env, code) {
  const pep = String(env.CATALOG_PEPPER || '').trim();
  if (!/^[0-9a-f]{64}$/i.test(pep)) return null;
  const key = await crypto.subtle.importKey('raw', Uint8Array.from(pep.match(/../g).map((h) => parseInt(h, 16))), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode('livecockpit-catalog-v1:' + code)));
  const ALPHA = 'abcdefghijkmnpqrstuvwxyz23456789';
  let bits = 0, acc = 0, out = '';
  for (const byte of mac.subarray(0, 8)) {
    acc = (acc << 8) | byte; bits += 8;
    while (bits >= 5 && out.length < 12) { bits -= 5; out += ALPHA[(acc >> bits) & 31]; }
    acc &= (1 << bits) - 1;
  }
  const [owner, repo] = LC_REPO.split('/');
  return 'https://' + owner.toLowerCase() + '.github.io/' + repo + '/c/' + out + '.json';
}
async function lcInfo(env, b) {
  if (!lcEligible(b)) return {};
  const code = await lcCode(b.vin);
  return { lcCode: lcFormat(code), lcUrl: await lcCatalogUrl(env, code), lcApproved: b.lc_approved_at || null, lcReady: Boolean(env.GH_GATE_TOKEN) };
}
function lcDispatch(env, code, label) {
  return fetch((env.GH_API_BASE || 'https://api.github.com') + '/repos/' + LC_REPO + '/actions/workflows/vehicle-gate.yml/dispatches', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.GH_GATE_TOKEN, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'vectratech-termine', 'Content-Type': 'application/json' },
    body: JSON.stringify({ ref: 'main', inputs: { action: 'freigeben', code: lcFormat(code), label: String(label).slice(0, 40) } }),
  });
}
// Fahrzeug freigeben: startet den GitHub-Ablauf "Fahrzeug freigeben / sperren" (Bezeichnung ohne Namen/VIN, die Liste ist öffentlich)
async function lcApprove(env, b, reason) {
  if (!lcEligible(b) || b.lc_approved_at) return { ok: Boolean(b?.lc_approved_at), skipped: true };
  if (!env.GH_GATE_TOKEN) return { ok: false, error: 'GitHub-Token (GH_GATE_TOKEN) ist nicht eingerichtet.' };
  const code = await lcCode(b.vin);
  const r = await lcDispatch(env, code, 'Buchung ' + b.code);
  const fresh = (await byCode(env, b.code)) || b;
  if (!r.ok) {
    const msg = 'GitHub ' + r.status + ': ' + (await r.text()).slice(0, 160);
    console.error('LiveCockpit-Freischaltung fehlgeschlagen:', msg);
    const note = await addAdminLog(env, fresh, '⚠ LiveCockpit-Freischaltung FEHLGESCHLAGEN (' + r.status + ')');
    return { ok: false, error: msg, note };
  }
  const at = new Date().toISOString();
  await env.DB.prepare('UPDATE bookings SET lc_approved_at = ? WHERE code = ?').bind(at, b.code).run();
  const note = await addAdminLog(env, fresh, '🔓 LiveCockpit freigeschaltet (' + lcFormat(code) + ', ' + reason + ') – Link aktiv in ca. 2–3 Min.');
  return { ok: true, at, note };
}

async function addAdminLog(env, b, text) {
  const stamp = new Date().toLocaleString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const note = [b.admin_note, `${stamp} ${text}`].filter(Boolean).join('\n').slice(-1000);
  await env.DB.prepare('UPDATE bookings SET admin_note = ? WHERE code = ?').bind(note, b.code).run();
  return note;
}
// Svix-Signatur von Resend-Webhooks prüfen (HMAC-SHA256 über "id.timestamp.body", Secret = Base64 nach "whsec_")
async function verifySvix(secret, headers, raw) {
  const id = headers.get('svix-id'), ts = headers.get('svix-timestamp'), sig = headers.get('svix-signature');
  if (!id || !ts || !sig || !secret) return false;
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
  const keyBytes = Uint8Array.from(atob(secret.replace(/^whsec_/, '')), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(id + '.' + ts + '.' + raw)));
  const expected = btoa(String.fromCharCode(...mac));
  for (const part of sig.split(' ')) {
    const [v, s] = part.split(',');
    if (v === 'v1' && s && (await safeEqual(s, expected))) return true;
  }
  return false;
}
const htmlToText = (h) => String(h || '').replace(/<(br|\/p|\/div|\/li|\/tr)\b[^>]*>/gi, '\n').replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, '')
  .replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\n{3,}/g, '\n\n');
// Zitierten Verlauf ("Am … schrieb", "On … wrote", "> …") abschneiden, damit im Chat nur die neue Antwort steht
function stripQuoted(t) {
  const lines = String(t || '').replace(/\r\n/g, '\n').split('\n');
  const cut = lines.findIndex((l) => /^\s*(>|On .{4,200}wrote:?\s*$|Am .{4,200}schrieb.{0,80}:?\s*$|-{2,}\s*(Original|Ursprüngliche)|_{6,}|(Von|From|De|Od|Від|От|Nga):\s.+@)/i.test(l));
  const out = (cut > 0 ? lines.slice(0, cut) : lines).join('\n').trim();
  return out || String(t || '').trim();
}
const addrOf = (a) => { const m = String(a || '').match(/<([^>]+)>/); return (m ? m[1] : String(a || '')).trim().toLowerCase(); };

async function receivedAttachments(env, emailId) {
  const r = await fetch((env.RESEND_API_BASE || 'https://api.resend.com') + '/emails/receiving/' + encodeURIComponent(emailId) + '/attachments?limit=100',
    { headers: { Authorization: 'Bearer ' + (env.RESEND_RECEIVE_KEY || env.RESEND_API_KEY) } });
  if (!r.ok) throw new Error('Anhänge: ' + r.status + ' ' + (await r.text()).slice(0, 160));
  return (await r.json()).data || [];
}

async function handleInbound(env, d) {
  if (!d?.email_id) return;
  const dup = await env.DB.prepare('SELECT 1 FROM messages WHERE resend_id = ?').bind(d.email_id).first();
  if (dup) return;
  const r = await fetch((env.RESEND_API_BASE || 'https://api.resend.com') + '/emails/receiving/' + encodeURIComponent(d.email_id), { headers: { Authorization: 'Bearer ' + (env.RESEND_RECEIVE_KEY || env.RESEND_API_KEY) } }); // eigener Schlüssel mit Lesezugriff
  if (!r.ok) throw new Error('Empfangene Mail nicht abrufbar: ' + r.status + ' ' + (await r.text()).slice(0, 200));
  const e = await r.json();
  const text = stripQuoted(e.text || htmlToText(e.html)).slice(0, 8000);
  const recipients = [...(d.to || []), ...(d.received_for || []), ...(e.to || [])].map(addrOf);
  let b = null;
  for (const a of recipients) {
    const mm = a.match(/^([a-f0-9]{8})@/);
    if (mm) { b = await byCode(env, mm[1].toUpperCase()); if (b) break; }
  }
  const from = addrOf(e.from || d.from);
  const atts = (e.attachments || d.attachments || []).slice(0, 20).map((a) => ({ id: a.id, filename: a.filename || 'Anhang', content_type: a.content_type || 'application/octet-stream', size: a.size || null }));
  await logMessage(env, { code: b?.code || null, direction: 'in', from, to: recipients[0], subject: e.subject || d.subject, body: text, at: e.created_at || d.created_at, resendId: d.email_id, attachments: atts });
  let fwd = [];
  if (atts.length) {
    try { fwd = (await receivedAttachments(env, d.email_id)).filter((a) => a.download_url && (a.size || 0) < 15e6).map((a) => ({ filename: a.filename || 'Anhang', path: a.download_url })); }
    catch (err) { console.error('Anhänge nicht abrufbar:', err?.message || err); }
  }
  // Kopie an dich, damit keine Antwort untergeht
  await pushOwner(env, { title: '💬 ' + (b?.name || from), body: (text || (atts.length ? '📎 ' + atts.map((a) => a.filename).join(', ') : e.subject || d.subject || '')).slice(0, 200), tag: 'm-' + (b?.code || from) });
  if (ownerEmail(env)) {
    await sendOne(env, { to: ownerEmail(env), replyTo: from, attachments: fwd, subject: '💬 Antwort von ' + (b?.name || from) + ': ' + (e.subject || d.subject || ''),
      text: text + '\n\n— — —\n' + (b ? 'Buchung ' + b.code + ' · ' + whenText(b) + ' · ' + svcName(b) + '\n' : 'Keiner Buchung zugeordnet (Absender ' + from + ')\n')
        + 'Antworten am besten im Admin-Bereich (✉), dann bleibt der Verlauf vollständig:\n' + (env.PUBLIC_URL || '') + 'admin.html' });
  }
}

function notifyCancelled(env, b) {
  if (b.status === 'blockiert' || b.status === 'reserviert') return Promise.resolve();
  if (b.status === 'anfrage') return notifyDeclined(env, [b]); // Anfrage gelöscht: Absage (es wurde nichts berechnet)
  return sendMails(env, [customerMail(env, b, bilingual(b, (L) => m(L, 'subjCancelled'),
    (L) => `${greet(b, L)}\n\n${m(L, 'introCancelled', { when: whenText(b, L) })}\n\n${CONFIG.businessName}`))]);
}
// Erinnerung 1 h vorher – nur in der Sprache der Buchung, mit Vorbereitung (Remote: AnyDesk/ENET, vor Ort: pünktlich kommen)
const WHATSAPP_URL = 'https://wa.me/4962197506705';
// Vor Ort: mobiler Dienst ohne feste Betriebsstätte – Treffpunkt ist exakt der im Google-Pin markierte Parkplatz
const MEETING_URL = 'https://maps.app.goo.gl/MENd5qs3oVnoUtJdA';
const meetingLines = (L) => [`${m(L, 'lblMeetingPoint')}: ${m(L, 'meetingExact')}`, MEETING_URL, m(L, 'mobileNote')];
function reminderText(b, L) {
  const tz = b.tz && validTz(b.tz) ? b.tz : CONFIG.timezone;
  const start = berlinEpoch(b.date, b.hour);
  const loc = LOCALES[L] || 'de-DE';
  const hm = (ms) => new Intl.DateTimeFormat(loc, { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms));
  const day = new Intl.DateTimeFormat(loc, { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(start));
  const first = L === 'ko' && HANGUL_NAME.test(b.name || '') ? localName(b.name, L) : String(b.name || '').trim().split(/\s+/)[0] || b.name;
  const vars = { name: first, service: svcName(b, L) || b.service || '', when: `${day}, ${hm(start)}–${hm(start + 3_600_000)}`,
    yt: tz !== CONFIG.timezone ? m(L, 'remYourTime') : '', start: hm(start), wa: WHATSAPP_URL, loc: locationText(b, L),
    url: `https://anydesk.com/${L === 'de' ? 'de' : 'en'}/downloads` };
  const parts = [m(L, 'remHello', vars), '', m(L, 'remIntro', vars) + ' ' + m(L, 'remPhoto', vars), ''];
  if (b.location === 'vorort') parts.push(m(L, 'remOnSite', vars), '', ...meetingLines(L), '');
  else parts.push(m(L, 'remPrep', vars), '', `1. ${m(L, 'remStep1', vars)}`, `2. ${m(L, 'remStep2', vars)}`, `3. ${m(L, 'remStep3', vars)}`, '');
  parts.push(m(L, 'remQuestions', vars), '', m(L, 'remRegards', vars), 'VectraTech Mobility', `${m(L, 'lblCode')}: ${b.code}`);
  return parts.join('\n');
}
function notifyReminder(env, b) {
  const L = normLang(b.lang);
  return sendMails(env, [customerMail(env, b, { subject: `${m(L, 'subjReminder')} – ${CONFIG.businessName}`, text: reminderText(b, L) })]);
}
// Cron (alle 5 Min.): Erinnerung 1 h vorher an bestätigte Termine, abgelaufene Reservierungen freigeben
// ── Elektronische Widerrufsfunktion (§ 356a BGB) ──
// Jede Erklärung wird mit Zeitpunkt gespeichert, der Kunde bekommt sofort eine Eingangsbestätigung mit Inhalt, Datum und Uhrzeit.
// Es wird nichts automatisch storniert oder erstattet: Das macht der Inhaber im Admin.
const wdTime = (iso, L) => new Intl.DateTimeFormat(L === 'de' ? 'de-DE' : 'en-GB', { timeZone: CONFIG.timezone, dateStyle: 'long', timeStyle: 'medium' }).format(new Date(iso)) + (L === 'de' ? ' Uhr (deutsche Zeit)' : ' (German time)');
function withdrawalMail(w) {
  const de = `Hallo ${w.name},\n\nwir haben deinen Widerruf erhalten. Diese E-Mail bestätigt den Eingang.\n\nEingegangen am: ${wdTime(w.created_at, 'de')}\n\nInhalt deiner Erklärung:\n„Hiermit widerrufe ich den folgenden, von mir abgeschlossenen Vertrag:“\nVertrag: ${w.contract}\nName: ${w.name}\nE-Mail für die Eingangsbestätigung: ${w.email}\n\nWir prüfen deinen Widerruf und melden uns bei dir. Steht dir das Widerrufsrecht zu, zahlen wir dein Geld spätestens 14 Tage nach diesem Eingang zurück, über dasselbe Zahlungsmittel.\n\nFragen? Antworte einfach auf diese E-Mail.\n\nViele Grüße\nVectraTech Mobility\nAbderrahmen Feres Dhaou, Agnes-Miegel-Weg 11, 67067 Ludwigshafen am Rhein`;
  const en = `Hello ${w.name},\n\nwe have received your withdrawal. This email confirms receipt.\n\nReceived: ${wdTime(w.created_at, 'en')}\n\nContent of your statement:\n“I hereby withdraw from the following contract concluded by me:”\nContract: ${w.contract}\nName: ${w.name}\nEmail for the confirmation of receipt: ${w.email}\n\nWe will check your withdrawal and get back to you. If you are entitled to withdraw, we will refund you within 14 days of this receipt using the same means of payment.\n\nQuestions? Just reply to this email.\n\nKind regards\nVectraTech Mobility\nAbderrahmen Feres Dhaou, Agnes-Miegel-Weg 11, 67067 Ludwigshafen am Rhein, Germany`;
  const first = w.lang === 'en' ? en : de, second = w.lang === 'en' ? de : en;
  return { subject: w.lang === 'en' ? 'We have received your withdrawal / Dein Widerruf ist eingegangen – VectraTech' : 'Dein Widerruf ist eingegangen / We have received your withdrawal – VectraTech', text: `${first}\n\n\n──────────\n\n${second}` };
}
async function confirmWithdrawal(env, w) {
  if (!mailEnabled(env)) return false;
  const { ok } = await sendOne(env, { to: w.email, code: w.booking_code || undefined, replyTo: replyAddress(env, w.booking_code) || ownerEmail(env), ...withdrawalMail(w) });
  if (ok) await env.DB.prepare('UPDATE withdrawals SET confirmed_at = ? WHERE id = ?').bind(new Date().toISOString(), w.id).run();
  return ok;
}
// Cron: noch nicht verschickte Eingangsbestätigungen nachholen (z. B. Mail-Dienst kurz gestört), höchstens 3 Tage lang
async function confirmWithdrawals(env) {
  const { results } = await env.DB.prepare('SELECT * FROM withdrawals WHERE confirmed_at IS NULL AND created_at > ? AND created_at < ? LIMIT 5')
    .bind(new Date(Date.now() - 3 * 86_400_000).toISOString(), new Date(Date.now() - 120_000).toISOString()).all();
  for (const w of results) await confirmWithdrawal(env, w);
}

async function runScheduled(env, ctx) {
  if (!apiOrigin) apiOrigin = env.API_ORIGIN || 'https://vectratech-termine.vectratech.workers.dev';
  await purgeExpiredHolds(env, ctx);
  const t = Date.now();
  await env.DB.prepare("DELETE FROM hits WHERE ts < ? OR (ts < ? AND key NOT LIKE 'review-mail:%' AND key NOT LIKE 'widerruf-mail:%')").bind(t - 86_400_000, t - 3_600_000).run().catch(() => {});
  await confirmWithdrawals(env).catch((e) => console.error('Widerruf-Bestätigung:', e?.message || e));
  if (!mailEnabled(env)) return;
  const today = todayYMD();
  const { results } = await env.DB.prepare(
    "SELECT * FROM bookings WHERE status = 'offen' AND reminder_sent IS NULL AND email <> '' AND parked_at IS NULL AND date IN (?, ?)"
  ).bind(today, addDays(today, 1)).all();
  const now = Date.now();
  for (const b of results) {
    const start = berlinEpoch(b.date, b.hour);
    if (start - now > 60 * 60_000 || start <= now) continue;
    // Kurzfristig gebuchte Termine (weniger als 90 Min. vorher) bekommen keine zusätzliche Erinnerung
    const late = start - Date.parse(b.created_at) < 90 * 60_000;
    const res = await env.DB.prepare('UPDATE bookings SET reminder_sent = ? WHERE code = ? AND reminder_sent IS NULL')
      .bind(late ? 'übersprungen' : new Date().toISOString(), b.code).run();
    if (res.meta?.changes && !late) await notifyReminder(env, b, apiOrigin);
  }
}
function notifyPaid(env, bs) {
  const rows = Array.isArray(bs) ? bs : [bs];
  const b = rows[0];
  const sum = euro(Math.round(rows.reduce((s, r) => s + bookingPrice(r), 0) * 100) / 100);
  // Push und Mail gemeinsam abwarten – sonst beendet Cloudflare den Worker, bevor die Push-Nachricht raus ist
  return Promise.all([
    pushOwner(env, { title: '💶 Zahlung eingegangen: ' + b.name + (rows.length > 1 ? ` (${rows.length} Fahrzeuge)` : ''), body: sum + ' · ' + rows.map(pushWhen).join(' | '), tag: 'p-' + b.code }).catch(() => {}),
    sendMails(env, [{ to: ownerEmail(env), subject: `Zahlung eingegangen: ${b.name} (${sum})`,
      text: `Online-Zahlung per ${providerName(b.checkout_id)} eingegangen.\n\n${rows.map((r, i) => (rows.length > 1 ? `── Fahrzeug ${i + 1} ──\n` : '') + ownerDetails(r)).join('\n\n')}` }]),
  ]);
}
function notifyOrphanPayment(env, c) {
  return sendMails(env, [{ to: ownerEmail(env), subject: `ACHTUNG: Zahlung ohne Buchung (${c.amount} €)`,
    text: `Bei ${c.provider} ist eine Zahlung eingegangen, zu der keine Buchung (mehr) existiert – vermutlich wurde die Reservierung vorher verworfen.\nBitte im ${c.provider}-Dashboard prüfen und ggf. erstatten.\n\nCheckout: ${c.id}\nReferenz: ${c.ref}\nBetrag: ${c.amount} ${c.currency}` }]);
}

// ───────────────────────── Zahlung: Anbieter wählen (günstigster) ─────────────────────────
// SumUp online: 2,5 %. Stripe: EWR-Karten 1,5 % + 0,25 € (Premium 1,9 % + 0,25 €), Nicht-EWR ca. 3,25 % + 0,25 €.
// → Stripe nur für EU-Adressen und ab 26 € (Erwartungswert, siehe STRIPE_MIN_EUR), sonst SumUp.
// Bei Stripe nur Karten (inkl. Apple/Google Pay) – PayPal/Klarna kosten mehr.
const sumupEnabled = (env) => Boolean(env.SUMUP_API_KEY);
const stripeEnabled = (env) => Boolean(env.STRIPE_SECRET_KEY);
// SUMUP_PAUSED="1" (wrangler.toml): keine neuen SumUp-Checkouts, alles über Stripe. Bestehende SumUp-Zahlungen werden weiter geprüft.
const sumupNew = (env) => sumupEnabled(env) && String(env.SUMUP_PAUSED || '0') !== '1';
const payEnabled = (env) => sumupNew(env) || stripeEnabled(env);
// Günstigster Anbieter je Land (Stand 12/2026, Kartenland ≈ Rechnungsland):
//   Stripe: EWR-Karten 1,5 % + 0,25 € (Premium 1,9 % + 0,25 €), UK 2,5 % + 0,25 €, Rest der Welt 3,25 % + 0,25 €
//   SumUp online: pauschal 2,5 %
// → Stripe nur für EWR-Länder (EU + Island, Liechtenstein, Norwegen) ab STRIPE_MIN_EUR, sonst überall SumUp.
const EEA = ['AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU', 'IE', 'IT', 'LT', 'LU', 'LV',
  'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK', 'IS', 'LI', 'NO'];
const NON_EU = COUNTRIES.filter((c) => !EEA.includes(c)); // für die Seite (payRouting.nonEu): alle wählbaren Nicht-EWR-Länder
// Kartentyp ist vorher unbekannt → nach erwarteten Kosten wählen. Gleichstand bei Premiumanteil p:
//   x = 0,25 € / (1 % − 0,4 % · p)  →  p = 0: 25 €, p = 10 %: 26 €, p = 100 %: 42 €.
// Privatkunden zahlen ganz überwiegend mit Standardkarten (EU-Interchange-Deckel), daher 26 €.
// Damit läuft auch die 30-€-Anzahlung bei EWR-Adressen über Stripe.
const STRIPE_MIN_EUR = 26;
// Vor Ort: 30 € Anzahlung online, Rest mit Karte beim Termin (pay_method 'anzahlung', danach payment_status 'angezahlt').
// Die Anzahlung wird angerechnet und verfällt bei Nichterscheinen ohne Verschiebung.
const DEPOSIT_EUR = 30;
const isDeposit = (b) => b.pay_method === 'anzahlung';
const depositWord = (lang) => m(normLang(lang), 'depositWord'); // eigener Name: in handle() ist `m` lokal das Regex-Ergebnis
const amountDue = (b) => (isDeposit(b) ? Math.min(DEPOSIT_EUR, bookingPrice(b)) : bookingPrice(b));
const restDue = (b) => Math.max(0, bookingPrice(b) - amountDue(b));
// Was beim Termin noch zu kassieren ist (Admin: Knopf „Rest kassieren“ → SumUp-App / Tap to Pay)
// restLinked: Summe der Restbetrag-Links (bezahlt oder offen) – dieser Teil läuft online, nicht vor Ort
const openOnSite = (b, restLinked = 0) => (b.payment_status === 'bezahlt' ? 0 : b.payment_status === 'angezahlt' ? Math.max(0, restDue(b) - restLinked) : bookingPrice(b));
// Zahlungslink für den Rest, wenn ein angezahlter Vor-Ort-Termin auf remote umgestellt wird
const REST_TITLE = 'Restbetrag (Umstellung auf Remote)';
// Von Hand als bezahlt markiert (Admin): Zahlungsweg für Protokoll, Statistik und CSV
const MANUAL_VIA = { ueberweisung: 'Überweisung', bar: 'Bar', sonstiges: 'Sonstiges' };
async function restLinkedOf(env, code) {
  const r = await env.DB.prepare("SELECT SUM(amount) AS s FROM extra_payments WHERE booking_code = ? AND title = ? AND status IN ('bezahlt', 'offen')").bind(code, REST_TITLE).first().catch(() => null);
  return Math.round((r?.s || 0) * 100) / 100;
}
// Online bezahlter Anteil (Stripe/SumUp-Checkout): Anzahlung bzw. voller Preis
const onlinePaid = (b) => (b.checkout_id && isSettled(b) ? (isDeposit(b) ? amountDue(b) : bookingPrice(b)) : 0);
// Tatsächlich eingegangen: voller Preis (bezahlt) bzw. Anzahlung (angezahlt)
const paidTotal = (b) => (b.payment_status === 'bezahlt' ? bookingPrice(b) : b.payment_status === 'angezahlt' ? amountDue(b) : 0);
const isSettled = (b) => b.payment_status === 'bezahlt' || b.payment_status === 'angezahlt';
function payProvider(env, b, amount = amountDue(b)) {
  // b.country ist der deutsche Ländername (z. B. „Vereinigte Staaten“), ältere/Admin-Daten evtl. der Code
  const c = String(b.country || 'DE').trim();
  const inEea = EEA.some((x) => x === c.toUpperCase() || countryName(x) === c);
  const stripeCheaper = inEea && amount >= STRIPE_MIN_EUR;
  if (stripeEnabled(env) && (stripeCheaper || !sumupNew(env))) return 'stripe';
  return sumupNew(env) ? 'sumup' : '';
}
// Hinweis Kleinunternehmerregelung (§ 19 UStG) auf der Stripe-Bezahlseite
const KU_NOTE = {
  de: 'Gemäß § 19 UStG wird keine Umsatzsteuer berechnet (Kleinunternehmerregelung).',
  en: 'No VAT is charged under the German small business scheme (§ 19 UStG).',
  fr: 'Aucune TVA n\'est facturée conformément au § 19 UStG (régime allemand des petites entreprises).',
  pl: 'Zgodnie z § 19 niemieckiej ustawy o VAT (UStG) nie naliczamy podatku VAT (zwolnienie dla małych przedsiębiorców).',
  ru: 'НДС не начисляется согласно § 19 UStG (немецкий режим для малого предпринимательства).',
  hr: 'PDV se ne obračunava prema § 19 UStG (njemački režim za male poduzetnike).',
  sq: 'Nuk llogaritet TVSH sipas § 19 UStG (regjimi gjerman për bizneset e vogla).',
  it: 'IVA non applicata ai sensi del § 19 UStG (regime tedesco per piccole imprese).',
  es: 'No se aplica IVA conforme al § 19 UStG (régimen alemán de pequeñas empresas).',
  nl: 'Er wordt geen btw in rekening gebracht op grond van § 19 UStG (Duitse kleineondernemersregeling).',
  tr: 'Alman KDV Kanunu (UStG) madde 19 uyarınca KDV hesaplanmaz (küçük işletme düzenlemesi).',
  ko: '독일 부가가치세법(UStG) 제19조에 따라 부가가치세가 부과되지 않습니다(소규모 사업자 제도).',
  ar: 'لا تُحتسب ضريبة القيمة المضافة وفقاً لـ § 19 من قانون ضريبة المبيعات الألماني (UStG) (نظام المشروعات الصغيرة في ألمانيا).',
};
// Stripe-Checkout-Sessions beginnen mit cs_, alles andere ist ein SumUp-Checkout
const isStripeId = (id) => /^cs_(live|test)_[A-Za-z0-9]+$/.test(String(id || ''));
const providerName = (id) => (isStripeId(id) ? 'Stripe' : 'SumUp');

// ───────────────────────── Zahlung (Stripe Checkout) ─────────────────────────
// Benötigt: Secret STRIPE_SECRET_KEY. Webhook (checkout.session.completed) → /api/stripe/webhook;
// wir vertrauen dem Inhalt nicht, sondern fragen die Session bei Stripe nach.
const stripe = (env, path, params, extra = {}) => fetch(`https://api.stripe.com/v1${path}`, {
  method: params ? 'POST' : 'GET',
  headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, ...(params ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}), ...extra },
  ...(params ? { body: new URLSearchParams(params).toString() } : {}),
});
const STRIPE_LOCALES = { de: 'de', en: 'en', fr: 'fr', pl: 'pl', ru: 'ru', hr: 'hr', it: 'it', es: 'es', nl: 'nl', tr: 'tr', ko: 'ko' };
// rows: alle Fahrzeuge, die mit dieser Zahlung bezahlt werden (je Fahrzeug eine Position, eine Gebühr für alle).
// Referenz ist der Gruppencode (= Code der ersten Buchung), Einzelbuchungen behalten ihren eigenen Code.
async function stripeCheckout(env, b, back, origin, rows = [b]) {
  const ref = b.group_code || b.code;
  const params = {
    mode: 'payment',
    'allowed_payment_method_types[0]': 'card', // nur Karte inkl. Apple/Google Pay (günstigste Gebühren)
    client_reference_id: ref,
    'metadata[code]': ref,
    'payment_intent_data[description]': rows.length > 1
      ? `${CONFIG.businessName}: ${rows.length} Termine (Codes ${rows.map((r) => r.code).join(', ')})`
      : `${CONFIG.businessName}: ${svcName(b)} (${fmtDE(b.date)}, Code ${b.code})`,
    'payment_intent_data[metadata][code]': ref,
    success_url: `${back}&zahlung=zurueck`,
    cancel_url: `${back}&zahlung=abbruch`, // abgebrochen: Seite muss nicht auf die Zahlung warten
    locale: STRIPE_LOCALES[normLang(b.lang)] || 'auto',
    // Kleinunternehmer: keine USt (kein automatic_tax/tax_rates), Hinweis auf der Bezahlseite
    'custom_text[submit][message]': KU_NOTE[normLang(b.lang)] || KU_NOTE.de,
    // Stripe verlangt mind. 30 Min. Laufzeit; nach Ablauf der Reservierung wird die Session aktiv beendet (purgeExpiredHolds)
    expires_at: String(Math.floor(Date.now() / 1000) + 31 * 60),
  };
  rows.forEach((r, i) => {
    const li = `line_items[${i}]`;
    params[`${li}[quantity]`] = '1';
    params[`${li}[price_data][currency]`] = 'eur';
    params[`${li}[price_data][unit_amount]`] = String(Math.round(amountDue(r) * 100));
    params[`${li}[price_data][product_data][name]`] = `${isDeposit(r) ? depositWord(r.lang) + ': ' : ''}${svcName(r, normLang(r.lang))} – ${fmtDE(slotOf(r).date)}${rows.length > 1 ? `, ${pad(slotOf(r).hour)}:00` : ''}`;
    params[`${li}[price_data][product_data][description]`] = `${CONFIG.businessName}, Code ${r.code}`;
  });
  if (b.email) params.customer_email = b.email;
  const r = await stripe(env, '/checkout/sessions', params);
  const s = await r.json().catch(() => ({}));
  if (!r.ok || !s.url) {
    console.error('Stripe-Checkout fehlgeschlagen:', r.status, JSON.stringify(s?.error || s).slice(0, 400));
    // Grund in der Admin-Notiz festhalten (ohne Schlüssel), damit Fehler ohne Log-Zugriff sichtbar sind
    await addAdminLog(env, b, `⚠ Stripe-Checkout fehlgeschlagen (${r.status}): ${String(s?.error?.code || s?.error?.type || '')} ${String(s?.error?.message || '').slice(0, 200)}`).catch(() => {});
    return null;
  }
  return { id: s.id, url: s.url };
}
async function stripeSession(env, id) {
  const r = await stripe(env, `/checkout/sessions/${encodeURIComponent(id)}`);
  if (!r.ok) return null;
  const s = await r.json();
  return { id: s.id, paid: s.payment_status === 'paid', status: s.status, code: String(s.client_reference_id || s.metadata?.code || '').toUpperCase(),
    amount: Number(s.amount_total || 0) / 100, currency: String(s.currency || '').toUpperCase() };
}
// Offene Session beenden, damit nach Freigabe des Slots niemand mehr zahlen kann
const stripeExpire = (env, id) => stripe(env, `/checkout/sessions/${encodeURIComponent(id)}/expire`, {}).catch(() => null);

// ───────────────────────── Zahlung (SumUp Hosted Checkout) ─────────────────────────
// Benötigt: Secret SUMUP_API_KEY und SUMUP_MERCHANT_CODE. Ein Checkout gilt nur 30 Minuten, deshalb
// verlinken wir /api/bookings/<code>/pay – das erzeugt bei jedem Klick einen frischen Checkout.
const sumup = (env, path, init = {}) => fetch(`https://api.sumup.com/v0.1${path}`, {
  ...init, headers: { Authorization: `Bearer ${env.SUMUP_API_KEY}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
});
// Händlercode: aus SUMUP_MERCHANT_CODE oder automatisch über den API-Schlüssel (GET /me)
let cachedMerchantCode = '';
async function merchantCode(env) {
  if (env.SUMUP_MERCHANT_CODE) return env.SUMUP_MERCHANT_CODE;
  if (cachedMerchantCode) return cachedMerchantCode;
  const r = await sumup(env, '/me');
  const me = await r.json().catch(() => ({}));
  cachedMerchantCode = me?.merchant_profile?.merchant_code || '';
  if (!cachedMerchantCode) console.error('SumUp-Händlercode nicht ermittelbar:', r.status);
  return cachedMerchantCode;
}
const later = (ctx, promise) => (ctx ? ctx.waitUntil(promise) : promise);
// Fragt den Checkout bei SumUp ab. Bei erfolgter Zahlung: als bezahlt markieren und – falls die Buchung bis
// dahin nur reserviert war – jetzt bestätigen und die Bestätigungsmails verschicken (genau einmal).
// Einheitliche Sicht auf einen Checkout beider Anbieter: { id, paid, code, amount, currency, provider, ref }
async function fetchPayment(env, checkoutId) {
  if (isStripeId(checkoutId)) {
    if (!stripeEnabled(env)) return null;
    const s = await stripeSession(env, checkoutId);
    return s && { ...s, provider: 'Stripe', ref: s.code };
  }
  if (!sumupEnabled(env)) return null;
  const r = await sumup(env, `/checkouts/${encodeURIComponent(checkoutId)}`);
  if (!r.ok) return null;
  const c = await r.json();
  return { id: c.id, paid: c.status === 'PAID', code: String(c.checkout_reference || '').slice(0, 8).toUpperCase(),
    amount: Number(c.amount), currency: c.currency, provider: 'SumUp', ref: c.checkout_reference };
}
// Eine Zahlung kann mehrere Fahrzeuge (Zeilen einer Gruppe) abdecken: Referenz = Gruppencode bzw. Code der Einzelbuchung.
// Bezahlt werden die offenen Zeilen mit genau dieser checkout_id (Fallback: alle online zu zahlenden offenen Zeilen,
// falls ein älterer Checkout bezahlt wurde). Der Betrag muss die Summe abdecken – sonst wird nichts als bezahlt gewertet.
// want: Code der Buchung, die der Aufrufer zurückhaben will (Geschwister einer Gruppe teilen sich die checkout_id).
async function markPaidIfPaid(env, ctx, checkoutId, origin, want) {
  const c = await fetchPayment(env, checkoutId);
  if (!c) return null;
  if (/^EX\d+/i.test(String(c.ref || c.code || ''))) { await markExtraPaid(env, c); return null; } // Zusatzzahlung, keine Buchungszahlung
  const code = c.code;
  if (!c.paid || !/^[A-F0-9]{8}$/.test(code)) return null;
  const rows = await byRef(env, code);
  if (!rows.length) { later(ctx, notifyOrphanPayment(env, c)); return null; }
  const pick = (list) => (want ? list.find((r) => r.code === want) || null : list.find((r) => r.code === code) || list[0]);
  const open = rows.filter((r) => !isSettled(r) && r.status !== 'blockiert' && r.status !== 'anfrage');
  let target = open.filter((r) => r.checkout_id === c.id);
  if (!target.length) target = rows.length > 1 ? open.filter((r) => r.pay_method !== 'vorort') : open;
  if (!target.length) return pick(rows); // schon bezahlt
  if (c.currency !== 'EUR' || Math.round(Number(c.amount) * 100) < Math.round(sumDue(target) * 100)) return null; // Betrag passt nicht
  const now = new Date().toISOString();
  const updated = target.map((r) => ({ ...r, payment_status: isDeposit(r) && restDue(r) > 0 ? 'angezahlt' : 'bezahlt', paid_at: now, checkout_id: c.id,
    status: r.status === 'reserviert' ? 'offen' : r.status, wasReserved: r.status === 'reserviert' }));
  // Ein Batch = eine Transaktion: Webhook und Rücksprung gleichzeitig → nur einer bekommt changes und verschickt Mails
  const res = await env.DB.batch(updated.map((r) => env.DB.prepare(
    "UPDATE bookings SET payment_status = ?, paid_at = ?, checkout_id = ?, status = CASE WHEN status = 'reserviert' THEN 'offen' ELSE status END " +
    "WHERE code = ? AND (payment_status IS NULL OR payment_status NOT IN ('bezahlt', 'angezahlt'))"
  ).bind(r.payment_status, now, c.id, r.code)));
  const changed = updated.filter((r, i) => res[i]?.meta?.changes).map(({ wasReserved, ...r }) => ({ ...r, _new: wasReserved }));
  if (changed.length) {
    const booked = changed.filter((r) => r._new), paidLater = changed.filter((r) => !r._new);
    if (booked.length) later(ctx, notifyBooked(env, booked, origin || apiOrigin));
    if (paidLater.length) later(ctx, notifyPaid(env, paidLater));
    for (const r of changed) if (r.payment_status === 'bezahlt' && lcEligible(r)) later(ctx, lcApprove(env, r, 'online bezahlt'));
  }
  const clean = updated.map(({ wasReserved, ...r }) => r);
  return pick([...clean, ...rows.filter((r) => !clean.some((u) => u.code === r.code))]);
}
// ───────── Zahlungslink mit eigenem Betrag (Zusatzzahlung zu einer Buchung) ─────────
// Öffentlicher Link /api/extra/<id>.<token>: erzeugt bei jedem Klick einen frischen Checkout (SumUp oder Stripe,
// gleiche Wahl wie bei Buchungen: Stripe nur im EWR ab STRIPE_MIN_EUR). Erkennung über Webhook oder Rücksprung.
const extraToken = async (env, id) => (await hmacHex(env.ADMIN_PASSWORD, `extra-pay:${id}`)).slice(0, 32);
const extraUrl = async (env, origin, id) => `${origin}/api/extra/${id}.${await extraToken(env, id)}`;
const extraRef = (x) => `EX${x.id}`;
async function markExtraPaid(env, c) {
  const id = Number(String(c.ref || c.code).match(/^EX(\d+)/i)[1]);
  const x = await env.DB.prepare('SELECT * FROM extra_payments WHERE id = ?').bind(id).first();
  if (!x || x.status === 'bezahlt' || !c.paid) return x;
  if (c.currency !== 'EUR' || Number(c.amount) < Number(x.amount)) return x; // Betrag passt nicht
  const res = await env.DB.prepare("UPDATE extra_payments SET status = 'bezahlt', paid_at = ?, checkout_id = ?, provider = ? WHERE id = ? AND status != 'bezahlt'")
    .bind(new Date().toISOString(), c.id, c.provider, id).run();
  if (res.meta?.changes) {
    const b = await byCode(env, x.booking_code);
    if (b) await addAdminLog(env, b, `💶 Zahlungslink ${euro(x.amount)} bezahlt (${c.provider})${x.title ? ': ' + x.title : ''}`).catch(() => {});
    await pushOwner(env, { title: '💶 Zahlungslink bezahlt: ' + (b?.name || x.booking_code), body: `${euro(x.amount)} ${c.provider}${x.title ? ' · ' + x.title : ''}`, tag: 'x-' + x.id }).catch(() => {});
  }
  return { ...x, status: 'bezahlt' };
}
// Anbieter eines Zahlungslinks: im Admin gewählt (provider), sonst automatisch der günstigere
const autoProviderName = (env, b, amount) => (payProvider(env, b || {}, Number(amount)) === 'stripe' ? 'Stripe' : 'SumUp');
const providerOk = (env, name) => (name === 'Stripe' ? stripeEnabled(env) : name === 'SumUp' ? sumupNew(env) : false);
const extraProvider = (env, b, x) => (providerOk(env, x.provider) ? x.provider : autoProviderName(env, b, x.amount));
async function extraCheckout(env, x, b, link, origin) {
  const L = normLang(b?.lang);
  const what = `${CONFIG.businessName}: ${x.title || (L === 'de' ? 'Zahlung' : 'Payment')} (Code ${x.booking_code})`;
  if (extraProvider(env, b, x) === 'Stripe') {
    const params = {
      mode: 'payment', 'allowed_payment_method_types[0]': 'card', 'line_items[0][quantity]': '1',
      'line_items[0][price_data][currency]': 'eur', 'line_items[0][price_data][unit_amount]': String(Math.round(Number(x.amount) * 100)),
      'line_items[0][price_data][product_data][name]': x.title || (L === 'de' ? 'Zahlung' : 'Payment'),
      'line_items[0][price_data][product_data][description]': `${CONFIG.businessName}, Code ${x.booking_code}`,
      client_reference_id: extraRef(x), 'metadata[extra]': String(x.id), 'metadata[code]': x.booking_code,
      'payment_intent_data[description]': what, 'payment_intent_data[metadata][code]': x.booking_code,
      success_url: `${link}?fertig=1`, cancel_url: link, locale: STRIPE_LOCALES[L] || 'auto',
      'custom_text[submit][message]': KU_NOTE[L] || KU_NOTE.de,
    };
    if (b?.email) params.customer_email = b.email;
    const r = await stripe(env, '/checkout/sessions', params);
    const s = await r.json().catch(() => ({}));
    if (!r.ok || !s.url) { console.error('Stripe-Zahlungslink fehlgeschlagen:', r.status, JSON.stringify(s?.error || s).slice(0, 300)); return null; }
    return { id: s.id, url: s.url, provider: 'Stripe' };
  }
  const r = await sumup(env, '/checkouts', { method: 'POST', body: JSON.stringify({
    checkout_reference: `${extraRef(x)}-${Date.now()}`, amount: Number(x.amount), currency: 'EUR', merchant_code: await merchantCode(env),
    description: `${what}. ${KU_NOTE[L] || KU_NOTE.de}`, return_url: `${origin}/api/sumup/webhook`, redirect_url: `${link}?fertig=1`,
    hosted_checkout: { enabled: true } }) });
  const c = await r.json().catch(() => ({}));
  if (!r.ok || !c.hosted_checkout_url) { console.error('SumUp-Zahlungslink fehlgeschlagen:', r.status, JSON.stringify(c).slice(0, 300)); return null; }
  return { id: c.id, url: c.hosted_checkout_url, provider: 'SumUp' };
}
function extraPage(lang, kind, x) {
  const de = normLang(lang) === 'de';
  const T = {
    paid: de ? ['Vielen Dank!', `Deine Zahlung über ${euro(x.amount)} ist eingegangen.`] : ['Thank you!', `Your payment of ${euro(x.amount)} has been received.`],
    pending: de ? ['Zahlung wird geprüft', 'Falls du gerade bezahlt hast, kann die Bestätigung einen Moment dauern. Lade die Seite gleich neu.'] : ['Checking payment', 'If you just paid, confirmation may take a moment. Please reload this page shortly.'],
    gone: de ? ['Link nicht mehr gültig', 'Dieser Zahlungslink wurde zurückgezogen. Bitte melde dich bei uns.'] : ['Link no longer valid', 'This payment link has been withdrawn. Please contact us.'],
    error: de ? ['Zahlung gerade nicht möglich', 'Bitte versuche es später erneut oder melde dich bei uns.'] : ['Payment currently unavailable', 'Please try again later or contact us.'],
  }[kind];
  const h = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const html = `<!DOCTYPE html><html lang="${de ? 'de' : 'en'}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${h(CONFIG.businessName)}</title>` +
    `<body style="font-family:system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1.25rem;text-align:center;color:#111"><h1 style="font-size:1.5rem">${h(T[0])}</h1><p>${h(T[1])}</p>` +
    `<p style="color:#666;font-size:.9rem">${h(CONFIG.businessName)} · Code ${h(x?.booking_code || '')}</p></body></html>`;
  return new Response(html, { status: kind === 'gone' ? 410 : 200, headers: { 'Content-Type': 'text/html; charset=utf-8', ...BASE_HEADERS } });
}

// Bezahlfrist nach Freigabe einer Remote-Start-Anfrage (der Kunde liest eine Mail, sitzt nicht im Checkout) –
// so lange bleibt der Termin reserviert, höchstens bis Terminbeginn
const REQUEST_PAY_HOURS = 48;
// Ende der Reservierung: normale Buchung paymentHoldMinutes nach dem Absenden, freigegebene Anfrage REQUEST_PAY_HOURS nach der Freigabe
const holdUntilMs = (b) => (b.approved_at
  ? Math.min(Date.parse(b.approved_at) + REQUEST_PAY_HOURS * 3_600_000, berlinEpoch(b.date, b.hour))
  : Date.parse(b.created_at) + CONFIG.paymentHoldMinutes * 60_000);
const holdExpired = (b) => b.status === 'reserviert' && Date.now() > holdUntilMs(b);
// Abgelaufene, unbezahlte Reservierungen freigeben (vorher sicherheitshalber bei SumUp nachfragen)
// Gelöschte Aufträge für die Statistik festhalten (vor dem DELETE aufrufen; ein Fehler blockiert das Löschen nicht)
// Erstattbare Zahlungsquellen einer Buchung (aktiv ODER storniert) ermitteln. Bei Stripe ist der Anbieter die
// Quelle der Wahrheit (eingezogen/erstattet); SumUp/Tap/bar nutzen gespeicherte Beträge + unsere refunds-Tabelle als Deckel.
// Quellen: 'main' (Online-Checkout, Stripe/SumUp), 'tap' (SumUp Tap vor Ort), 'manual' (bar/Überweisung → nur vermerken).
async function refundSources(env, code) {
  let where = null, o = null;
  const b = await byCode(env, code);
  if (b && b.status !== 'blockiert') {
    where = 'booking';
    const tapCents = b.onsite_tx ? Math.round((Number(b.onsite_amount) || 0) * 100) : 0;
    o = { checkout_id: b.checkout_id, onsite_tx: b.onsite_tx, tap_cents: tapCents,
      online_cents: Math.round(onlinePaid(b) * 100), paid_cents: Math.round(paidTotal(b) * 100) };
  } else {
    const c = await env.DB.prepare('SELECT * FROM cancellations WHERE code = ? ORDER BY cancelled_at DESC LIMIT 1').bind(code).first();
    if (!c) return { found: false };
    let s = {}; try { s = c.snapshot ? JSON.parse(c.snapshot) : {}; } catch { /* leer */ }
    where = 'cancellation';
    const tapCents = s.onsite_tx ? Math.round((Number(s.onsite_amount) || 0) * 100) : 0;
    o = { checkout_id: c.checkout_id, onsite_tx: s.onsite_tx || null, tap_cents: tapCents,
      online_cents: Math.round((Number(c.online_amount) || 0) * 100), paid_cents: Math.round((Number(c.paid_amount) || 0) * 100) };
  }
  // Bereits (an)erstattet, je Zahlungsquelle: NUR für diesen Code (Anteil dieser Buchung an der Quelle).
  const already = {};
  try {
    const rf = await env.DB.prepare("SELECT source_ref, SUM(amount_cents) AS c FROM refunds WHERE code = ? AND status IN ('pending', 'erstattet') GROUP BY source_ref").bind(code).all();
    for (const r of rf.results) already[r.source_ref || ''] = r.c || 0;
  } catch { /* Tabelle evtl. noch nicht angelegt */ }
  const sum = (ref) => already[ref || ''] || 0;
  // Summe ALLER Codes zu einer source_ref (Gruppen-Checkouts teilen sich eine Zahlung → gemeinsamer Deckel beim Anbieter).
  const sumAll = async (ref) => {
    if (!ref) return 0;
    try { const r = await env.DB.prepare("SELECT COALESCE(SUM(amount_cents), 0) AS c FROM refunds WHERE source_ref = ? AND status IN ('pending', 'erstattet')").bind(ref).first(); return r?.c || 0; }
    catch { return 0; }
  };
  const sources = [];
  // 1) Haupt-Online-Zahlung. Achtung: Gruppen-Buchungen teilen sich EINE checkout_id, der Anbieter meldet also den
  //    GRUPPEN-Gesamtbetrag. Pro Buchung wird daher auf den Anteil dieser Zeile (online_cents) begrenzt; der Anbieter-Rest
  //    (captured − refunded über die ganze Gruppe) ist die harte Obergrenze. Der SQL-Deckel (source_ref) hält die Gruppe gesamt.
  if (o.checkout_id && o.online_cents > 0) {
    const share = o.online_cents, mine = sum(o.checkout_id); // Anbieter-ref ist noch unbekannt bei Fehler → checkout_id als Anzeige-Schlüssel
    if (isStripeId(o.checkout_id)) {
      const t = stripeEnabled(env) ? await stripeRefundTarget((pa, pr, hd) => stripe(env, pa, pr, hd), o.checkout_id) : { ok: false, error: 'Stripe ist nicht konfiguriert.' };
      if (t.ok) {
        const providerRemaining = Math.max(0, t.capturedCents - (t.refundedCents || 0)); // Gruppen- + Dashboard-weit (Stripe ist maßgeblich)
        const mineOnRef = sum(t.paymentIntent);
        const refundable = Math.min(Math.max(0, share - mineOnRef), providerRemaining);
        sources.push({ key: 'main', source: 'stripe', provider: 'Stripe', ref: t.paymentIntent, captured_cents: t.capturedCents, share_cents: share, refunded_cents: mineOnRef, refundable_cents: refundable });
      } else sources.push({ key: 'main', source: 'stripe', provider: 'Stripe', ref: null, captured_cents: share, share_cents: share, refunded_cents: mine, refundable_cents: 0, error: t.error });
    } else {
      const t = sumupEnabled(env) ? await sumupRefundTarget((pa, init) => sumup(env, pa, init), { checkoutId: o.checkout_id }) : { ok: false, error: 'SumUp ist nicht konfiguriert.' };
      if (t.ok) {
        const captured = t.capturedCents != null ? t.capturedCents : share;
        const groupRefunded = Math.max(await sumAll(t.txnId), t.alreadyRefunded ? captured : 0); // SumUp nennt keinen erstatteten Betrag → eigene Tabelle (alle Codes)
        const providerRemaining = Math.max(0, captured - groupRefunded);
        const refundable = Math.min(Math.max(0, share - sum(t.txnId)), providerRemaining);
        sources.push({ key: 'main', source: 'sumup', provider: 'SumUp', ref: t.txnId, captured_cents: captured, share_cents: share, refunded_cents: sum(t.txnId), refundable_cents: refundable });
      } else sources.push({ key: 'main', source: 'sumup', provider: 'SumUp', ref: null, captured_cents: share, share_cents: share, refunded_cents: mine, refundable_cents: 0, error: t.error });
    }
  }
  // 2) Vor-Ort-Kartenzahlung (SumUp Tap): transaction_code direkt erstattbar, pro Buchung (kein Gruppen-Sharing).
  if (o.onsite_tx && o.tap_cents > 0) {
    const captured = o.tap_cents;
    sources.push({ key: 'tap', source: 'sumup-tap', provider: 'SumUp', ref: o.onsite_tx, captured_cents: captured, share_cents: captured, refunded_cents: sum(o.onsite_tx), refundable_cents: Math.max(0, captured - sum(o.onsite_tx)) });
  }
  // 3) Zahlungslinks (Rest nach Anzahlung, /extra): eigene Online-Kartenzahlungen mit eigener checkout_id. Hier NICHT
  //    automatisch erstattbar – nur als Hinweis zeigen, damit sie weder unsichtbar sind noch fälschlich im Bar-Topf landen.
  let extraRestOnline = 0; // NUR Restbetrags-Links (REST_TITLE) sind Teil des Buchungspreises → aus dem Bar-Topf raus.
  try {                    // Zusatz-Links (andere Titel) liegen OBEN DRAUF (nicht in paidTotal) – nicht abziehen, aber anzeigen.
    const ex = await env.DB.prepare("SELECT id, amount, provider, title FROM extra_payments WHERE booking_code = ? AND status = 'bezahlt' AND checkout_id IS NOT NULL").bind(code).all();
    for (const x of ex.results) {
      const cents = Math.round((Number(x.amount) || 0) * 100);
      if (cents <= 0) continue;
      if (x.title === REST_TITLE) extraRestOnline += cents;
      sources.push({ key: `extra:${x.id}`, source: 'extra', provider: x.provider === 'sumup' ? 'SumUp' : x.provider === 'stripe' ? 'Stripe' : (x.provider || 'Online'),
        ref: null, captured_cents: cents, share_cents: cents, refunded_cents: 0, refundable_cents: 0, info: true,
        error: 'Über einen Zahlungslink bezahlt – bitte direkt im Anbieter-Dashboard erstatten.' });
    }
  } catch { /* Tabelle evtl. nicht vorhanden */ }
  // 4) Bar / Überweisung: alles Eingegangene, das nicht online, nicht per Tap und nicht über einen Restbetrags-Link kam. Nur vermerken.
  const manualCaptured = Math.max(0, o.paid_cents - o.online_cents - o.tap_cents - extraRestOnline);
  if (manualCaptured > 0) {
    const ref = `manual:${code}`;
    sources.push({ key: 'manual', source: 'manuell', provider: 'manuell', ref, captured_cents: manualCaptured, share_cents: manualCaptured, refunded_cents: sum(ref), refundable_cents: Math.max(0, manualCaptured - sum(ref)), manual: true });
  }
  return { found: true, where, sources };
}

async function archiveBooking(env, b, reason) {
  if (!b || b.status === 'blockiert') return;
  try {
    await env.DB.prepare('INSERT INTO cancellations (code, date, hour, name, service, price, status_before, payment_status, pay_method, location, checkout_id, paid_amount, online_amount, reason, created_at, cancelled_at, snapshot) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(b.code, slotOf(b).date, slotOf(b).hour, b.name || null, b.service || null, bookingPrice(b), b.status || null, b.payment_status || null, b.pay_method || null,
        b.location || null, b.checkout_id || null, paidTotal(b), onlinePaid(b), reason, b.created_at || null, new Date().toISOString(),
        reason === 'storniert' || reason === 'abgelehnt' ? JSON.stringify(b) : null).run(); // Storno/Absage: kompletter Auftrag als Historie
  } catch (e) { console.error('Archiv fehlgeschlagen:', e?.message || e); }
}

// Abgelaufene Reservierung freigeben – immer die ganze Gruppe (mehrere Fahrzeuge) zusammen:
// offene Checkouts erst schließen, dann final prüfen, ob doch bezahlt wurde; sonst alle noch reservierten Zeilen löschen.
// true = freigegeben (nicht bezahlt)
// early: Kunde will nach abgebrochener Zahlung einen anderen Termin → vor Ablauf freigeben. Nicht bei SumUp: dessen Checkout
// lässt sich nicht schließen (sonst könnte jemand noch für einen freigegebenen Termin zahlen), und nicht bei freigegebenen Anfragen.
async function releaseHold(env, ctx, b, { early = false } = {}) {
  const rows = (await groupRows(env, b)).filter((r) => r.status === 'reserviert');
  if (early && rows.some((r) => r.approved_at || (r.checkout_id && !isStripeId(r.checkout_id)))) return false;
  if (payEnabled(env)) {
    for (const id of new Set(rows.map((r) => r.checkout_id).filter(Boolean))) {
      if (isStripeId(id) && stripeEnabled(env)) await stripeExpire(env, id); // erst schließen, dann final prüfen
      await markPaidIfPaid(env, ctx, id).catch(() => null);
    }
  }
  const gone = [];
  // Frist der Gruppe = früheste Frist (freigegebene Anfragen: höchstens bis zum ersten Termin) → alle noch reservierten Zeilen zusammen freigeben
  const fresh = await groupRows(env, b);
  if (!early && !fresh.some(holdExpired)) return false;
  for (const r of fresh.filter((x) => x.status === 'reserviert')) {
    const del = await env.DB.prepare("DELETE FROM bookings WHERE code = ? AND status = 'reserviert'").bind(r.code).run();
    if (del.meta?.changes) { await archiveBooking(env, r, 'abgelaufen'); gone.push(r); }
  }
  // Freigegebene Anfrage nicht bezahlt → Kunde erfährt, dass der Termin wieder frei ist (normale 30-Min.-Reservierungen: keine Mail)
  const approved = gone.filter((r) => r.approved_at);
  if (approved.length && approved[0].email && mailEnabled(env)) later(ctx, notifyPayExpired(env, approved).catch(() => {}));
  return gone.length > 0;
}
async function purgeExpiredHolds(env, ctx) {
  const limit = new Date(Date.now() - CONFIG.paymentHoldMinutes * 60_000).toISOString();
  // freigegebene Anfragen (approved_at) haben eine eigene, längere Frist – deshalb mitladen und per holdExpired prüfen
  const { results } = await env.DB.prepare("SELECT * FROM bookings WHERE status = 'reserviert' AND parked_at IS NULL AND (created_at < ? OR approved_at IS NOT NULL)").bind(limit).all();
  const done = new Set();
  for (const row of results.filter(holdExpired)) {
    if (done.has(groupKey(row))) continue;
    done.add(groupKey(row));
    const released = await releaseHold(env, ctx, row);
    if (released && row.approved_at) later(ctx, pushOwner(env, { title: '⌛ Zahlungsfrist abgelaufen: ' + row.name, body: 'Freigegebene Anfrage nicht bezahlt – Termin wieder frei, Kunde wurde informiert · ' + pushWhen(row), tag: 'h-' + row.code }).catch(() => {}));
  }
  // Anfragen ohne Freigabe verfallen spätestens mit dem Terminbeginn – immer die ganze Anfrage (alle Fahrzeuge)
  const { results: reqs } = await env.DB.prepare("SELECT * FROM bookings WHERE status = 'anfrage' AND date <= ?").bind(todayYMD()).all();
  for (const row of reqs.filter((r) => berlinEpoch(r.date, r.hour) <= Date.now())) {
    if (done.has(groupKey(row))) continue;
    done.add(groupKey(row));
    const gone = [];
    for (const r of (await groupRows(env, row)).filter((x) => x.status === 'anfrage')) {
      const del = await env.DB.prepare("DELETE FROM bookings WHERE code = ? AND status = 'anfrage'").bind(r.code).run();
      if (del.meta?.changes) { await archiveBooking(env, r, 'abgelaufen'); gone.push(r); }
    }
    if (!gone.length) continue;
    later(ctx, notifyExpiredRequest(env, gone).catch(() => {}));
    later(ctx, pushOwner(env, { title: '⌛ Anfrage verfallen: ' + row.name, body: 'Nicht rechtzeitig freigegeben – Kunde wurde informiert (kann neu buchen) · ' + gone.map(pushWhen).join(' | '), tag: 'h-' + row.code }).catch(() => {}));
  }
}

// ───────────────────────── HTTP-Hilfen ─────────────────────────
function corsHeaders(req, env) {
  const origin = req.headers.get('Origin');
  const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!origin || !allowed.includes(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Expose-Headers': 'Content-Disposition, X-Export-Info',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}
const BASE_HEADERS = { 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };

async function readJson(req, limit = 8 * 1024) {
  const text = await req.text();
  if (text.length > limit) throw new Error('too large');
  return JSON.parse(text || '{}');
}
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
function csvCell(v) {
  // { text }: Excel soll den Wert als Text zeigen (Telefon mit „+“, PLZ mit führender 0) – geschrieben als ="…"
  if (v && typeof v === 'object' && 'text' in v) return `"=""${String(v.text).replace(/"/g, '')}"""`;
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
}

// ───────── CSV-Export für Excel (deutsch): Semikolon, Dezimalkomma, deutsche Datumsangaben, Berliner Zeit ─────────
const csvEur = (n) => (Math.round((Number(n) || 0) * 100) / 100).toFixed(2).replace('.', ',');
const asText = (s) => { const v = String(s ?? '').trim(); return /^[0-9+][0-9 ()\/.-]{0,39}$/.test(v) ? { text: v } : v; };
const oneLine = (s) => String(s ?? '').replace(/\s*[\r\n]+\s*/g, ' · ').trim();
function berlinAt(iso) {
  const t = Date.parse(iso || '');
  if (!Number.isFinite(t)) return null;
  const p = berlinParts(t), ymd = `${p.y}-${pad(p.m)}-${pad(p.d)}`;
  return { ymd, de: fmtDE(ymd), time: `${pad(p.h)}:${pad(p.min)}` };
}
const deStamp = (iso) => { const a = berlinAt(iso); return a ? `${a.de} ${a.time}` : ''; };
const CSV_STATUS = { anfrage: 'Anfrage (wartet auf Freigabe)', reserviert: 'reserviert (Zahlung offen)', offen: 'offen', erledigt: 'erledigt', nicht_erschienen: 'nicht erschienen' };
const CSV_PAY = { online: 'online', anzahlung: 'Anzahlung online + Rest vor Ort', vorort: 'bar/Karte vor Ort' };
// Anschrift für die Rechnung, je Feld eine Spalte: [Straße Nr., PLZ, Ort]; PLZ mit führender 0 als Text, sonst kürzt die Tabelle sie
const csvAddress = (b) => [oneLine(b.street).replace(/,+$/, ''), /^0/.test(b.zip || '') ? asText(b.zip) : b.zip || '', [b.city, b.state].filter(Boolean).join(', ')];
const csvFile = (rows) => '\uFEFF' + rows.map((r) => r.map(csvCell).join(';')).join('\r\n') + '\r\n';
const uniq = (a) => [...new Set(a.filter(Boolean))];
const r2 = (n) => Math.round(n * 100) / 100;
// Zahlungseingang einer Buchung aufteilen: online (Checkout), vor Ort, über bezahlte Restbetrag-Links (stehen als eigene
// Zahlung in extra_payments – nicht doppelt zählen) und Rest ohne Zahlungsdaten (manuell als bezahlt markiert)
function splitPaid(paid, online, onsiteAmount, restLinkPaid = 0) {
  online = Math.min(online, paid);
  const onsite = Math.min(Number(onsiteAmount) || 0, paid - online);
  const viaLink = Math.min(restLinkPaid, Math.max(0, paid - online - onsite));
  return { direct: r2(paid - viaLink), online, onsite, rest: r2(paid - online - onsite - viaLink) };
}
// paid_at ist nur dann der Zeitpunkt der Online-Zahlung, wenn danach nichts mehr kassiert wurde (sonst überschrieben)
const onlineAtExact = (b, onsite) => Boolean(b.paid_at) && !(onsite > 0) && !(isDeposit(b) && b.payment_status === 'bezahlt');

// Buchungsübersicht: eine Zeile je Termin (ohne blockierte Zeiten), Zeitraum nach Termindatum
async function bookingsCsv(env, from, to) {
  let sql = "SELECT * FROM bookings WHERE status != 'blockiert'";
  const binds = [];
  if (from) { sql += ' AND date >= ?'; binds.push(from); }
  if (to) { sql += ' AND date <= ?'; binds.push(to); }
  const { results } = await env.DB.prepare(sql + ' ORDER BY date, hour').bind(...binds).all();
  const { results: xs } = await env.DB.prepare("SELECT booking_code, SUM(amount) AS s, SUM(CASE WHEN title = ? THEN amount ELSE 0 END) AS rest FROM extra_payments WHERE status = 'bezahlt' GROUP BY booking_code")
    .bind(REST_TITLE).all();
  const extra = new Map(xs.map((x) => [x.booking_code, x]));
  const header = ['Buchungscode', 'Gruppe', 'Datum', 'Von', 'Bis', 'Status', 'Leistung', 'Ort', 'Preis (€)', 'Gutschein', 'Rabatt (€)', 'Bezahlt (€)', 'Offen (€)',
    'Zahlweise', 'Online bezahlt (€)', 'Online-Anbieter', 'Online-Referenz', 'Vor Ort kassiert (€)', 'SumUp-Referenz vor Ort', 'Zahlungslinks bezahlt (€)',
    'Name', 'E-Mail', 'Telefon', 'Straße', 'PLZ', 'Stadt', 'Bundesland/Region', 'Land', 'VIN', 'Sprache', 'Anmerkung Kunde', 'Interne Notiz', 'Gebucht am', 'Bezahlt am'];
  const rows = results.map((b) => {
    const ex = extra.get(b.code), disc = bookingDiscount(b), price = bookingPrice(b), linked = Number(ex?.rest) || 0;
    const { direct: paid, online, onsite } = splitPaid(paidTotal(b), onlinePaid(b), b.onsite_amount, linked);
    const order = b.status !== 'anfrage' && b.status !== 'reserviert'; // Anfrage/Reservierung: noch kein Auftrag, nichts offen
    return [b.code, b.group_code || '', fmtDE(slotOf(b).date), `${pad(slotOf(b).hour)}:00`, `${pad(slotOf(b).hour + 1)}:00`, CSV_STATUS[b.status] || b.status,
      svcName(b) || b.service || '', b.location === 'vorort' ? 'vor Ort' : b.location === 'remote' ? 'remote' : '',
      csvEur(price), b.coupon || '', disc ? csvEur(disc) : '', csvEur(paid), order ? csvEur(Math.max(0, price - paid - linked)) : '',
      CSV_PAY[b.pay_method] || b.pay_method || '', online ? csvEur(online) : '', online ? providerName(b.checkout_id) : '', online ? b.checkout_id : '',
      onsite ? csvEur(onsite) : '', b.onsite_tx || '', ex?.s ? csvEur(ex.s) : '',
      b.name, b.email, asText(b.phone), b.street, asText(b.zip), b.city, b.state, b.country, b.vin, b.lang,
      oneLine(b.note), oneLine(b.admin_note), deStamp(b.created_at), deStamp(b.paid_at)];
  });
  return { csv: csvFile([header, ...rows]), count: rows.length, sum: 0 };
}

// Zahlungsliste: eine Zeile je eingegangener Zahlung mit Zahlungstag (Berliner Zeit) – Grundlage für CSV „Einnahmen“ UND Statistik.
// Online-Checkout (eine Zeile je Zahlung, auch für mehrere Fahrzeuge), vor Ort kassiert, Zahlungslinks, auch später stornierte Buchungen.
// parts: Anteil je Fahrzeug bzw. Link (gone = Buchung inzwischen storniert, zählt nicht in der Statistik)
async function paymentLedger(env) {
  const all = (q) => env.DB.prepare(q).all().then((r) => r.results || []);
  const [bs, cs, xs] = await Promise.all([
    all("SELECT * FROM bookings WHERE status != 'blockiert'"),
    all("SELECT * FROM cancellations WHERE paid_amount > 0 OR code IN (SELECT booking_code FROM extra_payments WHERE status = 'bezahlt')"),
    all("SELECT * FROM extra_payments WHERE status = 'bezahlt'"),
  ]);
  const snap = (c) => { try { return c.snapshot ? JSON.parse(c.snapshot) : {}; } catch { return {}; } };
  const info = new Map(); // Buchungscode → Kundendaten (für Zahlungslinks)
  for (const c of cs) { const s = snap(c); info.set(c.code, { name: c.name || s.name, service: c.service || s.service, street: s.street, zip: s.zip, city: s.city, state: s.state, country: s.country, date: c.date, gone: c.reason }); }
  for (const b of bs) info.set(b.code, b);
  const lines = [], byCheckout = new Map();
  const line = (o) => { const l = { amount: 0, codes: [], dates: [], services: [], coupons: [], notes: [], parts: [], ...o }; lines.push(l); return l; };
  const attach = (l, b, amount, note) => {
    l.amount = r2(l.amount + amount);
    l.parts.push({ service: b.service || '–', amount, gone: Boolean(note) });
    if (!l.codes.includes(b.code)) { l.codes.push(b.code); l.dates.push(b.date); l.services.push(svcName(b) || b.service || ''); }
    const d = bookingDiscount(b);
    if (d) l.coupons.push(`${b.coupon} (−${csvEur(d)} €)`);
    if (note && !l.notes.includes(note)) l.notes.push(note);
  };
  const restLinks = new Map(); // bezahlte Restbetrag-Links je Buchung (eigene Zeilen unten)
  for (const x of xs) if (x.title === REST_TITLE) restLinks.set(x.booking_code, r2((restLinks.get(x.booking_code) || 0) + (Number(x.amount) || 0)));
  const addBooking = (b, paid, onlineAmount, note) => {
    const { online, onsite, rest } = splitPaid(paid, onlineAmount, b.onsite_amount, restLinks.get(b.code) || 0);
    if (online > 0) {
      // Wurde danach noch kassiert, ist paid_at überschrieben: die Online-Anzahlung lief direkt nach der Buchung bzw. Freigabe
      const exact = onlineAtExact(b, onsite);
      let l = b.checkout_id ? byCheckout.get(b.checkout_id) : null;
      if (!l) {
        l = line({ at: exact ? b.paid_at : b.approved_at || b.created_at, approx: !exact, fallback: b.date, src: 'online', via: providerName(b.checkout_id),
          kind: isDeposit(b) ? 'Anzahlung online' : 'Online-Zahlung', ref: b.checkout_id || '', name: b.name, address: csvAddress(b), country: b.country });
        if (b.checkout_id) byCheckout.set(b.checkout_id, l);
      } else if (l.approx && exact) { l.at = b.paid_at; l.approx = false; }
      attach(l, b, online, note);
    }
    const base = { at: b.paid_at, fallback: b.date, name: b.name, address: csvAddress(b), country: b.country };
    if (onsite > 0) attach(line({ ...base, src: 'onsite', via: b.onsite_tx ? 'SumUp (Tap to Pay)' : 'vor Ort (bar/Karte)', kind: online > 0 ? 'Restzahlung vor Ort' : 'Zahlung vor Ort', ref: b.onsite_tx || '' }), b, onsite, note);
    if (rest > 0) attach(line({ ...base, src: b.manual_via === 'ueberweisung' ? 'transfer' : 'manual', via: MANUAL_VIA[b.manual_via] || 'nicht erfasst',
      kind: MANUAL_VIA[b.manual_via] ? (online > 0 ? 'Restzahlung' : 'Zahlung') + ' (von Hand als bezahlt markiert)' : 'als bezahlt markiert', ref: '' }), b, rest, note);
  };
  for (const b of bs) {
    if (!isSettled(b)) continue;
    const paid = paidTotal(b);
    addBooking(b, paid, onlinePaid(b));
  }
  for (const c of cs) {
    const paid = Number(c.paid_amount) || 0;
    if (!(paid > 0)) continue;
    const s = snap(c), when = berlinAt(c.cancelled_at);
    const b = { ...s, code: c.code, date: c.date, hour: c.hour, name: c.name ?? s.name, service: c.service ?? s.service, checkout_id: c.checkout_id ?? s.checkout_id,
      pay_method: c.pay_method ?? s.pay_method, payment_status: c.payment_status ?? s.payment_status, created_at: c.created_at ?? s.created_at };
    addBooking(b, paid, Number(c.online_amount) || 0, `Buchung ${c.code} ${c.reason}${when ? ' am ' + when.de : ''} – Erstattung ggf. separat erfassen`);
  }
  for (const x of xs) {
    const b = info.get(x.booking_code) || {};
    const l = line({ at: x.paid_at || x.created_at, fallback: x.date || b.date, src: 'extra', via: x.provider || providerName(x.checkout_id),
      kind: x.title ? `Zahlungslink: ${x.title}` : 'Zahlungslink', ref: x.checkout_id || '', name: b.name || '', address: csvAddress(b), country: b.country || '' });
    l.amount = r2(Number(x.amount) || 0); l.parts.push({ service: '__extra', amount: l.amount }); l.codes.push(x.booking_code); l.dates.push(x.date || b.date || '');
    if (b.service) l.services.push(svcName(b) || b.service);
    if (b.gone) l.notes.push(`Buchung ${b.gone}`);
  }
  const out = [];
  for (const l of lines) {
    const a = berlinAt(l.at), ymd = a?.ymd || l.fallback || '';
    if (l.amount > 0 && ymd) out.push({ ymd, time: a?.time || '', l, guess: !a });
  }
  return { bookings: bs, restLinks, payments: out };
}
// Einnahmen für die Buchhaltung: Zahlungsliste im Zeitraum (nach Zahlungsdatum)
async function incomeCsv(env, from, to) {
  const out = (await paymentLedger(env)).payments.filter(({ ymd }) => (!from || ymd >= from) && (!to || ymd <= to));
  out.sort((p, q) => (p.ymd + p.time).localeCompare(q.ymd + q.time));
  const header = ['Zahlungsdatum', 'Uhrzeit', 'Betrag (€)', 'Zahlungsweg', 'Art', 'Referenz', 'Buchung', 'Termin', 'Leistung', 'Kunde', 'Straße', 'PLZ', 'Ort', 'Land', 'Gutschein', 'Hinweis'];
  const rows = out.map(({ ymd, time, l, guess }) => [fmtDE(ymd), time, csvEur(l.amount), l.via, l.codes.length > 1 ? `${l.kind} (${l.codes.length} Fahrzeuge)` : l.kind,
    l.ref, l.codes.join(', '), uniq(l.dates).map(fmtDE).join(', '), uniq(l.services).join(' + '), l.name || '', ...l.address, l.country || '', uniq(l.coupons).join(', '),
    [guess ? 'Datum = Termin (Zahlungszeitpunkt nicht gespeichert)' : l.approx ? 'Zeitpunkt ≈ Buchung/Freigabe (Anzahlung, genauer Zeitpunkt nicht gespeichert)' : '', ...l.notes].filter(Boolean).join(' · ')]);
  return { csv: csvFile([header, ...rows]), count: rows.length, sum: r2(out.reduce((s, x) => s + x.l.amount, 0)) };
}
const canReschedule = (b) => { const s = slotOf(b); return berlinEpoch(s.date, s.hour) - Date.now() > CONFIG.rescheduleCutoffHours * 3_600_000; };
// rows: alle Zeilen der Gruppe (mehrere Fahrzeuge) – dann mit Übersicht, Gesamtpreis und gemeinsamem Zahlbetrag
const publicBooking = (b, env, origin, rows = null) => {
  const multi = Array.isArray(rows) && rows.length > 1;
  const due = multi ? sumDue(payBundle(rows, b)) : amountDue(b);
  return {
    code: b.code, date: slotOf(b).date, hour: slotOf(b).hour, parked: Boolean(b.parked_at), parkedFree: Boolean(b.parked_slot), name: b.name, service: b.service, serviceLabel: svcName(b, b.lang),
    price: bookingPrice(b), paid: b.payment_status === 'bezahlt', vin: b.vin || null,
    deposit: isDeposit(b) ? { amount: amountDue(b), rest: restDue(b), paid: isSettled(b) } : null,
    location: b.location || null, payMethod: b.pay_method || null,
    pending: b.status === 'reserviert', // wartet noch auf die Zahlung – Termin ist noch nicht bestätigt
    request: b.status === 'anfrage', // Remote-Start-Anfrage: wir prüfen die VIN, bezahlen erst nach der Freigabe
    holdUntil: b.status === 'reserviert' ? new Date(holdUntilMs(b)).toISOString() : null,
    canReschedule: !unconfirmed(b) && canReschedule(b),
    payUrl: payEnabled(env) && !isSettled(b) && b.status !== 'anfrage' ? `${origin}/api/bookings/${b.code}/pay` : null,
    payProvider: payEnabled(env) && !isSettled(b) && b.status !== 'anfrage' ? payProvider(env, b, due) : null,
    ...(multi ? {
      group: rows.map((r) => ({ code: r.code, date: slotOf(r).date, hour: slotOf(r).hour, parked: Boolean(r.parked_at), service: r.service, serviceLabel: svcName(r, r.lang),
        price: bookingPrice(r), vin: r.vin || null, paid: r.payment_status === 'bezahlt', pending: r.status === 'reserviert', request: r.status === 'anfrage' })),
      total: Math.round(rows.reduce((s, r) => s + bookingPrice(r), 0) * 100) / 100,
      due,
      depositTotal: rows.some(isDeposit) ? { amount: sumDue(rows.filter(isDeposit)), rest: Math.round(rows.reduce((s, r) => s + restDue(r), 0) * 100) / 100, paid: rows.every(isSettled) } : null,
    } : {}),
  };
};
const byCode = (env, code) => env.DB.prepare('SELECT * FROM bookings WHERE code = ?').bind(code).first();
const insertStmt = (env, b) => env.DB.prepare(
  'INSERT INTO bookings (code, date, hour, name, email, phone, note, created_at, status, service, vin, lang, location, pay_method, street, zip, city, state, country, tz, terms_version, coupon, coupon_discount, coupon_service, group_code, list_price, price_service) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
).bind(b.code, b.date, b.hour, b.name, b.email, b.phone || null, b.note || null, b.created_at || new Date().toISOString(), b.status,
  b.service || null, b.vin || null, b.lang || null, b.location || null, b.pay_method || null,
  b.street || null, b.zip || null, b.city || null, b.state || null, b.country || null, b.tz || null, b.terms_version || null, b.coupon || null, b.coupon_discount || null, b.coupon_service || null, b.group_code || null,
  b.service ? servicePrice(b.service) : null, b.service || null);
const insertBooking = (env, b) => insertStmt(env, b).run();
// Dieselbe Buchung noch einmal abgeschickt? Nur wenn alle Angaben gleich sind und sie höchstens so alt ist wie die Reservierungszeit
async function sameBooking(env, items, who) {
  const rows = [];
  for (const it of items) {
    const r = await env.DB.prepare('SELECT * FROM bookings WHERE date = ? AND hour = ?').bind(it.date, it.hour).first();
    const vin = CONFIG.services[it.service].needsVin ? it.vin : '';
    if (!r || !['reserviert', 'anfrage', 'offen'].includes(r.status) || holdExpired(r) || Date.now() - Date.parse(r.created_at) > CONFIG.paymentHoldMinutes * 60_000) return null;
    if (r.service !== it.service || (r.vin || '') !== vin || r.name !== who.name || r.email !== who.email || (r.phone || '') !== who.phone
      || (r.street || '') !== who.street || r.location !== who.location || r.pay_method !== who.payMethod) return null;
    rows.push(r);
  }
  const g = rows[0].group_code || null;
  if (rows.some((r) => (r.group_code || null) !== g) || Boolean(g) !== rows.length > 1) return null;
  return g && (await groupRows(env, rows[0])).length !== rows.length ? null : rows;
}

// ── Mehrere Fahrzeuge in einer Buchung ──
// Je Fahrzeug eine Zeile (eigener Termin, Code, Leistung, VIN), verbunden über group_code = Code der ersten Zeile.
// Bezahlt wird gemeinsam (eine checkout_id auf allen Zeilen, eine Gebühr); Verschieben, Erinnerung, Bewertung,
// Statistik und Admin-Aktionen bleiben je Fahrzeug.
const MAX_VEHICLES = 5;
const groupKey = (b) => b.group_code || b.code;
// Alle Zeilen zu einer Zahlungsreferenz (Gruppencode oder Code einer Einzelbuchung), frisch aus der DB
const byRef = async (env, code) => (await env.DB.prepare('SELECT * FROM bookings WHERE code = ? OR group_code = ? ORDER BY date, hour').bind(code, code).all()).results;
const groupRows = (env, b) => (b ? byRef(env, groupKey(b)) : []);
// Was ein Bezahl-Klick auf Buchung b mitbezahlt: alle offenen, online zu zahlenden Fahrzeuge der Gruppe.
// Zahlt b vor Ort (z. B. nach „Ort umstellen“), nur b selbst.
const payBundle = (rows, b) => (isSettled(b) ? [] : b.pay_method === 'vorort' ? [b]
  : (rows.some((r) => r.code === b.code) ? rows : [b]).filter((r) => !isSettled(r) && r.pay_method !== 'vorort' && r.status !== 'blockiert' && r.status !== 'anfrage'));
const sumDue = (rows) => Math.round(rows.reduce((s, r) => s + amountDue(r), 0) * 100) / 100;
const setCheckout = (env, rows, id) => env.DB.batch(rows.map((r) => env.DB.prepare('UPDATE bookings SET checkout_id = ? WHERE code = ?').bind(id, r.code)));
// Teilen sich die online zu zahlenden Zeilen einer Gruppe EINE checkout_id und wird b's offene Session entwertet
// (Betrag/Status geändert), muss sie auch bei den anderen noch unbezahlten Zeilen DERSELBEN Session weg – sonst könnte
// der Kunde die alte, geteilte Session noch abschließen und nur ein Teil der Gruppe würde gebucht (SumUp lässt sich
// nicht expiren). Streng auf b.checkout_id eingegrenzt: Geschwister mit anderer/keiner Session (z. B. vor-Ort-Zeilen
// oder eine fremde Bundle-Session) bleiben unberührt; ohne eigene Session ist der Aufruf ein No-op.
const clearGroupCheckout = (env, b) => (b.group_code && b.checkout_id
  ? env.DB.prepare("UPDATE bookings SET checkout_id = NULL WHERE group_code = ? AND code != ? AND checkout_id = ? AND (payment_status IS NULL OR payment_status NOT IN ('bezahlt', 'angezahlt'))").bind(b.group_code, b.code, b.checkout_id).run()
  : Promise.resolve());
// ───────────────────────── Statistik ─────────────────────────
const ymdUTC = (s) => { const [y, mo, d] = s.split('-').map(Number); return new Date(Date.UTC(y, mo - 1, d)); };
const fmtYMD = (d) => d.toISOString().slice(0, 10);
function bucketOf(ymd, group) {
  if (group === 'month') return ymd.slice(0, 7);
  if (group === 'week') { const d = ymdUTC(ymd); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return fmtYMD(d); } // Montag der Woche
  return ymd;
}
// Kauftag: Tag der Online-Zahlung; ist der nicht (mehr) genau gespeichert oder wird vor Ort bezahlt, der Tag der Freigabe bzw. Buchung
const boughtDay = (b) => berlinAt(onlinePaid(b) > 0 && onlineAtExact(b, Number(b.onsite_amount) || 0) ? b.paid_at : b.approved_at || b.created_at)?.ymd || b.date;
const cancelBoughtDay = (c) => berlinAt(c.created_at)?.ymd || c.date;
// Nichts hängt am Termin: Aufträge (auch stornierte) zählen am Kauftag, Umsatz = tatsächlich eingegangen, am Tag der Zahlung
// (gleiche Zahlungsliste wie der CSV-Export, ohne inzwischen stornierte Buchungen). Bezahlte Aufträge ohne
// Zahlungsquelle (manuell angelegt, vor Ort vor dem 16.12.2026 abgehakt) zählen als „ohne Zuordnung“.
function buildStats({ bookings, restLinks, payments }, cancels, from, to, group, today) {
  const isOrder = (b) => b.status !== 'reserviert' && b.status !== 'anfrage'; // unbezahlte Reservierung/Anfrage: noch kein Auftrag
  if (from === 'auto') { // „Gesamt“: ganze Monate vom ersten Kauf bis heute
    const days = [today, ...bookings.filter(isOrder).map(boughtDay), ...payments.map((x) => x.ymd), ...cancels.map(cancelBoughtDay)].sort();
    const z = days[days.length - 1];
    from = days[0].slice(0, 8) + '01'; to = fmtYMD(new Date(Date.UTC(+z.slice(0, 4), +z.slice(5, 7), 0)));
  }
  const within = (ymd) => ymd >= from && ymd <= to;
  const keys = [];
  for (let d = ymdUTC(from), end = ymdUTC(to); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    const k = bucketOf(fmtYMD(d), group);
    if (keys[keys.length - 1] !== k) keys.push(k);
  }
  const blank = () => ({ erledigt: 0, offen: 0, nicht_erschienen: 0, reserviert: 0, storniert: 0, abgelaufen: 0, revenue: 0 });
  const series = Object.fromEntries(keys.map((k) => [k, blank()]));
  const t = { ...blank(), total: 0, order_value: 0, open_amount: 0, missed_amount: 0, online_stripe: 0, online_sumup: 0, onsite: 0, transfer: 0, unassigned: 0,
    cancelled_paid: 0, vorort: 0, remote: 0 };
  const bySvc = {};
  const svcOf = (id) => (bySvc[id] ||= { label: id === '__extra' ? 'Zahlungslinks (eigener Betrag)' : id === CUSTOM ? 'Sonstige Leistungen' : serviceLabel(id) || 'ohne Leistung', count: 0, done: 0, revenue: 0 });
  for (const b of bookings) { // Aufträge am Kauftag
    const day = boughtDay(b);
    if (!within(day)) continue;
    const st = STATUSES.includes(b.status) ? b.status : 'offen', s = series[bucketOf(day, group)];
    if (!isOrder(b)) { t.reserviert++; s.reserviert++; continue; }
    const price = bookingPrice(b), linked = restLinks.get(b.code) || 0;
    const open = Math.max(0, price - linked - splitPaid(paidTotal(b), onlinePaid(b), b.onsite_amount, linked).direct);
    t[st]++; t.total++; t.order_value += price; s[st]++;
    if (st === 'nicht_erschienen') t.missed_amount += open; else t.open_amount += open;
    const sv = svcOf(b.service || '–');
    sv.count++; if (st === 'erledigt') sv.done++;
    if (b.location === 'vorort' || b.location === 'remote') t[b.location]++;
  }
  for (const { ymd, l } of payments) { // Umsatz am Tag der Zahlung
    if (!within(ymd)) continue;
    for (const p of l.parts) {
      if (p.gone) continue;
      t.revenue += p.amount; series[bucketOf(ymd, group)].revenue += p.amount;
      t[l.src === 'onsite' ? 'onsite' : l.src === 'transfer' ? 'transfer' : l.src === 'manual' ? 'unassigned' : l.via === 'Stripe' ? 'online_stripe' : 'online_sumup'] += p.amount;
      const sv = svcOf(p.service);
      sv.revenue += p.amount; if (p.service === '__extra') { sv.count++; sv.done++; }
    }
  }
  for (const c of cancels) {
    const day = cancelBoughtDay(c);
    if (!within(day)) continue;
    const k = c.reason === 'abgelaufen' || c.reason === 'abgelehnt' ? 'abgelaufen' : 'storniert'; // abgelehnte Anfrage: nie ein Auftrag
    t[k]++; series[bucketOf(day, group)][k]++;
    if (k === 'storniert') t.cancelled_paid += Number(c.paid_amount) || 0;
  }
  const r2 = (n) => Math.round(n * 100) / 100;
  for (const k of ['revenue', 'order_value', 'open_amount', 'missed_amount', 'online_stripe', 'online_sumup', 'onsite', 'transfer', 'unassigned', 'cancelled_paid']) t[k] = r2(t[k]);
  return { from, to, group, today, totals: t,
    byService: Object.values(bySvc).sort((a, c) => c.revenue - a.revenue).map((x) => ({ ...x, revenue: r2(x.revenue) })),
    series: keys.map((k) => ({ key: k, ...series[k], revenue: r2(series[k].revenue) })) };
}

// ───────────────────────── Bewertungen ─────────────────────────
// Verifiziert = die Bewertung stammt nachweislich vom Inhaber der Buchungs-E-Mail: entweder über den persönlichen
// Bewertungslink aus der Abschluss-Mail oder über einen Bestätigungslink, der an die Buchungs-E-Mail geht.
// Der Admin kann den Status jederzeit umschalten (verified_source = 'admin', wird von späteren Links nicht überschrieben).
const REVIEW_MAX_IMAGES = 3, REVIEW_IMG_MAX = 900 * 1024;
const siteUrl = (env) => env.SITE_URL || (env.PUBLIC_URL ? new URL('../', env.PUBLIC_URL).href : '');
const reviewLinkToken = async (env, code) => (await hmacHex(env.ADMIN_PASSWORD, `review-link:${code}`)).slice(0, 32);
const reviewConfirmToken = async (env, id) => (await hmacHex(env.ADMIN_PASSWORD, `review-confirm:${id}`)).slice(0, 32);
const reviewUrl = async (env, b) => (siteUrl(env) && env.ADMIN_PASSWORD ? `${siteUrl(env)}?bewerten=${b.code}.${await reviewLinkToken(env, b.code)}${langParam(b)}#bewertungen` : '');
async function bookingFromReviewLink(env, k) {
  const mm = String(k || '').match(/^([A-F0-9]{8})\.([a-f0-9]{32})$/);
  if (!mm || !env.ADMIN_PASSWORD || !(await safeEqual(mm[2], await reviewLinkToken(env, mm[1])))) return null;
  const b = await byCode(env, mm[1]);
  return b && !['blockiert', 'reserviert', 'anfrage'].includes(b.status) ? b : null;
}
// Öffentlich angezeigter Name: Vorname + Initial des Nachnamens („Max M.“).
// Koreanische Namen stehen zusammen und eine Silbe wäre schon der ganze Nachname, deshalb wie in Korea üblich verdeckt („김*준“).
const maskHangul = (p) => {
  const f = p.length < 2 ? p[0] : p.length === 2 && p[0].length === 1 ? p.join('') : p[p.length - 1] + p.slice(0, -1).join('');
  return f.length < 2 ? f : f.length === 2 ? `${f[0]}*` : f[0] + '*'.repeat(f.length - 2) + f[f.length - 1];
};
const displayName = (n) => { const p = String(n || '').trim().split(/\s+/).filter(Boolean); if (p.length && HANGUL_NAME.test(p.join(''))) return maskHangul(p); return p.length > 1 ? `${p[0]} ${p[p.length - 1][0].toUpperCase()}.` : (p[0] || ''); };
// Bild prüfen: nur JPEG/PNG/WebP (Magic Bytes), Größe begrenzen
function reviewImage(dataUrl) {
  const mm = String(dataUrl || '').match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!mm) return null;
  let bin;
  try { bin = atob(mm[2]); } catch { return null; }
  if (!bin.length || bin.length > REVIEW_IMG_MAX) return null;
  const head = [...bin.slice(0, 12)].map((c) => c.charCodeAt(0));
  const ok = mm[1] === 'image/jpeg' ? head[0] === 0xFF && head[1] === 0xD8 && head[2] === 0xFF
    : mm[1] === 'image/png' ? head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4E && head[3] === 0x47
      : String.fromCharCode(...head.slice(0, 4)) === 'RIFF' && String.fromCharCode(...head.slice(8, 12)) === 'WEBP';
  return ok ? { mime: mm[1], data: mm[2], size: bin.length } : null;
}
const imgResponse = (row, cache) => new Response(Uint8Array.from(atob(row.data), (c) => c.charCodeAt(0)), {
  headers: { 'Content-Type': row.mime, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': cache, 'Content-Security-Policy': "default-src 'none'", 'Content-Disposition': 'inline' } });
function notifyReviewConfirm(env, b, url) {
  return sendOne(env, customerMail(env, b, bilingual(b, (L) => m(L, 'subjReviewConfirm'),
    (L) => `${greet(b, L)}\n\n${m(L, 'introReviewConfirm')}\n\n${m(L, 'lblReviewConfirm')}: ${url}\n\n${m(L, 'outroReviewConfirm')}\n\n${bye(L)}`)));
}
async function reviewImagesOf(env, ids) {
  if (!ids.length) return {};
  const { results } = await env.DB.prepare(`SELECT id, review_id FROM review_images WHERE review_id IN (${ids.map(() => '?').join(',')}) ORDER BY id`).bind(...ids).all();
  const out = {};
  for (const r of results) (out[r.review_id] ||= []).push(r.id);
  return out;
}

let apiOrigin = ''; // Origin des Workers (für Links in Mails, die aus Webhooks heraus verschickt werden)

// ───────────────────────── Routen ─────────────────────────
async function handle(req, env, ctx) {
  const url = new URL(req.url);
  const p = url.pathname;
  const rawIp = req.headers.get('CF-Connecting-IP') || 'unknown';
  // IPv6: nach /64-Netz zählen, weil sich die Adresse eines Anschlusses laufend ändern kann (Privacy Extensions)
  const ip = rawIp.includes(':') ? rawIp.split(':').slice(0, 4).join(':') + '::/64' : rawIp;
  apiOrigin = url.origin;
  const json = (status, body) => new Response(JSON.stringify(body), {
    status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...BASE_HEADERS },
  });
  const file = (body, type, filename) => new Response(body, {
    headers: { 'Content-Type': type, ...BASE_HEADERS, ...(filename ? { 'Content-Disposition': `attachment; filename="${filename}"` } : {}) },
  });
  const TOO_MANY = { error: 'Zu viele Anfragen – bitte später erneut versuchen.' };

  if (p === '/health') return new Response('ok');

  // ── öffentlich ──
  if (p === '/api/coupon' && req.method === 'GET') {
    const L = normLang(url.searchParams.get('lang'));
    if (await limited(env, `coupon:${ip}`, 20, 600_000)) return json(429, TOO_MANY);
    const code = normCoupon(url.searchParams.get('code'));
    const c = await loadCoupon(env, code);
    if (!c) return json(404, { error: tr(L, 'Dieser Gutscheincode ist ungültig oder abgelaufen.', 'This voucher code is not valid or has expired.') });
    return json(200, { code: c.code, amount: c.amount, services: c.services, minVehicles: c.minVehicles });
  }
  if (p === '/api/config' && req.method === 'GET') {
    return json(200, { businessName: CONFIG.businessName, openingHours: CONFIG.openingHours,
      bookingHorizonDays: CONFIG.bookingHorizonDays, today: todayYMD(),
      services: Object.entries(CONFIG.services).map(([id, s]) => ({ id, label: s.label, labelEn: SERVICE_EN[id] || s.label, price: s.price, needsVin: Boolean(s.needsVin), note: s.note || '', noteEn: s.noteEn || '',
        request: Boolean(s.request), base: s.base || null, // Kombi (base): auf der Seite als Häkchen „Remote Start dazu“ unter der Store-Leistung
        labels: Object.fromEntries(LANGS.map((l) => [l, serviceLabel(id, l)])), notes: s.noteKey ? Object.fromEntries(LANGS.map((l) => [l, mailText(l, s.noteKey)])) : {} })),
      rescheduleCutoffHours: CONFIG.rescheduleCutoffHours, payEnabled: payEnabled(env), paymentHoldMinutes: CONFIG.paymentHoldMinutes, depositEur: DEPOSIT_EUR, maxVehicles: MAX_VEHICLES,
      countries: COUNTRIES, noZip: NO_ZIP, stateRequired: STATE_REQUIRED, maintenance: maintenanceOn(env),
      payRouting: { stripe: stripeEnabled(env), sumup: sumupNew(env), nonEu: NON_EU, stripeMin: STRIPE_MIN_EUR } });
  }

  // Widerrufsfunktion (widerruf.html): Erklärung annehmen, speichern, Eingang sofort bestätigen
  if (p === '/api/widerruf' && req.method === 'POST') {
    let body = {};
    try { body = await readJson(req); } catch { return json(400, { error: 'Ungültige Anfrage.' }); }
    const L = body.lang === 'en' ? 'en' : 'de';
    const name = str(body.name, 80).trim(), contract = str(body.contract, 300).trim(), email = str(body.email, 120).trim().toLowerCase();
    if (!name || !contract || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json(400, { error: tr(L, 'Bitte fülle alle drei Felder aus.', 'Please fill in all three fields.') });
    if (await limited(env, `widerruf:${ip}`, 15, 3_600_000)) return json(429, { error: tr(L, 'Gerade kommen zu viele Anfragen von deinem Anschluss. Schick deinen Widerruf bitte per E-Mail an management@vectratech.de, das gilt genauso.', 'Too many requests from your connection right now. Please email your withdrawal to management@vectratech.de, which is equally valid.') });
    const code = (contract.toUpperCase().match(/\b[A-F0-9]{8}\b/) || [])[0] || '';
    const b = code ? await byCode(env, code) : null;
    const w = { name, email, contract, lang: L, booking_code: b?.code || null, created_at: new Date().toISOString() };
    const ins = await env.DB.prepare('INSERT INTO withdrawals (created_at, name, email, contract, lang, booking_code) VALUES (?, ?, ?, ?, ?, ?)').bind(w.created_at, name, email, contract, L, w.booking_code).run();
    w.id = ins.meta?.last_row_id;
    // Schutz vor Missbrauch als Mailschleuder: je Adresse höchstens 5 Bestätigungen am Tag (gespeichert wird jede Erklärung)
    const capped = await limited(env, `widerruf-mail:${email}`, 5, 86_400_000);
    if (capped) await env.DB.prepare("UPDATE withdrawals SET confirmed_at = 'Limit' WHERE id = ?").bind(w.id).run(); // sonst würde der Cron sie nachholen
    const mailed = capped ? false : await confirmWithdrawal(env, w).catch(() => false);
    ctx.waitUntil(Promise.all([
      b ? addAdminLog(env, b, `⚠ Widerruf eingegangen (${name}, ${email})`).catch(() => {}) : null,
      sendMails(env, [{ to: ownerEmail(env), replyTo: email, subject: `⚠ Widerruf eingegangen: ${name}`, text: `Ein Kunde hat über die Website einen Vertrag widerrufen.\n\nEingang: ${wdTime(w.created_at, 'de')}\nName: ${name}\nE-Mail: ${email}\nVertrag: ${contract}\n\n${b ? `Gefundene Buchung:\n${ownerDetails(b)}` : 'Keine Buchung zum Code gefunden – bitte anhand von Name und E-Mail suchen.'}\n\nEs wurde nichts automatisch storniert oder erstattet. Steht dem Kunden das Widerrufsrecht zu, muss das Geld spätestens 14 Tage nach diesem Eingang zurück. Eingangsbestätigung an den Kunden: ${mailed ? 'verschickt' : 'noch nicht verschickt (wird automatisch nachgeholt)'}.` }]),
      pushOwner(env, { title: '⚠ Widerruf: ' + name, body: b ? pushWhen(b) : contract.slice(0, 120), tag: 'w-' + w.id }).catch(() => {}),
    ]));
    return json(200, { ok: true, mailed, name, contract, email, receivedText: wdTime(w.created_at, L) });
  }

  // Monatsübersicht für die Kalenderfarben: pro Tag freie und belegte Slots
  if (p === '/api/availability' && req.method === 'GET') {
    const from = str(url.searchParams.get('from'), 10);
    const n = Math.min(62, Math.max(1, Number(url.searchParams.get('days')) || 31));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) return json(400, { error: 'Ungültiges Datum.' });
    const to = addDays(from, n - 1);
    await purgeExpiredHolds(env, ctx);
    const { results } = await env.DB.prepare('SELECT date, hour FROM bookings WHERE date BETWEEN ? AND ?').bind(from, to).all();
    const taken = new Map();
    for (const r of results) { if (!taken.has(r.date)) taken.set(r.date, new Set()); taken.get(r.date).add(r.hour); }
    const cutoff = Date.now() + (await leadMinutes(env)) * 60_000;
    const days = {};
    for (let d = from, i = 0; i < n; d = addDays(d, 1), i++) {
      const info = dayInfo(d);
      if (info.error || !info.hours) continue;
      let free = 0, booked = 0;
      for (let h = info.hours[0]; h < info.hours[1]; h++) {
        if (taken.get(d)?.has(h)) booked++;
        else if (berlinEpoch(d, h) >= cutoff) free++;
      }
      days[d] = { free, booked };
    }
    return json(200, { days });
  }

  if (p === '/api/slots' && req.method === 'GET') {
    const r = await slotsFor(env, url.searchParams.get('date'), { ctx });
    return json(r.error ? 400 : 200, r);
  }

  if (p === '/api/bookings' && req.method === 'POST') {
    if (maintenanceOn(env)) return json(503, { maintenance: true, error: 'Die Terminbuchung ist gerade wegen Wartung pausiert – bitte später erneut versuchen. / Booking is paused for maintenance – please try again later.' });
    if (await limited(env, `book:${ip}`, 10, 600_000)) return json(429, TOO_MANY);
    let body;
    try { body = await readJson(req); } catch { return json(400, { error: 'Ungültige Anfrage.' }); }
    const L = normLang(body.lang);
    // Ein Fahrzeug (bisheriges Format: date/hour/service/vin) oder mehrere: items = [{ date, hour, service, vin }, …]
    const raw = Array.isArray(body.items) && body.items.length ? body.items : [{ date: body.date, hour: body.hour, service: body.service, vin: body.vin }];
    if (raw.length > MAX_VEHICLES) return json(400, { error: tr(L, `Pro Buchung sind höchstens ${MAX_VEHICLES} Fahrzeuge möglich.`, `You can book at most ${MAX_VEHICLES} vehicles at once.`) });
    const items = raw.map((it) => ({ date: str(it?.date, 10), hour: Number(it?.hour), service: str(it?.service, 40),
      vin: str(it?.vin, 30).toUpperCase().replace(/[\s-]/g, '') }))
      .sort((a, c) => a.date.localeCompare(c.date) || a.hour - c.hour); // Fahrzeug 1 = frühester Termin
    const firstName = str(body.firstName, 40), lastName = str(body.lastName, 40);
    const name = firstName || lastName ? `${firstName} ${lastName}`.trim().slice(0, 80) : str(body.name, 80);
    const email = str(body.email, 120), phone = str(body.phone, 40), note = str(body.note, 500);
    const street = str(body.street, 120), zip = str(body.zip, 12), city = str(body.city, 80), state = str(body.state, 60);
    const countryCode = str(body.country, 2).toUpperCase();
    const tz = str(body.tz, 64);
    const location = body.location === 'vorort' ? 'vorort' : body.location === 'remote' ? 'remote' : '';
    // Remote immer online im Voraus; vor Ort wahlweise online oder beim Termin mit Karte
    const payMethod = location === 'vorort' && (body.payMethod === 'anzahlung' || body.payMethod === 'vorort') ? (payEnabled(env) ? 'anzahlung' : 'vorort') : 'online';
    if (items.some((it) => !svcName(it))) return json(400, { error: tr(L, 'Bitte wähle eine Leistung aus.', 'Please choose a service.') });
    const couponCode = normCoupon(body.coupon);
    const coupon = couponCode ? await loadCoupon(env, couponCode) : null;
    if (couponCode && !coupon) return json(400, { error: tr(L, 'Dieser Gutscheincode ist ungültig oder abgelaufen.', 'This voucher code is not valid or has expired.'), field: 'coupon' });
    // Gutschein gilt einmal pro Buchung – für das erste Fahrzeug mit passender Leistung
    const couponAt = coupon ? items.findIndex((it) => couponFits(coupon, it.service)) : -1;
    if (coupon && couponAt < 0) return json(400, { error: tr(L, 'Dieser Gutscheincode gilt nicht für die gewählte Leistung.', 'This voucher code does not apply to the selected service.'), field: 'coupon' });
    if (coupon?.minVehicles && items.length < coupon.minVehicles) return json(400, { error: couponMinText(L, coupon.minVehicles), field: 'coupon' });
    if (!location) return json(400, { error: tr(L, 'Bitte wähle, ob der Termin remote oder vor Ort stattfindet.', 'Please choose whether the appointment is remote or on site.') });
    if (items.some((it) => CONFIG.services[it.service].needsVin && !VIN_RE.test(it.vin)))
      return json(400, { error: tr(L, 'Für diese Leistung brauchen wir deine Fahrgestellnummer (VIN, 17 Zeichen).', 'For this service we need your vehicle identification number (VIN, 17 characters).') });
    const vins = items.filter((it) => CONFIG.services[it.service].needsVin).map((it) => it.vin);
    if (new Set(vins).size !== vins.length)
      return json(400, { error: tr(L, 'Jedes Fahrzeug braucht seine eigene Fahrgestellnummer (VIN).', 'Each vehicle needs its own vehicle identification number (VIN).') });

    // Vor- und Nachname sind Pflicht (beide mindestens ein Buchstabe)
    const hasLetter = (v) => /\p{L}/u.test(v);
    const nameOk = firstName || lastName ? hasLetter(firstName) && hasLetter(lastName) : name.split(/\s+/).filter(hasLetter).length >= 2;
    if (!nameOk) return json(400, { error: tr(L, 'Bitte gib deinen Vor- und Nachnamen an.', 'Please enter your first and last name.'), field: 'name' });
    // Telefon ist Pflicht, international mit Ländervorwahl (+49 …, 8–15 Ziffern)
    if (!/^\+[1-9][\d ]{6,20}$/.test(phone) || phone.replace(/\D/g, '').length < 8 || phone.replace(/\D/g, '').length > 15)
      return json(400, { error: tr(L, 'Bitte gib deine Telefonnummer mit Ländervorwahl an.', 'Please enter your phone number with country code.'), field: 'phone' });
    const zipOk = (!zip && NO_ZIP.includes(countryCode)) || (ZIP_RE[countryCode] ? ZIP_RE[countryCode].test(zip) : /^[A-Za-z0-9][A-Za-z0-9 -]{1,10}$/.test(zip));
    if (street.length >= 3 && city.length >= 2 && COUNTRIES.includes(countryCode) && !zipOk)
      return json(400, { error: tr(L, 'Die Postleitzahl passt nicht zum gewählten Land.', 'The postcode does not match the selected country.') });
    if (street.length < 3 || !zipOk || city.length < 2 || !COUNTRIES.includes(countryCode) || (STATE_REQUIRED.includes(countryCode) && state.length < 2))
      return json(400, { error: tr(L, 'Bitte gib deine vollständige Adresse an (Straße und Hausnummer, PLZ, Ort, ggf. Bundesstaat, Land).', 'Please enter your full address (street and number, postcode, city, state if applicable, country).') });
    const country = countryName(countryCode);
    if (!EMAIL_RE.test(email)) return json(400, { error: tr(L, 'Bitte gib eine gültige E-Mail-Adresse an.', 'Please enter a valid email address.') });
    if (body.consent !== true) return json(400, { error: tr(L, 'Bitte bestätige die Datenschutzhinweise.', 'Please confirm the privacy notice.') });
    if (body.softwareNote !== true) return json(400, { error: tr(L, 'Bitte bestätige den Hinweis zur Software.', 'Please confirm the software notice.') });
    if (body.terms !== true) return json(400, { error: tr(L, 'Bitte akzeptiere die AGB und den Hinweis zur Garantie.', 'Please accept the terms and the warranty notice.') });
    if (location === 'remote' && body.requirements !== true)
      return json(400, { error: tr(L, 'Bitte bestätige, dass ENET-Kabel, Windows-Laptop und Internet bereitstehen.', 'Please confirm that you have an ENET cable, a Windows laptop and internet ready.') });
    if (items.some((it) => !Number.isInteger(it.hour))) return json(400, { error: tr(L, 'Ungültige Uhrzeit.', 'Invalid time.') });
    if (new Set(items.map((it) => `${it.date} ${it.hour}`)).size !== items.length)
      return json(400, { error: tr(L, 'Du hast dieselbe Uhrzeit mehrfach gewählt – bitte wähle für jedes Fahrzeug einen eigenen Termin.', 'You picked the same time more than once – please choose a separate slot for each vehicle.') });

    const TAKEN = { error: tr(L, 'Dieser Termin wurde gerade vergeben.', 'This slot has just been taken.') };
    const days = {}, labels = [];
    for (const it of items) {
      const day = days[it.date] || (days[it.date] = await slotsFor(env, it.date, { ctx }));
      if (day.error) return json(400, day);
      const slot = day.slots.find((s) => s.hour === it.hour);
      if (!slot) return json(400, { error: tr(L, 'Zu dieser Zeit ist geschlossen.', 'We are closed at this time.') });
      if (slot.status === 'past') return json(400, { error: tr(L, 'Dieser Zeitpunkt ist nicht mehr buchbar.', 'This time can no longer be booked.') });
      if (slot.status === 'booked') {
        // Antwort ging unterwegs verloren und der Kunde sendet noch einmal: seine eigene Buchung zurückgeben statt „vergeben“
        const own = await sameBooking(env, items, { name, email, phone, street, location, payMethod });
        return own ? json(200, { ...publicBooking(own[0], env, url.origin, own.length > 1 ? own : null), label: slot.label, mailEnabled: mailEnabled(env) }) : json(409, TAKEN);
      }
      labels.push(slot.label);
    }

    // Remote Start (auch in Kombi): die ganze Buchung ist erst eine Anfrage – Slots blockiert, nichts zu zahlen, bis wir die VIN
    // geprüft und im Admin freigegeben haben (dann Zahlungslink; fest gebucht wird mit der Zahlung, wie sonst auch)
    const request = items.some((it) => CONFIG.services[it.service].request);
    // Bezahlung im Voraus: Slots nur reservieren, bestätigt (und gemailt) wird erst nach der Zahlung
    const wantsPrepay = !request && payEnabled(env) && (payMethod === 'online' || payMethod === 'anzahlung');
    const codes = [];
    while (codes.length < items.length) { const c = randomCode(); if (!codes.includes(c)) codes.push(c); }
    const group = items.length > 1 ? codes[0] : null, createdAt = new Date().toISOString();
    // Gutschein deckt den ganzen Preis: nichts zu bezahlen → gleich fest gebucht (ein Checkout über 0 € geht nicht)
    const total = items.reduce((s, it, i) => s + servicePrice(it.service) - (i === couponAt ? Math.min(coupon.amount, servicePrice(it.service)) : 0), 0);
    const free = wantsPrepay && total <= 0, prepay = wantsPrepay && !free;
    const bookings = items.map((it, i) => ({ code: codes[i], date: it.date, hour: it.hour, name, email, phone, note, service: it.service,
      vin: CONFIG.services[it.service].needsVin ? it.vin : null, lang: L, location, pay_method: payMethod, street, zip: zip.toUpperCase(), city,
      state: STATE_REQUIRED.includes(countryCode) ? state : null, country, tz: tz && validTz(tz) ? tz : null, terms_version: TERMS_VERSION,
      coupon: i === couponAt ? coupon.code : null, coupon_discount: i === couponAt ? Math.min(coupon.amount, servicePrice(it.service)) : null,
      coupon_service: i === couponAt ? it.service : null, group_code: group, status: request ? 'anfrage' : prepay ? 'reserviert' : 'offen', created_at: createdAt }));
    try {
      if (bookings.length === 1) await insertBooking(env, bookings[0]);
      else await env.DB.batch(bookings.map((bk) => insertStmt(env, bk))); // eine Transaktion: alle Termine oder keiner
    } catch (e) {
      if (String(e.message).includes('UNIQUE')) return json(409, TAKEN);
      throw e;
    }
    if (free) {
      for (const bk of bookings) Object.assign(bk, { payment_status: 'bezahlt', paid_at: createdAt });
      await env.DB.batch(bookings.map((bk) => env.DB.prepare('UPDATE bookings SET payment_status = ?, paid_at = ? WHERE code = ?').bind('bezahlt', createdAt, bk.code)));
      for (const bk of bookings) if (lcEligible(bk)) ctx.waitUntil(lcApprove(env, bk, 'Gutschein deckt den Preis').catch(() => {}));
    }
    const visitor = await visitorTag(env, req, ip).catch(() => '');
    if (visitor) ctx.waitUntil(addAdminLog(env, bookings[0], `👤 Gebucht von Besucher „${visitor}“`).catch(() => {}));
    if (request) ctx.waitUntil(notifyRequest(env, bookings.map((bk, i) => (i ? bk : { ...bk, visitor })), url.origin));
    else if (!prepay) ctx.waitUntil(notifyBooked(env, bookings.map((bk, i) => (i ? bk : { ...bk, visitor })), url.origin));
    return json(201, { ...publicBooking(bookings[0], env, url.origin, group ? bookings : null), label: labels[0], mailEnabled: mailEnabled(env) });
  }

  // Termin im Buchungsformular ausgewählt (noch nicht gebucht): Push an den Admin, ohne Angaben zur Person
  if (p === '/api/interest' && req.method === 'POST') {
    let body = {};
    try { body = await readJson(req); } catch { return json(400, { error: 'Ungültige Anfrage.' }); }
    const date = str(body.date, 10), hour = Number(body.hour);
    if (!parseYMD(date) || !Number.isInteger(hour) || hour < 0 || hour > 23) return json(400, { error: 'Ungültige Anfrage.' });
    // stage 'form': Besucher hat angefangen, seinen Namen einzugeben (der Name selbst wird nicht übertragen)
    const form = body.stage === 'form';
    // gegen Push-Flut: je Besucher 3 (bzw. 2 beim Formular) pro 10 Min., insgesamt 40 pro Stunde (Antwort bleibt immer gleich)
    if (await limited(env, `interest${form ? '-form' : ''}:${ip}`, form ? 2 : 3, 600_000)) return json(200, { ok: true });
    const n = Number.isInteger(body.n) && body.n > 1 && body.n < 100 ? body.n : 0; // wievielte Auswahl in dieser Sitzung
    // Conversion-Trichter: nur anonymer Tageszähler (erste Auswahl je Seitenaufruf bzw. Beginn der Dateneingabe). Steht bewusst vor dem
    // Gesamt-Deckel der Pushes – bei viel Andrang werden die Pushes gedrosselt, gezählt wird weiter. Wird nicht abgewartet, Fehler bleiben still.
    if (form || !n) ctx.waitUntil(funnelCount(env.DB, form ? 'form' : 'slot', todayYMD(), new Date().toISOString()).catch(() => {}));
    if (await limited(env, 'interest', 40, 3_600_000)) return json(200, { ok: true });
    const svc = serviceLabel(str(body.service, 40)), L = LANGS.includes(body.lang) ? body.lang : 'de';
    const visitor = await visitorTag(env, req, ip).catch(() => '');
    ctx.waitUntil(pushOwner(env, { title: (form ? '✍️ Gibt gerade Daten ein' : '👀 Termin ausgewählt') + (visitor ? ' · ' + visitor.replace(/ \(.*\)$/, '') : ''),
      body: [whenText({ date, hour }), svc, L !== 'de' ? L.toUpperCase() : '', n ? `${n}. Auswahl` : '', visitor.match(/\((.*)\)$/)?.[1] || '', 'noch nicht gebucht'].filter(Boolean).join(' · '),
      tag: `i${form ? 'f' : ''}-${date}-${hour}-${visitor.slice(0, 20)}` }).catch(() => {}));
    return json(200, { ok: true });
  }

  // Zahlungslink mit eigenem Betrag: frischen Checkout anlegen und weiterleiten (bzw. Status zeigen)
  const xm = p.match(/^\/api\/extra\/(\d+)\.([a-f0-9]{32})$/);
  if (xm && req.method === 'GET') {
    if (await limited(env, `code:${ip}`, 20, 600_000)) return json(429, TOO_MANY);
    if (!env.ADMIN_PASSWORD || !(await safeEqual(xm[2], await extraToken(env, xm[1])))) return json(404, { error: 'Link ungültig.' });
    let x = await env.DB.prepare('SELECT * FROM extra_payments WHERE id = ?').bind(Number(xm[1])).first();
    if (!x) return json(404, { error: 'Link ungültig.' });
    const b = await byCode(env, x.booking_code);
    const lang = b?.lang || 'de';
    if (x.status === 'storniert') return extraPage(lang, 'gone', x);
    if (x.status !== 'bezahlt' && x.checkout_id && payEnabled(env)) { await markPaidIfPaid(env, ctx, x.checkout_id, url.origin); x = await env.DB.prepare('SELECT * FROM extra_payments WHERE id = ?').bind(x.id).first(); }
    if (x.status === 'bezahlt') return extraPage(lang, 'paid', x);
    if (url.searchParams.get('fertig')) return extraPage(lang, 'pending', x);
    if (!payEnabled(env)) return extraPage(lang, 'error', x);
    if (isStripeId(x.checkout_id)) await stripeExpire(env, x.checkout_id); // alte offene Session schließen
    const co = await extraCheckout(env, x, b, `${url.origin}/api/extra/${xm[1]}.${xm[2]}`, url.origin);
    if (!co) return extraPage(lang, 'error', x);
    await env.DB.prepare('UPDATE extra_payments SET checkout_id = ?, provider = ? WHERE id = ?').bind(co.id, co.provider, x.id).run();
    return Response.redirect(co.url, 303);
  }

  // SumUp meldet Statusänderungen hierher. Wir vertrauen nicht dem Inhalt, sondern fragen den Checkout bei SumUp nach.
  if (p === '/api/sumup/webhook' && req.method === 'POST') {
    if (!payEnabled(env)) return json(200, { ok: true });
    let body = {};
    try { body = await readJson(req); } catch { /* egal */ }
    if (typeof body.id === 'string' && /^[\w-]{8,64}$/.test(body.id)) await markPaidIfPaid(env, ctx, body.id, url.origin);
    return json(200, { ok: true });
  }

  // Stripe meldet checkout.session.completed / async_payment_succeeded hierher. Inhalt wird nicht geglaubt:
  // nur die Session-ID wird übernommen und bei Stripe nachgefragt (kein Webhook-Secret nötig).
  if (p === '/api/stripe/webhook' && req.method === 'POST') {
    if (!stripeEnabled(env)) return json(200, { ok: true });
    if (await limited(env, `stripehook:${ip}`, 120, 600_000)) return json(429, TOO_MANY);
    let body = {};
    try { body = JSON.parse(await req.text()); } catch { /* egal */ }
    const id = body?.data?.object?.id;
    if (isStripeId(id)) await markPaidIfPaid(env, ctx, id, url.origin);
    return json(200, { ok: true });
  }

  const m = p.match(/^\/api\/bookings\/([A-Fa-f0-9]{8})(\.ics|\/pay|\/release)?$/);
  if (m) {
    // Bezahlknopf mit eigener Grenze und ohne rohe Fehlerseite; Statusabfragen: nach jeder Zahlung bis zu vier
    if (m[2] === '/pay') { if (await limited(env, `pay:${ip}`, 40, 600_000)) return Response.redirect(`${env.PUBLIC_URL || url.origin}?code=${m[1].toUpperCase()}&zahlung=fehler`, 302); }
    else if (await limited(env, `code:${ip}`, 60, 600_000)) return json(429, TOO_MANY);
    let b = await byCode(env, m[1].toUpperCase());
    if (!b || b.status === 'blockiert') return json(404, { error: 'Buchung nicht gefunden.' });
    const back = `${env.PUBLIC_URL || url.origin}?code=${b.code}${langParam(b)}`;
    if (holdExpired(b)) { // Reservierung abgelaufen: letzte Chance, dass doch bezahlt wurde – sonst ganze Gruppe freigeben
      const gone = await releaseHold(env, ctx, b);
      const fresh = gone ? null : await byCode(env, b.code);
      if (!fresh || holdExpired(fresh)) {
        if (m[2] === '/pay') return Response.redirect(`${back}&zahlung=abgelaufen`, 302);
        return json(404, { error: tr(b.lang, 'Die Reservierung ist abgelaufen, weil nicht rechtzeitig bezahlt wurde. Bitte buche neu.', 'The reservation has expired because payment was not completed in time. Please book again.'), expired: true });
      }
      b = fresh;
    }
    if (m[2] === '.ics' && req.method === 'GET') {
      if (unconfirmed(b)) return json(409, { error: b.status === 'anfrage' ? 'Die Anfrage ist noch nicht bestätigt.' : 'Termin ist noch nicht bezahlt.' });
      // Freigegebener „zu verschieben“-Termin (hour < 0): kein fester Zeitpunkt, Slot evtl. neu vergeben → kein Kalendereintrag
      if (b.hour < 0) return json(409, { error: 'Dieser Termin wird gerade verschoben und hat noch keinen festen Zeitpunkt.' });
      // Mehrere Fahrzeuge: alle bestätigten Termine mit echtem Slot (hour >= 0) in einer Datei
      const rows = b.group_code ? (await groupRows(env, b)).filter((r) => !unconfirmed(r) && r.status !== 'blockiert' && r.hour >= 0) : [b];
      return file(buildIcs(rows.length ? rows : [b], { forOwner: false }), 'text/calendar; charset=utf-8', `termin-${b.code}.ics`);
    }

    // „Anderen Termin wählen“ nach abgebrochener Zahlung: eigene, unbezahlte Reservierung sofort freigeben
    if (m[2] === '/release') {
      if (req.method !== 'POST') return json(405, { error: 'Nicht erlaubt.' });
      const released = b.status === 'reserviert' && (await releaseHold(env, ctx, b, { early: true }));
      const now = released ? null : await byCode(env, b.code);
      return json(200, { released, paid: Boolean(now && isSettled(now)) });
    }

    // Zahlungslink: frischen Checkout (Stripe oder SumUp) anlegen und dorthin weiterleiten.
    // Mehrere Fahrzeuge: ein Checkout über alle noch offenen Fahrzeuge der Gruppe (eine Gebühr).
    if (m[2] === '/pay' && req.method === 'GET') {
      if (!payEnabled(env)) return Response.redirect(`${back}&zahlung=aus`, 302);
      if (b.status === 'anfrage') return Response.redirect(`${back}&zahlung=anfrage`, 302); // erst nach unserer Freigabe bezahlbar
      if (b.checkout_id && !isSettled(b)) b = (await markPaidIfPaid(env, ctx, b.checkout_id, url.origin, b.code)) || b;
      if (isSettled(b)) return Response.redirect(`${back}&zahlung=zurueck`, 302);
      const rows = payBundle(b.group_code ? await groupRows(env, b) : [b], b);
      const due = sumDue(rows), multi = rows.length > 1;
      if (payProvider(env, b, due) === 'stripe') {
        // alte offene Sessions schließen, damit nicht doppelt gezahlt wird
        for (const id of new Set(rows.map((r) => r.checkout_id).filter(isStripeId))) await stripeExpire(env, id);
        const s = await stripeCheckout(env, b, back, url.origin, rows);
        if (!s) return Response.redirect(`${back}&zahlung=fehler`, 302);
        await setCheckout(env, rows, s.id);
        return Response.redirect(s.url, 303);
      }
      const L = normLang(b.lang);
      const checkout = {
        checkout_reference: `${groupKey(b)}-${Date.now()}`,
        amount: due, currency: 'EUR', merchant_code: await merchantCode(env),
        description: multi
          ? `${CONFIG.businessName}: ${rows.some(isDeposit) ? depositWord(b.lang) + ', ' : ''}${mailText(L, 'nVehicles', { n: rows.length })} (Codes ${rows.map((r) => r.code).join(', ')}). ${KU_NOTE[L] || KU_NOTE.de}`
          : `${CONFIG.businessName}: ${isDeposit(b) ? depositWord(b.lang) + ' ' : ''}${svcName(b, L)} (${fmtDE(b.date)}, Code ${b.code}). ${KU_NOTE[L] || KU_NOTE.de}`,
        return_url: `${url.origin}/api/sumup/webhook`,
        redirect_url: `${back}&zahlung=zurueck`,
        hosted_checkout: { enabled: true },
      };
      // Reservierte Buchung: Checkout läuft gleichzeitig mit der Reservierung ab, damit niemand nach der Freigabe zahlt
      if (b.status === 'reserviert') checkout.valid_until = new Date(holdUntilMs(b)).toISOString();
      const r = await sumup(env, '/checkouts', { method: 'POST', body: JSON.stringify(checkout) });
      const c = await r.json().catch(() => ({}));
      if (!r.ok || !c.hosted_checkout_url) {
        console.error('SumUp-Checkout fehlgeschlagen:', r.status, JSON.stringify(c));
        await addAdminLog(env, b, `⚠ SumUp-Checkout fehlgeschlagen (${r.status}): ${String(c?.error_code || c?.message || '').slice(0, 200)}`).catch(() => {});
        return Response.redirect(`${back}&zahlung=fehler`, 302);
      }
      await setCheckout(env, rows, c.id);
      return Response.redirect(c.hosted_checkout_url, 302);
    }

    if (!m[2] && req.method === 'GET') {
      if (b.checkout_id && !isSettled(b) && payEnabled(env)) b = (await markPaidIfPaid(env, ctx, b.checkout_id, url.origin, b.code)) || b;
      return json(200, publicBooking(b, env, url.origin, b.group_code ? await groupRows(env, b) : null));
    }

    // Verschieben (statt Stornieren): bis rescheduleCutoffHours vor dem Termin, Code bleibt gleich
    if (!m[2] && req.method === 'PATCH') {
      let body;
      try { body = await readJson(req); } catch { return json(400, { error: 'Ungültige Anfrage.' }); }
      const L = LANGS.includes(body.lang) ? body.lang : normLang(b.lang);
      if (maintenanceOn(env)) return json(503, { maintenance: true, error: tr(L, 'Die Terminbuchung ist gerade wegen Wartung pausiert – bitte später erneut versuchen.', 'Booking is paused for maintenance – please try again later.') });
      if (b.status === 'anfrage') return json(400, { error: tr(L, 'Deine Anfrage wird noch geprüft. Für einen anderen Termin melde dich bitte direkt bei uns.', 'Your request is still being reviewed. To change the time, please contact us directly.') });
      if (b.status === 'reserviert') return json(400, { error: tr(L, 'Bitte schließe zuerst die Zahlung ab.', 'Please complete the payment first.') });
      if (!canReschedule(b)) return json(400, { error: tr(L, `Verschieben ist nur bis ${CONFIG.rescheduleCutoffHours} Stunden vor dem Termin möglich. Bitte melde dich direkt bei uns.`, `Rescheduling is only possible up to ${CONFIG.rescheduleCutoffHours} hours before the appointment. Please contact us directly.`) });
      const date = str(body.date, 10), hour = Number(body.hour);
      if (!Number.isInteger(hour)) return json(400, { error: tr(L, 'Ungültige Uhrzeit.', 'Invalid time.') });
      if (date === b.date && hour === b.hour) return json(400, { error: tr(L, 'Das ist bereits dein Termin.', 'That is already your appointment.') });
      const day = await slotsFor(env, date, { ctx });
      if (day.error) return json(400, day);
      const slot = day.slots.find((s) => s.hour === hour);
      if (!slot) return json(400, { error: tr(L, 'Zu dieser Zeit ist geschlossen.', 'We are closed at this time.') });
      if (slot.status === 'past') return json(400, { error: tr(L, 'Dieser Zeitpunkt ist nicht mehr buchbar.', 'This time can no longer be booked.') });
      if (slot.status === 'booked') return json(409, { error: tr(L, 'Dieser Termin ist leider schon vergeben.', 'Sorry, this slot is already taken.') });
      let res;
      try {
        // Eine einzige Anweisung: UNIQUE(date, hour) verhindert Doppelbelegung, die WHERE-Bedingung parallele Verschiebungen
        res = await env.DB.prepare('UPDATE bookings SET date = ?, hour = ?, reschedules = reschedules + 1, reminder_sent = NULL, parked_at = NULL, parked_slot = NULL WHERE code = ? AND date = ? AND hour = ?')
          .bind(date, hour, b.code, b.date, b.hour).run();
      } catch (e) {
        if (String(e.message).includes('UNIQUE')) return json(409, { error: 'Dieser Termin ist leider schon vergeben.' });
        throw e;
      }
      if (!res.meta?.changes) return json(409, { error: 'Der Termin wurde gerade geändert – bitte neu laden.' });
      const nb = { ...b, date, hour, parked_at: null, parked_slot: null };
      ctx.waitUntil(notifyRescheduled(env, b, nb, url.origin));
      return json(200, { ...publicBooking(nb, env, url.origin), label: slot.label });
    }

    if (!m[2] && req.method === 'DELETE') {
      return json(405, { error: tr(b.lang, 'Die Buchung ist verbindlich und kann nicht online storniert werden. Du kannst den Termin aber verschieben.', 'This booking is binding and cannot be cancelled online. You can reschedule it, though.') });
    }
  }

  // ── Eingehende Mails (Resend-Webhook) ──
  if (p === '/api/inbound/resend' && req.method === 'POST') {
    if (!env.RESEND_WEBHOOK_SECRET) return json(503, { error: 'Empfang nicht eingerichtet.' });
    const raw = await req.text();
    if (!(await verifySvix(env.RESEND_WEBHOOK_SECRET, req.headers, raw))) return json(401, { error: 'Ungültige Signatur.' });
    let ev;
    try { ev = JSON.parse(raw); } catch { return json(400, { error: 'Ungültige Anfrage.' }); }
    if (ev.type === 'email.received') await handleInbound(env, ev.data); // Fehler -> 500 -> Resend versucht es erneut
    return json(200, { ok: true });
  }

  // ── Admin ──
  // ── Bewertungen (öffentlich) ──
  if (p === '/api/reviews' && req.method === 'GET') {
    let rows = [];
    try { rows = (await env.DB.prepare("SELECT id, created_at, name, rating, text, lang, verified FROM reviews WHERE status = 'freigegeben' ORDER BY created_at DESC LIMIT 200").all()).results; } catch { /* Tabelle fehlt noch */ }
    const imgs = await reviewImagesOf(env, rows.map((r) => r.id)).catch(() => ({}));
    const dist = [0, 0, 0, 0, 0];
    rows.forEach((r) => { dist[r.rating - 1]++; });
    const count = rows.length, avg = count ? Math.round((rows.reduce((s, r) => s + r.rating, 0) / count) * 10) / 10 : 0;
    if (env.AI && rows.length) ctx.waitUntil(checkReviewLangs(env, rows).catch((e) => console.error('Spracherkennung fehlgeschlagen:', e?.message || e)));
    return json(200, { count, avg, dist, verifiedCount: rows.filter((r) => r.verified).length,
      reviews: rows.map((r) => ({ id: r.id, name: displayName(r.name), rating: r.rating, text: r.text, date: r.created_at.slice(0, 10), lang: r.lang || null,
        verified: Boolean(r.verified), images: imgs[r.id] || [] })) });
  }
  const rtr = p.match(/^\/api\/reviews\/(\d+)\/translate$/);
  if (rtr && req.method === 'GET') {
    const to = url.searchParams.get('to');
    if (!langName(to)) return json(400, { error: 'Unbekannte Sprache.' });
    const r = await env.DB.prepare("SELECT id, text, lang FROM reviews WHERE id = ? AND status = 'freigegeben'").bind(Number(rtr[1])).first().catch(() => null);
    if (!r) return json(404, { error: 'Nicht gefunden.' });
    const from = langName(r.lang) ? r.lang : 'de';
    if (from === to || !r.text) return json(200, { text: r.text, from, to });
    const hit = await env.DB.prepare('SELECT text FROM review_translations WHERE review_id = ? AND lang = ?').bind(r.id, to).first().catch(() => null);
    if (hit && !strayChars(hit.text, r.text, to)) return json(200, { text: hit.text, from, to }); // fehlerhafte Alt-Übersetzung: neu übersetzen
    if (!env.AI) return json(503, { error: 'Übersetzung nicht verfügbar.' });
    if (await limited(env, `tr:${ip}`, 30, 600_000)) return json(429, TOO_MANY);
    try {
      const text = await translateReview(env, r.text, to);
      await env.DB.prepare('INSERT OR REPLACE INTO review_translations (review_id, lang, text, created_at) VALUES (?, ?, ?, ?)').bind(r.id, to, text, new Date().toISOString()).run().catch(() => {});
      return json(200, { text, from, to });
    } catch (e) {
      console.error('Übersetzung fehlgeschlagen:', e?.message || e);
      return json(502, { error: 'Übersetzung fehlgeschlagen.' });
    }
  }
  const rim = p.match(/^\/api\/reviews\/img\/(\d+)$/);
  if (rim && req.method === 'GET') {
    const row = await env.DB.prepare("SELECT i.mime, i.data FROM review_images i JOIN reviews r ON r.id = i.review_id WHERE i.id = ? AND r.status = 'freigegeben'").bind(Number(rim[1])).first().catch(() => null);
    if (!row) return json(404, { error: 'Nicht gefunden.' });
    return imgResponse(row, 'public, max-age=86400');
  }
  // Persönlicher Bewertungslink: Vorname und Leistung zum Vorausfüllen (keine E-Mail)
  if (p === '/api/reviews/link' && req.method === 'GET') {
    const b = await bookingFromReviewLink(env, url.searchParams.get('k'));
    if (!b) return json(404, { error: 'Link ungültig.' });
    const done = await env.DB.prepare('SELECT id FROM reviews WHERE booking_code = ?').bind(b.code).first().catch(() => null);
    return json(200, { name: b.name, firstName: String(b.name || '').split(/\s+/)[0], service: svcName(b, normLang(b.lang)), date: b.date, already: Boolean(done) });
  }
  if (p === '/api/reviews' && req.method === 'POST') {
    if (await limited(env, `review:${ip}`, 5, 3_600_000)) return json(429, TOO_MANY);
    let body;
    try { body = await readJson(req, 4.5 * 1024 * 1024); } catch { return json(400, { error: 'Ungültige Anfrage (Bilder zu groß?).' }); }
    const L = normLang(body.lang);
    const err = (de, en) => json(400, { error: tr(L, de, en) });
    if (str(body.website, 100)) return json(200, { ok: true }); // Honeypot: Bots füllen das versteckte Feld aus
    const name = str(body.name, 60), text = str(body.text, 2000), rating = Number(body.rating);
    if (name.length < 2) return err('Bitte gib deinen Namen an.', 'Please enter your name.');
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) return err('Bitte wähle 1 bis 5 Sterne.', 'Please choose 1 to 5 stars.');
    if (text.length < 10) return err('Bitte schreib mindestens ein paar Worte (10 Zeichen).', 'Please write at least a few words (10 characters).');
    if (body.consent !== true) return err('Bitte stimme der Veröffentlichung zu.', 'Please agree to the publication.');
    const files = Array.isArray(body.images) ? body.images.slice(0, REVIEW_MAX_IMAGES + 1) : [];
    if (files.length > REVIEW_MAX_IMAGES) return err(`Höchstens ${REVIEW_MAX_IMAGES} Bilder.`, `At most ${REVIEW_MAX_IMAGES} images.`);
    const images = files.map(reviewImage);
    if (images.some((x) => !x)) return err('Ein Bild ist zu groß oder kein JPEG/PNG/WebP.', 'An image is too large or not JPEG/PNG/WebP.');
    const linked = body.link ? await bookingFromReviewLink(env, body.link) : null;
    if (body.link && !linked) return err('Der Bewertungslink ist ungültig.', 'The review link is invalid.');
    let email = linked ? linked.email : str(body.email, 120).toLowerCase();
    if (!linked && !EMAIL_RE.test(email)) return err('Bitte gib die E-Mail-Adresse an, mit der du gebucht hast.', 'Please enter the email address you booked with.');
    if (!linked && await limited(env, `review-mail:${email}`, 3, 86_400_000)) return json(429, TOO_MANY);
    if (linked && await env.DB.prepare('SELECT id FROM reviews WHERE booking_code = ?').bind(linked.code).first())
      return json(409, { error: tr(L, 'Für diesen Auftrag gibt es schon eine Bewertung – danke!', 'There is already a review for this booking – thank you!') });
    // Ohne Link: passt die E-Mail zu einem Auftrag ohne verifizierte Bewertung, geht ein Bestätigungslink an genau diese Adresse.
    // Die Antwort verrät nicht, ob die E-Mail bekannt ist.
    const match = linked ? null : await env.DB.prepare("SELECT b.* FROM bookings b WHERE lower(b.email) = ? AND b.status NOT IN ('blockiert', 'reserviert', 'anfrage') AND b.parked_at IS NULL AND NOT EXISTS (SELECT 1 FROM reviews r WHERE r.booking_code = b.code) ORDER BY (b.status = 'erledigt') DESC, b.date DESC LIMIT 1").bind(email).first();
    const now = new Date().toISOString();
    const ins = await env.DB.prepare('INSERT INTO reviews (created_at, name, email, rating, text, lang, status, verified, verified_source, verified_at, booking_code, match_code, consent_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(now, name, email, rating, text, L, 'neu', linked ? 1 : 0, linked ? 'link' : null, linked ? now : null, linked ? linked.code : null, match ? match.code : null, now).run();
    const id = ins.meta.last_row_id;
    for (const im of images) await env.DB.prepare('INSERT INTO review_images (review_id, mime, data, size, created_at) VALUES (?, ?, ?, ?, ?)').bind(id, im.mime, im.data, im.size, now).run();
    if (match) {
      // Der Link öffnet nur die Website; bestätigt wird erst per POST von der Seite (Link-Scanner in Mailprogrammen lösen so nichts aus)
      const confirmUrl = `${siteUrl(env) || url.origin}?bestaetigen=${id}.${await reviewConfirmToken(env, id)}#bewertungen`;
      ctx.waitUntil(notifyReviewConfirm(env, match, confirmUrl).then((r) => r.ok && env.DB.prepare('UPDATE reviews SET confirm_sent_at = ? WHERE id = ?').bind(new Date().toISOString(), id).run())
        .catch((e) => console.error('Bestätigungsmail fehlgeschlagen:', e?.message || e)));
    }
    ctx.waitUntil(pushOwner(env, { title: `⭐ Neue Bewertung (${'★'.repeat(rating)}) von ${name}`, body: text.slice(0, 140), tag: `r-${id}` }).catch(() => {}));
    return json(200, { ok: true, verified: Boolean(linked) });
  }
  // Bestätigungslink aus der Mail: Bewertung gilt als verifiziert (außer der Admin hat den Status selbst gesetzt)
  if (p === '/api/reviews/confirm' && req.method === 'POST') {
    if (await limited(env, `review-confirm:${ip}`, 20, 3_600_000)) return json(429, TOO_MANY);
    let body;
    try { body = await readJson(req); } catch { return json(400, { error: 'Ungültige Anfrage.' }); }
    const mm = String(body.k || '').match(/^(\d{1,9})\.([a-f0-9]{32})$/);
    const id = mm ? Number(mm[1]) : NaN, t = mm ? mm[2] : '';
    const back = (s) => json(200, { state: s });
    if (!Number.isInteger(id) || !(await safeEqual(t, await reviewConfirmToken(env, id)))) return back('ungueltig');
    const r = await env.DB.prepare('SELECT * FROM reviews WHERE id = ?').bind(id).first();
    if (!r) return back('ungueltig');
    if (r.verified_source === 'admin' || r.verified) return back('bestaetigt');
    try {
      await env.DB.prepare("UPDATE reviews SET verified = 1, verified_source = 'mail', verified_at = ?, booking_code = match_code WHERE id = ? AND verified = 0")
        .bind(new Date().toISOString(), id).run();
    } catch (e) {
      if (String(e.message).includes('UNIQUE')) return back('doppelt'); // für diesen Auftrag gibt es schon eine verifizierte Bewertung
      throw e;
    }
    return back('bestaetigt');
  }

  if (p.startsWith('/api/admin/')) {
    if (!env.ADMIN_PASSWORD) return json(503, { error: 'Admin-Bereich ist deaktiviert (ADMIN_PASSWORD nicht gesetzt).' });

    if (p === '/api/admin/login' && req.method === 'POST') {
      if (!env.ADMIN_PASSWORD) return json(503, { error: 'Admin-Passwort ist nicht eingerichtet.' }); // ohne Secret wäre ein leeres Passwort gültig
      // je Netz 5 Versuche / 15 Min.; zusätzlich insgesamt 30 / Stunde gegen verteilte Angriffe über viele IPs
      if (await limited(env, `login:${ip}`, 5, 900_000) || await limited(env, 'login-all', 30, 3_600_000)) return json(429, { error: 'Zu viele Anmeldeversuche – bitte 15 Minuten warten.' });
      let body;
      try { body = await readJson(req); } catch { return json(400, { error: 'Ungültige Anfrage.' }); }
      if (!(await safeEqual(String(body.password || ''), env.ADMIN_PASSWORD))) return json(401, { error: 'Falsches Passwort.' });
      return json(200, { ok: true, token: await makeToken(env, body.remember === true) });
    }

    // Kalender-Feed: geheimer Token in der URL (für Outlook/Google/Apple-Kalender)
    if (p === '/api/admin/calendar.ics' && req.method === 'GET') {
      if (!(await safeEqual(url.searchParams.get('token') || '', await feedToken(env)))) return json(401, { error: 'Ungültiger Token.' });
      const { results } = await env.DB.prepare('SELECT * FROM bookings WHERE date >= ? AND hour >= 0 ORDER BY date, hour').bind(addDays(todayYMD(), -30)).all();
      return file(buildIcs(results, { forOwner: true }), 'text/calendar; charset=utf-8');
    }

    if (!(await isAdmin(req, env))) return json(401, { error: 'Nicht angemeldet.' });

    if (p === '/api/admin/logout' && req.method === 'POST') return json(200, { ok: true });

    if (p === '/api/admin/info' && req.method === 'GET') {
      return json(200, { businessName: CONFIG.businessName, mailEnabled: mailEnabled(env), payEnabled: payEnabled(env),
        feedUrl: `${url.origin}/api/admin/calendar.ics?token=${await feedToken(env)}`, today: todayYMD(),
        sumupAffiliateKey: env.SUMUP_AFFILIATE_KEY || null,
        reviewsNew: (await env.DB.prepare("SELECT COUNT(*) AS n FROM reviews WHERE status = 'neu'").first().catch(() => null))?.n || 0,
        services: Object.entries(CONFIG.services).map(([id, s]) => ({ id, label: s.label, price: s.price, needsVin: Boolean(s.needsVin), lc: Boolean(s.lc), request: Boolean(s.request), base: s.base || null })),
        countries: COUNTRIES.map((c) => ({ code: c, name: countryName(c) })), langs: LANGS.map((l) => ({ code: l, name: LANG_NAMES_DE[l] || l })) });
    }

    // Termin manuell anlegen (auch rückwirkend): ohne Vorlauf/Öffnungszeiten/Pflicht-VIN/Zahlung,
    // keine SumUp-Zahlung, keine automatische LiveCockpit-Freischaltung. Mail an den Kunden nur auf Wunsch und nur für künftige Termine.
    if (p === '/api/admin/bookings' && req.method === 'POST') {
      let body;
      try { body = await readJson(req); } catch { return json(400, { error: 'Ungültige Anfrage.' }); }
      const date = str(body.date, 10), hour = Number(body.hour);
      const service = str(body.service, 40);
      const name = str(body.name, 80), email = str(body.email, 120), phone = str(body.phone, 40), note = str(body.note, 500);
      const vin = str(body.vin, 30).toUpperCase().replace(/[\s-]/g, '');
      const street = str(body.street, 120), zip = str(body.zip, 12).toUpperCase(), city = str(body.city, 80), state = str(body.state, 60);
      const countryCode = str(body.country, 2).toUpperCase();
      const location = body.location === 'vorort' ? 'vorort' : body.location === 'remote' ? 'remote' : '';
      const status = ['offen', 'erledigt', 'nicht_erschienen'].includes(body.status) ? body.status : 'offen';
      const paid = body.paid === true;
      const payMethod = body.payMethod === 'vorort' ? 'vorort' : body.payMethod === 'online' ? 'online' : null;
      const lang = LANGS.includes(body.lang) ? body.lang : 'de';
      const today = todayYMD();
      const custom = service === CUSTOM;
      const customTitle = custom ? str(body.customTitle, 120) : '';
      const customPrice = custom ? Math.round(Number(String(body.customPrice ?? '').replace(',', '.')) * 100) / 100 : null;
      if (!custom && !serviceLabel(service)) return json(400, { error: 'Bitte eine Leistung wählen.' });
      if (custom && customTitle.length < 2) return json(400, { error: 'Bitte die sonstige Leistung beschreiben.' });
      if (custom && !(Number.isFinite(customPrice) && customPrice >= 0 && customPrice <= 10000)) return json(400, { error: 'Preis zwischen 0 und 10.000 € angeben.' });
      if (!parseYMD(date) || date < '2020-01-01' || date > addDays(today, 365)) return json(400, { error: 'Ungültiges Datum (höchstens 1 Jahr im Voraus).' });
      if (!Number.isInteger(hour) || hour < 0 || hour > 23) return json(400, { error: 'Ungültige Uhrzeit.' });
      if (!location) return json(400, { error: 'Bitte remote oder vor Ort wählen.' });
      if (!name || name.length < 2) return json(400, { error: 'Bitte einen Namen angeben.' });
      if (email && !EMAIL_RE.test(email)) return json(400, { error: 'Die E-Mail-Adresse ist ungültig.' });
      if (vin && !VIN_RE.test(vin)) return json(400, { error: 'Die FIN ist ungültig (17 Zeichen, ohne I, O, Q).' });
      if (countryCode && !COUNTRIES.includes(countryCode)) return json(400, { error: 'Unbekanntes Land.' });
      const cp = normCoupon(body.coupon) ? await adminCoupon(env, body.coupon, service) : null;
      if (cp?.error) return json(400, { error: cp.error });

      const past = berlinEpoch(date, hour) <= Date.now();
      const warnings = [];
      const hours = CONFIG.openingHours[parseYMD(date).getUTCDay()];
      if (!hours || hour < hours[0] || hour >= hours[1]) warnings.push('außerhalb der Öffnungszeiten');
      if (CONFIG.services[service]?.lc && !vin) warnings.push('ohne FIN – LiveCockpit-Freischaltung erst nach Nachtragen möglich');
      else if (CONFIG.services[service]?.needsVin && !vin) warnings.push('ohne FIN');
      if (!email) warnings.push('ohne E-Mail – keine Mails möglich');

      // Belegter Slot: echte Buchung -> Fehler (ein Slot pro Stunde), Blockierung -> nur auf ausdrücklichen Wunsch ersetzen
      const existing = await env.DB.prepare('SELECT code, name, status, created_at FROM bookings WHERE date = ? AND hour = ?').bind(date, hour).first();
      if (existing && existing.status === 'blockiert') {
        if (body.replaceBlocked !== true) return json(409, { error: 'Dieser Slot ist blockiert.', blocked: true });
        await env.DB.prepare("DELETE FROM bookings WHERE code = ? AND status = 'blockiert'").bind(existing.code).run();
        warnings.push('Blockierung ersetzt');
      } else if (existing) {
        if (existing.status === 'reserviert' && holdExpired(existing)) await purgeExpiredHolds(env, ctx);
        else return json(409, { error: `Zu dieser Zeit gibt es schon einen Termin (${existing.name}, ${existing.code}). Bitte eine andere Stunde wählen.`, conflict: existing.code });
      }

      const notify = body.notify === true && !past && Boolean(email) && mailEnabled(env);
      const stamp = new Date().toLocaleString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
      const adminText = str(body.adminNote, 600);
      const b = {
        code: randomCode(), date, hour, name, email, phone, note, service, vin: vin || null, lang, location, pay_method: payMethod,
        street, zip, city, state: state || null, country: countryCode ? countryName(countryCode) : null, tz: null,
        status, created_at: new Date().toISOString(),
        payment_status: paid ? 'bezahlt' : null, paid_at: paid ? new Date().toISOString() : null,
        // Erinnerung 1 h vorher nur, wenn der Kunde auch die Bestätigung bekommt
        reminder_sent: notify && status === 'offen' ? null : 'manuell',
        custom_title: custom ? customTitle : null, list_price: custom ? customPrice : servicePrice(service), price_service: service,
        coupon: cp ? cp.coupon.code : null, coupon_discount: cp ? cp.discount : null, coupon_service: cp ? service : null,
        admin_note: [adminText, `${stamp} ＋ Manuell angelegt im Admin${past ? ' (rückwirkend)' : ''}${paid ? ', bezahlt' : ''}${cp ? `, Gutschein ${cp.coupon.code} −${euro(cp.discount)}${cp.note}` : ''}`].filter(Boolean).join('\n').slice(-1000),
      };
      try {
        await env.DB.prepare(
          'INSERT INTO bookings (code, date, hour, name, email, phone, note, created_at, status, service, vin, lang, location, pay_method, street, zip, city, state, country, tz, payment_status, paid_at, reminder_sent, admin_note, list_price, price_service, coupon, coupon_discount, coupon_service, custom_title) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        ).bind(b.code, b.date, b.hour, b.name, b.email, b.phone || null, b.note || null, b.created_at, b.status, b.service, b.vin, b.lang, b.location, b.pay_method,
          b.street || null, b.zip || null, b.city || null, b.state, b.country, b.tz, b.payment_status, b.paid_at, b.reminder_sent, b.admin_note,
          b.list_price, b.price_service, b.coupon, b.coupon_discount, b.coupon_service, b.custom_title).run();
      } catch (e) {
        if (String(e.message).includes('UNIQUE')) return json(409, { error: 'Dieser Slot wurde gerade belegt.' });
        throw e;
      }
      let mailed = false;
      if (notify) {
        mailed = (await sendOne(env, customerMail(env, b, { attachments: LEGAL_PDFS, ...bilingual(b, (L) => mailText(L, 'subjBooked'),
          (L) => `${greet(b, L)}\n\n${mailText(L, 'introBooked')}\n\n${customerDetails(env, b, url.origin, L, '', true)}\n\n${bye(L)}`) }))).ok;
        b.admin_note = await addAdminLog(env, b, mailed ? '✉ Bestätigung an Kunden gesendet' : '⚠ Bestätigungsmail FEHLGESCHLAGEN');
      }
      return json(201, { ok: true, past, mailed, warnings,
        booking: { ...b, reschedules: 0, serviceLabel: svcName(b), price: bookingPrice(b), unread: 0, ...(await lcInfo(env, b)) } });
    }

    if (p === '/api/admin/bookings' && req.method === 'GET') {
      const today = todayYMD(), scope = url.searchParams.get('scope');
      let results;
      if (scope === 'range') {
        // Kalenderansicht: alle Termine eines Zeitraums (höchstens 62 Tage), vergangene und kommende
        const from = url.searchParams.get('from') || '', to = url.searchParams.get('to') || '';
        if (!parseYMD(from) || !parseYMD(to) || to < from || to > addDays(from, 62)) return json(400, { error: 'Ungültiger Zeitraum.' });
        ({ results } = await env.DB.prepare('SELECT * FROM bookings WHERE date >= ? AND date <= ? AND hour >= 0 ORDER BY date, hour').bind(from, to).all());
      } else if (scope === 'parked') {
        // „Zu verschieben“: alle geparkten Termine (Slot reserviert ODER freigegeben)
        ({ results } = await env.DB.prepare('SELECT * FROM bookings WHERE parked_at IS NOT NULL ORDER BY date, hour').all());
      } else {
        const stmt = scope === 'past'
          ? env.DB.prepare('SELECT * FROM bookings WHERE date < ? AND parked_at IS NULL ORDER BY date DESC, hour DESC LIMIT 500')
          : env.DB.prepare('SELECT * FROM bookings WHERE date >= ? AND parked_at IS NULL ORDER BY date, hour');
        ({ results } = await stmt.bind(today).all());
      }
      const unread = {};
      try {
        const u = await env.DB.prepare("SELECT booking_code, COUNT(*) AS n FROM messages WHERE direction = 'in' AND read_at IS NULL AND booking_code IS NOT NULL GROUP BY booking_code").all();
        for (const r of u.results) unread[r.booking_code] = r.n;
      } catch { /* Tabelle noch nicht angelegt */ }
      const extra = {}; // Zahlungslinks mit eigenem Betrag: bezahlt / offen je Buchung
      try {
        const xs = await env.DB.prepare("SELECT booking_code, status, SUM(amount) AS sum FROM extra_payments WHERE status IN ('bezahlt', 'offen') GROUP BY booking_code, status").all();
        for (const r of xs.results) (extra[r.booking_code] ||= { extraPaid: 0, extraOpen: 0 })[r.status === 'bezahlt' ? 'extraPaid' : 'extraOpen'] = Math.round(r.sum * 100) / 100;
      } catch { /* Tabelle noch nicht angelegt */ }
      const restLinked = {};
      try {
        const rs = await env.DB.prepare("SELECT booking_code, SUM(amount) AS s FROM extra_payments WHERE title = ? AND status IN ('bezahlt', 'offen') GROUP BY booking_code").bind(REST_TITLE).all();
        for (const r of rs.results) restLinked[r.booking_code] = Math.round(r.s * 100) / 100;
      } catch { /* Tabelle noch nicht angelegt */ }
      const groups = {}; // Mehrfachbuchung: Fahrzeug x von y (über alle Zeilen, auch vergangene)
      try {
        const g = await env.DB.prepare('SELECT code, group_code FROM bookings WHERE group_code IS NOT NULL ORDER BY date, hour').all();
        for (const r of g.results) (groups[r.group_code] ||= []).push(r.code);
      } catch { /* Spalte noch nicht angelegt */ }
      const groupOf = (b) => (b.group_code && groups[b.group_code]?.length > 1 ? { groupSize: groups[b.group_code].length, groupIndex: groups[b.group_code].indexOf(b.code) + 1 } : {});
      const refundedMap = {}, refundPendMap = {}; // erstattete bzw. offene (pending) Beträge je Buchung – für Badge
      try {
        const rf = await env.DB.prepare("SELECT code, SUM(CASE WHEN status = 'erstattet' THEN amount_cents ELSE 0 END) AS done, SUM(CASE WHEN status = 'pending' THEN amount_cents ELSE 0 END) AS pend FROM refunds WHERE status IN ('pending', 'erstattet') GROUP BY code").all();
        for (const r of rf.results) { refundedMap[r.code] = (r.done || 0) / 100; refundPendMap[r.code] = (r.pend || 0) / 100; }
      } catch { /* Tabelle evtl. noch nicht angelegt */ }
      const rows = await Promise.all(results.map(async (b) => ({ ...b, ...(extra[b.code] || {}), ...groupOf(b), serviceLabel: svcName(b), price: bookingPrice(b), listPrice: listPrice(b), parked: Boolean(b.parked_at), parkedFree: Boolean(b.parked_slot), holdUntil: b.status === 'reserviert' ? holdUntilMs(b) : null, openDue: b.status === 'blockiert' ? 0 : openOnSite(b, restLinked[b.code] || 0), onlinePaid: onlinePaid(b), onlineProvider: b.checkout_id ? providerName(b.checkout_id) : null, refunded: refundedMap[b.code] || 0, refundPending: refundPendMap[b.code] || 0, canRefund: b.status !== 'blockiert' && paidTotal(b) > 0, unread: unread[b.code] || 0, ...slotOf(b), ...(await lcInfo(env, b)) })));
      return json(200, { bookings: rows });
    }

    // ── Bewertungen moderieren ──
    // Übersetzungen einer Bewertung ansehen / von Hand korrigieren (leer = löschen, wird dann neu automatisch übersetzt)
    const rtm = p.match(/^\/api\/admin\/reviews\/(\d+)\/translations$/);
    if (rtm && req.method === 'GET') {
      const r = await env.DB.prepare('SELECT id, text, lang FROM reviews WHERE id = ?').bind(Number(rtm[1])).first();
      if (!r) return json(404, { error: 'Nicht gefunden.' });
      const { results } = await env.DB.prepare('SELECT lang, text FROM review_translations WHERE review_id = ?').bind(r.id).all();
      return json(200, { from: langName(r.lang) ? r.lang : 'de', text: r.text, langs: REVIEW_LANGS, translations: Object.fromEntries(results.map((x) => [x.lang, x.text])) });
    }
    if (rtm && req.method === 'PUT') {
      let body;
      try { body = await readJson(req); } catch { return json(400, { error: 'Ungültige Anfrage.' }); }
      if (!langName(body.lang)) return json(400, { error: 'Unbekannte Sprache.' });
      const text = String(body.text || '').replace(/\r\n/g, '\n').trim().slice(0, 4000);
      if (!text) await env.DB.prepare('DELETE FROM review_translations WHERE review_id = ? AND lang = ?').bind(Number(rtm[1]), body.lang).run();
      else await env.DB.prepare('INSERT OR REPLACE INTO review_translations (review_id, lang, text, created_at) VALUES (?, ?, ?, ?)').bind(Number(rtm[1]), body.lang, text, new Date().toISOString()).run();
      return json(200, { ok: true });
    }
    if (p === '/api/admin/reviews' && req.method === 'GET') {
      const st = url.searchParams.get('status');
      const rows = (await env.DB.prepare(`SELECT * FROM reviews ${['neu', 'freigegeben', 'ausgeblendet'].includes(st) ? 'WHERE status = ?' : ''} ORDER BY created_at DESC LIMIT 300`)
        .bind(...(['neu', 'freigegeben', 'ausgeblendet'].includes(st) ? [st] : [])).all()).results;
      const imgs = await reviewImagesOf(env, rows.map((r) => r.id));
      const counts = Object.fromEntries((await env.DB.prepare('SELECT status, COUNT(*) AS n FROM reviews GROUP BY status').all()).results.map((r) => [r.status, r.n]));
      return json(200, { counts, reviews: rows.map((r) => ({ ...r, verified: Boolean(r.verified), displayName: displayName(r.name), images: imgs[r.id] || [] })) });
    }
    const rvm = p.match(/^\/api\/admin\/reviews\/(\d+)$/);
    if (rvm) {
      const r = await env.DB.prepare('SELECT * FROM reviews WHERE id = ?').bind(Number(rvm[1])).first();
      if (!r) return json(404, { error: 'Bewertung nicht gefunden.' });
      if (req.method === 'PATCH') {
        let body;
        try { body = await readJson(req); } catch { return json(400, { error: 'Ungültige Anfrage.' }); }
        if (body.status !== undefined) {
          if (!['neu', 'freigegeben', 'ausgeblendet'].includes(body.status)) return json(400, { error: 'Ungültiger Status.' });
          await env.DB.prepare('UPDATE reviews SET status = ? WHERE id = ?').bind(body.status, r.id).run();
        }
        if (body.verified !== undefined) // manuell: bleibt so, auch wenn später ein Bestätigungslink geklickt wird
          await env.DB.prepare("UPDATE reviews SET verified = ?, verified_source = 'admin', verified_at = ? WHERE id = ?").bind(body.verified ? 1 : 0, new Date().toISOString(), r.id).run();
        const nr = await env.DB.prepare('SELECT * FROM reviews WHERE id = ?').bind(r.id).first();
        return json(200, { ...nr, verified: Boolean(nr.verified), displayName: displayName(nr.name), images: (await reviewImagesOf(env, [r.id]))[r.id] || [] });
      }
      if (req.method === 'DELETE') {
        await env.DB.batch([env.DB.prepare('DELETE FROM review_images WHERE review_id = ?').bind(r.id), env.DB.prepare('DELETE FROM review_translations WHERE review_id = ?').bind(r.id), env.DB.prepare('DELETE FROM reviews WHERE id = ?').bind(r.id)]);
        return json(200, { ok: true });
      }
    }
    const aim = p.match(/^\/api\/admin\/reviews\/img\/(\d+)$/);
    if (aim && req.method === 'GET') {
      const row = await env.DB.prepare('SELECT mime, data FROM review_images WHERE id = ?').bind(Number(aim[1])).first();
      if (!row) return json(404, { error: 'Nicht gefunden.' });
      return imgResponse(row, 'private, no-store');
    }

    // Storno-Historie: archivierte Aufträge im Zeitraum (nach Kauftag wie die Statistik), mit Kontaktdaten bei Admin-Stornos
    if (p === '/api/admin/cancellations' && req.method === 'GET') {
      const from = url.searchParams.get('from') || '0000-01-01', to = url.searchParams.get('to') || '9999-12-31';
      // reason: 'storniert' (nur echte Stornos, Standard des Tabs), 'all' bzw. nichts = alle (Statistik-Dialog)
      const reason = url.searchParams.get('reason');
      const [cx, refs] = await Promise.all([
        env.DB.prepare('SELECT * FROM cancellations ORDER BY cancelled_at DESC').all(),
        env.DB.prepare("SELECT code, SUM(CASE WHEN status = 'erstattet' THEN amount_cents ELSE 0 END) AS done, SUM(CASE WHEN status = 'pending' THEN amount_cents ELSE 0 END) AS pend FROM refunds WHERE status IN ('pending', 'erstattet') GROUP BY code").all().catch(() => ({ results: [] })),
      ]);
      const refundedMap = {}, refundPendMap = {};
      for (const r of refs.results) { refundedMap[r.code] = (r.done || 0) / 100; refundPendMap[r.code] = (r.pend || 0) / 100; }
      return json(200, { cancellations: cx.results.filter((c) => {
        if (reason === 'storniert' && c.reason !== 'storniert') return false;
        const d = cancelBoughtDay(c); return d >= from && d <= to;
      }).slice(0, 500).map((c) => {
        let s = {};
        try { s = c.snapshot ? JSON.parse(c.snapshot) : {}; } catch { /* leer */ }
        return { code: c.code, date: c.date, hour: c.hour, name: c.name, service: svcName({ service: c.service, custom_title: s.custom_title }) || c.service, price: c.price, reason: c.reason,
          paid: c.paid_amount, online: c.online_amount, payStatus: c.payment_status, location: c.location, statusBefore: c.status_before, refunded: refundedMap[c.code] || 0, refundPending: refundPendMap[c.code] || 0,
          createdAt: c.created_at, cancelledAt: c.cancelled_at, email: s.email || null, phone: s.phone || null, note: s.note || null, adminNote: s.admin_note || null,
          vin: s.vin || null, address: s.street ? [s.street, [s.zip, s.city].filter(Boolean).join(' '), s.country].filter(Boolean).join(', ') : null };
      }) });
    }

    // Statistik: Aufträge (nach Kauftag) und Umsatz (nach Zahlungstag) im Zeitraum; from=auto: „Gesamt“
    if (p === '/api/admin/stats' && req.method === 'GET') {
      const from = url.searchParams.get('from') || '', to = url.searchParams.get('to') || '';
      const group = ['day', 'week', 'month'].includes(url.searchParams.get('group')) ? url.searchParams.get('group') : 'day';
      if (from !== 'auto') {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) return json(400, { error: 'Ungültiger Zeitraum.' });
        if ((ymdUTC(to) - ymdUTC(from)) / 86_400_000 > 3660) return json(400, { error: 'Zeitraum zu lang.' });
      }
      const [ledger, cx] = await Promise.all([paymentLedger(env), env.DB.prepare('SELECT date, created_at, reason, paid_amount FROM cancellations').all()]);
      return json(200, buildStats(ledger, cx.results, from, to, group, todayYMD()));
    }

    // Conversion-Trichter: anonyme Tageszähler (Termin ausgewählt, Daten eingegeben) + verbindliche Kundenbuchungen je Tag. Rein lesend.
    if (p === '/api/admin/funnel' && req.method === 'GET') return json(200, await funnelData(env.DB, todayYMD(), (iso) => berlinAt(iso)?.ymd || null));

    if (p === '/api/admin/export.csv' && req.method === 'GET') {
      // ?type=einnahmen (jede Zahlung eine Zeile, nach Zahlungsdatum) | buchungen (Standard, nach Termindatum); ?from=&to= (JJJJ-MM-TT, optional)
      const type = url.searchParams.get('type') === 'einnahmen' ? 'einnahmen' : 'buchungen';
      const from = url.searchParams.get('from') || '', to = url.searchParams.get('to') || '';
      const okDay = (d) => !d || (/^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)));
      if (!okDay(from) || !okDay(to) || (from && to && to < from)) return json(400, { error: 'Ungültiger Zeitraum.' });
      const span = from || to ? `${from || 'anfang'}_bis_${to || todayYMD()}` : `alle_${todayYMD()}`;
      const out = type === 'einnahmen' ? await incomeCsv(env, from, to) : await bookingsCsv(env, from, to);
      const res = file(out.csv, 'text/csv; charset=utf-8', `vectratech-${type}_${span}.csv`);
      res.headers.set('X-Export-Info', `${out.count};${out.sum.toFixed(2)}`); // Anzahl Zeilen; Summe (Einnahmen)
      return res;
    }

    if (p === '/api/admin/block' && req.method === 'POST') {
      let body;
      try { body = await readJson(req); } catch { return json(400, { error: 'Ungültige Anfrage.' }); }
      // Ganze Tage: alle freien Slots von "from" bis "to" (max. 92 Tage) blockieren
      if (body.allDay) {
        const from = str(body.from, 10), to = str(body.to, 10) || from;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || to < from) return json(400, { error: 'Ungültiger Zeitraum.' });
        let blocked = 0, days = 0;
        for (let d = from; d <= to && days < 92; d = addDays(d, 1), days++) {
          const day = await slotsFor(env, d, { ignoreHorizon: true });
          if (day.error || day.closed) continue;
          for (const s of day.slots) {
            if (s.status !== 'free') continue;
            try {
              await insertBooking(env, { code: randomCode(), date: d, hour: s.hour, name: 'Blockiert', email: '', note: str(body.reason, 200), status: 'blockiert' });
              blocked++;
            } catch { /* gerade gebucht – überspringen */ }
          }
        }
        return json(200, { blocked, days });
      }
      const date = str(body.date, 10);
      const hours = Array.isArray(body.hours) ? body.hours.map(Number).filter(Number.isInteger) : [];
      const day = await slotsFor(env, date, { ignoreHorizon: true });
      if (day.error) return json(400, day);
      if (day.closed) return json(400, { error: 'An diesem Tag ist ohnehin geschlossen.' });
      let blocked = 0;
      for (const h of hours) {
        const s = day.slots.find((x) => x.hour === h);
        if (!s || s.status !== 'free') continue;
        try {
          await insertBooking(env, { code: randomCode(), date, hour: h, name: 'Blockiert', email: '', note: str(body.reason, 200), status: 'blockiert' });
          blocked++;
        } catch { /* gerade gebucht – überspringen */ }
      }
      return json(200, { blocked });
    }

    if (p === '/api/admin/day' && req.method === 'GET') {
      const r = await slotsFor(env, url.searchParams.get('date'), { ignoreHorizon: true });
      if (url.searchParams.get('all') !== '1' || r.error) return json(r.error ? 400 : 200, r);
      // Admin-Verschieben: jede Stunde 6–23, auch außerhalb der Öffnungszeiten / im Vorlauf / an geschlossenen Tagen
      const date = r.date;
      const { results: rows } = await env.DB.prepare('SELECT hour, status FROM bookings WHERE date = ?').bind(date).all();
      const byHour = new Map(rows.map((x) => [x.hour, x.status]));
      const regular = new Set((r.slots || []).filter((x) => x.status === 'free').map((x) => x.hour));
      const slots = [];
      for (let h = 6; h <= 23; h++) {
        const st = byHour.get(h);
        const status = berlinEpoch(date, h) <= Date.now() ? 'past' : st === 'blockiert' ? 'blocked' : st ? 'booked' : regular.has(h) ? 'free' : 'extra';
        slots.push({ hour: h, status });
      }
      return json(200, { date, closed: Boolean(r.closed), all: true, slots });
    }

    // Auftrag abschließen (Status erledigt), optional Kartenzahlung vor Ort vermerken und Bestätigung an den Kunden
    const cm = p.match(/^\/api\/admin\/bookings\/([A-F0-9]{8})\/complete$/);
    if (cm && req.method === 'POST') {
      const b = await byCode(env, cm[1]);
      if (!b || b.status === 'blockiert') return json(404, { error: 'Buchung nicht gefunden.' });
      if (b.status === 'anfrage') return json(400, { error: 'Das ist noch eine Anfrage – bitte erst freigeben.' });
      if (b.status === 'reserviert') return json(400, { error: 'Die Zahlung dieser Reservierung ist noch offen.' });
      if (b.parked_at) return json(400, { error: 'Dieser Termin ist zum Verschieben geparkt – bitte erst ein neues Datum setzen (⇄) oder reaktivieren (↩).' });
      let body;
      try { body = await readJson(req); } catch { return json(400, { error: 'Ungültige Anfrage.' }); }
      const nb = { ...b, status: 'erledigt' };
      if (body.paidOnSite && b.payment_status !== 'bezahlt') { nb.payment_status = 'bezahlt'; nb.paid_at = new Date().toISOString(); nb.onsite_amount = openOnSite(b, await restLinkedOf(env, b.code)); }
      await env.DB.prepare('UPDATE bookings SET status = ?, payment_status = ?, paid_at = ?, onsite_amount = ? WHERE code = ?')
        .bind('erledigt', nb.payment_status || null, nb.paid_at || null, nb.onsite_amount ?? null, b.code).run();
      let mailed = false;
      if (body.notify && b.email && mailEnabled(env)) mailed = (await notifyCompleted(env, nb)).ok;
      const note = await addAdminLog(env, nb, '✓ Auftrag abgeschlossen' + (nb.payment_status === 'bezahlt' && b.payment_status !== 'bezahlt' ? (b.payment_status === 'angezahlt' ? `, Restzahlung ${euro(restDue(b))} vor Ort erhalten` : ', Kartenzahlung vor Ort erhalten') : '') + (mailed ? ', Bestätigung per Mail gesendet' : body.notify ? ', Bestätigungsmail FEHLGESCHLAGEN' : ''));
      let lc = null;
      if (nb.payment_status === 'bezahlt' && lcEligible(nb) && !nb.lc_approved_at) lc = await lcApprove(env, { ...nb, admin_note: note }, 'Zahlung vor Ort');
      const after = await byCode(env, b.code);
      return json(200, { ok: true, mailed, lc, booking: { ...nb, admin_note: after?.admin_note ?? note, lc_approved_at: after?.lc_approved_at || null, ...(await lcInfo(env, after || nb)) } });
    }

    // Vor Ort per SumUp-App (Tap to Pay) kassiert: die App ruft die Admin-Seite mit smp-tx-code zurück.
    // Wir glauben dem Rückruf nicht, sondern fragen die Transaktion bei SumUp nach (Status + Betrag).
    const tm = p.match(/^\/api\/admin\/bookings\/([A-F0-9]{8})\/tap-paid$/);
    if (tm && req.method === 'POST') {
      const b = await byCode(env, tm[1]);
      if (!b || b.status === 'blockiert') return json(404, { error: 'Buchung nicht gefunden.' });
      let body;
      try { body = await readJson(req); } catch { return json(400, { error: 'Ungültige Anfrage.' }); }
      const tx = str(body.txCode, 64);
      if (!/^[A-Z0-9]{4,64}$/i.test(tx)) return json(400, { error: 'Ungültiger Transaktionscode.' });
      if (b.status === 'anfrage') return json(400, { error: 'Das ist noch eine Anfrage – bitte erst freigeben.' });
      if (b.payment_status === 'bezahlt') return json(200, { ok: true, already: true, booking: b });
      const due = openOnSite(b, await restLinkedOf(env, b.code));
      let checked = false;
      if (sumupEnabled(env)) {
        const r = await sumup(env, `/me/transactions?transaction_code=${encodeURIComponent(tx)}`);
        const t = r.ok ? await r.json().catch(() => null) : null;
        if (!t) return json(502, { error: `SumUp kennt die Transaktion ${tx} nicht (${r.status}). Bitte im SumUp-Konto prüfen.` });
        if (t.status !== 'SUCCESSFUL') return json(400, { error: `Zahlung bei SumUp nicht erfolgreich (Status ${t.status}).` });
        if (Number(t.amount) + 0.005 < due) return json(400, { error: `SumUp meldet nur ${t.amount} €, offen sind ${due} €.` });
        if (t.foreign_transaction_id && !String(t.foreign_transaction_id).startsWith(b.code))
          return json(400, { error: 'Diese Transaktion gehört zu einem anderen Auftrag.' });
        checked = true;
      }
      const nb = { ...b, payment_status: 'bezahlt', paid_at: new Date().toISOString() };
      await env.DB.prepare('UPDATE bookings SET payment_status = ?, paid_at = ?, onsite_amount = ?, onsite_tx = ? WHERE code = ?')
        .bind('bezahlt', nb.paid_at, due, tx, b.code).run();
      const note = await addAdminLog(env, nb, `💳 ${b.payment_status === 'angezahlt' ? 'Restzahlung' : 'Zahlung'} ${euro(due)} vor Ort per SumUp erhalten (TX ${tx}${checked ? '' : ', nicht geprüft – SUMUP_API_KEY fehlt'})`);
      let lc = null;
      if (lcEligible(nb) && !nb.lc_approved_at) lc = await lcApprove(env, { ...nb, admin_note: note }, 'Zahlung vor Ort');
      const after = await byCode(env, b.code);
      return json(200, { ok: true, checked, lc, booking: { ...after, serviceLabel: svcName(after), price: bookingPrice(after), openDue: 0, onlinePaid: onlinePaid(after), onlineProvider: after.checkout_id ? providerName(after.checkout_id) : null, ...(await lcInfo(env, after)) } });
    }

    // Termin durch den Admin verschieben (auch kurzfristig), optional mit Mail an den Kunden
    const vm = p.match(/^\/api\/admin\/bookings\/([A-F0-9]{8})\/move$/);
    if (vm && req.method === 'POST') {
      const b = await byCode(env, vm[1]);
      if (!b || b.status === 'blockiert') return json(404, { error: 'Buchung nicht gefunden.' });
      let body;
      try { body = await readJson(req); } catch { return json(400, { error: 'Ungültige Anfrage.' }); }
      const date = str(body.date, 10), hour = Number(body.hour);
      if (!Number.isInteger(hour)) return json(400, { error: 'Ungültige Uhrzeit.' });
      if (date === b.date && hour === b.hour) return json(400, { error: 'Das ist bereits der aktuelle Termin.' });
      // Admin darf auch außerhalb der Öffnungszeiten, im Vorlauf und an geschlossenen Tagen verschieben
      if (hour < 0 || hour > 23) return json(400, { error: 'Ungültige Uhrzeit.' });
      const day = dayInfo(date, { ignoreHorizon: true });
      if (day.error) return json(400, day);
      if (berlinEpoch(date, hour) <= Date.now()) return json(400, { error: 'Dieser Zeitpunkt liegt in der Vergangenheit.' });
      const there = await env.DB.prepare('SELECT code, status FROM bookings WHERE date = ? AND hour = ?').bind(date, hour).first();
      if (there && there.status !== 'blockiert') return json(409, { error: 'Dieser Slot ist schon belegt.' });
      let lifted = false;
      if (there) { await env.DB.prepare("DELETE FROM bookings WHERE code = ? AND status = 'blockiert'").bind(there.code).run(); lifted = true; }
      let res;
      try {
        res = await env.DB.prepare('UPDATE bookings SET date = ?, hour = ?, reschedules = reschedules + 1, reminder_sent = NULL, parked_at = NULL, parked_slot = NULL WHERE code = ? AND date = ? AND hour = ?')
          .bind(date, hour, b.code, b.date, b.hour).run();
      } catch (e) {
        if (String(e.message).includes('UNIQUE')) return json(409, { error: 'Dieser Slot ist schon belegt.' });
        throw e;
      }
      if (!res.meta?.changes) return json(409, { error: 'Der Termin wurde gerade geändert – bitte neu laden.' });
      const nb = { ...b, date, hour, reschedules: (b.reschedules || 0) + 1, reminder_sent: null, parked_at: null, parked_slot: null };
      let mailed = false;
      if (body.notify && b.email && mailEnabled(env)) mailed = (await notifyMovedByAdmin(env, b, nb, url.origin, String(body.reason || '').replace(/\r\n/g, '\n').trim().slice(0, 1000))).ok;
      const note = await addAdminLog(env, nb, `⇄ Verschoben von ${fmtDE(slotOf(b).date)} ${pad(slotOf(b).hour)}:00 auf ${fmtDE(date)} ${pad(hour)}:00` + (lifted ? ' (Sperre dort aufgehoben)' : '') + (mailed ? ', Kunde per Mail informiert' : body.notify ? ', Mail an Kunden FEHLGESCHLAGEN' : ''));
      return json(200, { ok: true, mailed, booking: { ...nb, admin_note: note, serviceLabel: svcName(nb), price: bookingPrice(nb) } });
    }

    // ── Termin „zu verschieben“ parken (kein neues Datum): aus der Übersicht nehmen, optional den Slot sofort freigeben ──
    const pkm = p.match(/^\/api\/admin\/bookings\/([A-F0-9]{8})\/park$/);
    if (pkm && req.method === 'POST') {
      const b = await byCode(env, pkm[1]);
      if (!b) return json(404, { error: 'Buchung nicht gefunden.' });
      if (b.parked_at) return json(400, { error: 'Dieser Termin ist bereits geparkt.' });
      if (b.status !== 'offen') return json(400, { error: 'Nur bestätigte Termine (Status „offen“) lassen sich parken.' });
      let body; try { body = await readJson(req); } catch { body = {}; }
      const free = body.free === true, now = new Date().toISOString(), slot = `${b.date} ${b.hour}`;
      // Slot freigeben: Platzhalter-Stunde = -id (global eindeutig → nie eine neue UNIQUE(date,hour)-Kollision, negativ →
      // trifft keinen echten 0–23-Slot); der echte Termin steht in parked_slot. Slot halten: date/hour bleiben, Slot belegt.
      const res = free
        ? await env.DB.prepare("UPDATE bookings SET parked_at = ?, parked_slot = ?, hour = ? WHERE code = ? AND parked_at IS NULL AND status = 'offen' AND date = ? AND hour = ?").bind(now, slot, -b.id, b.code, b.date, b.hour).run()
        : await env.DB.prepare("UPDATE bookings SET parked_at = ? WHERE code = ? AND parked_at IS NULL AND status = 'offen' AND date = ? AND hour = ?").bind(now, b.code, b.date, b.hour).run();
      if (!res.meta?.changes) return json(409, { error: 'Der Termin wurde gerade geändert – bitte neu laden.' });
      const nb = { ...b, parked_at: now, ...(free ? { parked_slot: slot, hour: -b.id } : {}) };
      const note = await addAdminLog(env, nb, `⏸ Zu verschieben geparkt (${free ? 'Slot freigegeben' : 'Slot bleibt reserviert'})`);
      return json(200, { ok: true, booking: { ...nb, admin_note: note, serviceLabel: svcName(nb), price: bookingPrice(nb), parked: true, parkedFree: free, ...slotOf(nb) } });
    }
    // ── Geparkten Termin reaktivieren: auf den Original-Slot zurück (falls noch frei und nicht vergangen) ──
    const upm = p.match(/^\/api\/admin\/bookings\/([A-F0-9]{8})\/unpark$/);
    if (upm && req.method === 'POST') {
      const b = await byCode(env, upm[1]);
      if (!b) return json(404, { error: 'Buchung nicht gefunden.' });
      if (!b.parked_at) return json(400, { error: 'Dieser Termin ist nicht geparkt.' });
      if (!b.parked_slot) { // Slot war reserviert geblieben: einfach entparken
        const r = await env.DB.prepare('UPDATE bookings SET parked_at = NULL WHERE code = ? AND parked_at IS NOT NULL').bind(b.code).run();
        if (!r.meta?.changes) return json(409, { error: 'Der Termin wurde gerade geändert – bitte neu laden.' });
        const nb = { ...b, parked_at: null };
        const note = await addAdminLog(env, nb, '↩ Reaktiviert (Slot war reserviert)');
        return json(200, { ok: true, booking: { ...nb, admin_note: note, serviceLabel: svcName(nb), price: bookingPrice(nb) } });
      }
      const [od, ohRaw] = String(b.parked_slot).split(' '), oh = Number(ohRaw);
      if (!parseYMD(od) || !Number.isInteger(oh)) return json(400, { error: 'Der ursprüngliche Termin ist unklar – bitte stattdessen ein neues Datum setzen (⇄).' });
      if (berlinEpoch(od, oh) <= Date.now()) return json(409, { error: 'Der ursprüngliche Termin liegt in der Vergangenheit – bitte ein neues Datum setzen (⇄).' });
      const there = await env.DB.prepare('SELECT code, status FROM bookings WHERE date = ? AND hour = ?').bind(od, oh).first();
      if (there && there.status !== 'blockiert') return json(409, { error: 'Der ursprüngliche Slot ist inzwischen belegt – bitte ein neues Datum setzen (⇄).' });
      if (there) await env.DB.prepare("DELETE FROM bookings WHERE code = ? AND status = 'blockiert'").bind(there.code).run();
      let r;
      try {
        r = await env.DB.prepare('UPDATE bookings SET date = ?, hour = ?, parked_at = NULL, parked_slot = NULL WHERE code = ? AND parked_at IS NOT NULL').bind(od, oh, b.code).run();
      } catch (e) {
        if (String(e.message).includes('UNIQUE')) return json(409, { error: 'Der ursprüngliche Slot ist inzwischen belegt – bitte ein neues Datum setzen (⇄).' });
        throw e;
      }
      if (!r.meta?.changes) return json(409, { error: 'Der Termin wurde gerade geändert – bitte neu laden.' });
      const nb = { ...b, date: od, hour: oh, parked_at: null, parked_slot: null };
      const note = await addAdminLog(env, nb, '↩ Reaktiviert auf Original-Slot');
      return json(200, { ok: true, booking: { ...nb, admin_note: note, serviceLabel: svcName(nb), price: bookingPrice(nb) } });
    }

    // ── Rückerstattung: erstattbare Zahlungsquellen anzeigen ──
    const rim = p.match(/^\/api\/admin\/bookings\/([A-F0-9]{8})\/refund-info$/);
    if (rim && req.method === 'GET') {
      const info = await refundSources(env, rim[1]);
      if (!info.found) return json(404, { error: 'Buchung oder Storno nicht gefunden.' });
      return json(200, { where: info.where, sources: info.sources.map((s) => ({
        key: s.key, source: s.source, provider: s.provider, hasRef: Boolean(s.ref), manual: Boolean(s.manual),
        captured: Math.round(s.share_cents) / 100, refunded: Math.round(s.refunded_cents) / 100, refundable: Math.round(s.refundable_cents) / 100, error: s.error || null })) });
    }
    // ── Rückerstattung auslösen (write-ahead: pending + Deckel, dann Anbieter, dann finalisieren) ──
    const rpm = p.match(/^\/api\/admin\/bookings\/([A-F0-9]{8})\/refund$/);
    if (rpm && req.method === 'POST') {
      const code = rpm[1];
      let body; try { body = await readJson(req); } catch { return json(400, { error: 'Ungültige Anfrage.' }); }
      const info = await refundSources(env, code);
      if (!info.found) return json(404, { error: 'Buchung oder Storno nicht gefunden.' });
      const src = info.sources.find((s) => s.key === body.source);
      if (!src) return json(400, { error: 'Diese Zahlungsquelle gibt es nicht.' });
      if (src.source !== 'manuell' && !src.ref) return json(409, { error: src.error || 'Die Zahlung ist beim Anbieter nicht prüfbar – bitte im Dashboard erstatten.' });
      const amountCents = parseAmountCents(body.amount);
      if (!amountCents) return json(400, { error: 'Bitte einen gültigen Betrag eingeben.' });
      if (amountCents > src.refundable_cents) return json(400, { error: `Höchstens ${euro(src.refundable_cents / 100)} erstattbar.` });
      if (src.info) return json(409, { error: src.error || 'Diese Zahlung ist hier nicht erstattbar.' });
      const now = new Date().toISOString();
      // Write-ahead mit ZWEI atomaren Deckeln je source_ref: (1) über alle Codes gegen den eingezogenen Betrag der Zahlung
      // (Gruppen-Checkouts teilen sich eine Zahlung), (2) nur für diesen Code gegen den Anteil dieser Buchung – schließt die
      // nebenläufige Doppel-Erstattung einer einzelnen Buchung (zwei Geräte), weil der zweite INSERT den Code-Deckel reißt.
      let rowId;
      try {
        const ins = await env.DB.prepare(
          'INSERT INTO refunds (code, source, source_ref, provider, amount_cents, currency, status, reason, created_at) ' +
          "SELECT ?, ?, ?, ?, ?, 'EUR', 'pending', ?, ? " +
          "WHERE ? + (SELECT COALESCE(SUM(amount_cents), 0) FROM refunds WHERE source_ref = ? AND status IN ('pending', 'erstattet')) <= ? " +
          "AND ? + (SELECT COALESCE(SUM(amount_cents), 0) FROM refunds WHERE source_ref = ? AND code = ? AND status IN ('pending', 'erstattet')) <= ?")
          .bind(code, src.source, src.ref, src.provider, amountCents, str(body.reason, 500) || null, now,
            amountCents, src.ref, src.captured_cents,
            amountCents, src.ref, code, src.share_cents).run();
        if (!ins.meta?.changes) return json(409, { error: 'Der erstattbare Betrag ist schon ausgeschöpft – bitte neu laden.' });
        rowId = ins.meta.last_row_id;
      } catch { return json(500, { error: 'Rückerstattung konnte nicht vorgemerkt werden – bitte neu laden und erneut versuchen.' }); }
      let result;
      if (src.source === 'manuell') result = { ok: true, providerRefundId: null, manual: true };
      else if (src.source === 'stripe') result = await stripePerformRefund((pa, pr, hd) => stripe(env, pa, pr, hd), { paymentIntent: src.ref, amountCents, idemKey: `refund-${rowId}` });
      else result = await sumupPerformRefund((pa, init) => sumup(env, pa, init), { txnId: src.ref, amountCents });
      const fin = new Date().toISOString();
      try {
        if (result.ok) await env.DB.prepare("UPDATE refunds SET status = 'erstattet', provider_refund_id = ?, updated_at = ? WHERE id = ?").bind(result.providerRefundId || null, fin, rowId).run();
        else if (result.retry) await env.DB.prepare('UPDATE refunds SET updated_at = ? WHERE id = ?').bind(fin, rowId).run();
        else await env.DB.prepare("UPDATE refunds SET status = 'fehlgeschlagen', updated_at = ? WHERE id = ?").bind(fin, rowId).run();
      } catch { /* Finalisierung fehlgeschlagen: Zeile bleibt 'pending' und hält den Deckel – im Dashboard prüfen */ }
      if (info.where === 'booking') { const bk = await byCode(env, code);
        if (bk) await addAdminLog(env, bk, `💶 Erstattung ${euro(amountCents / 100)} (${src.provider}) ${result.ok ? (src.source === 'manuell' ? 'vermerkt' : 'ausgelöst') : result.retry ? 'unklar – im Dashboard prüfen' : 'FEHLGESCHLAGEN'}${result.error ? ': ' + String(result.error).slice(0, 200) : ''}`); }
      const tot = await env.DB.prepare("SELECT COALESCE(SUM(CASE WHEN status = 'erstattet' THEN amount_cents ELSE 0 END), 0) AS done, COALESCE(SUM(CASE WHEN status = 'pending' THEN amount_cents ELSE 0 END), 0) AS pend FROM refunds WHERE code = ?").bind(code).first();
      const refunded = (tot?.done || 0) / 100, refundPending = (tot?.pend || 0) / 100;
      if (result.ok) return json(200, { ok: true, status: src.source === 'manuell' ? 'vermerkt' : 'erstattet', manual: Boolean(result.manual), providerRefundId: result.providerRefundId || null, refunded, refundPending });
      if (result.retry) return json(200, { ok: false, pending: true, error: 'Erstattung ausgelöst, aber die Antwort war unklar – bitte im Anbieter-Dashboard prüfen, ob sie durchlief, bevor du es erneut versuchst.', refunded, refundPending });
      return json(400, { ok: false, error: result.error || 'Erstattung fehlgeschlagen.', refunded, refundPending });
    }

    // Web-Push: Gerät an-/abmelden, Testnachricht
    if (p === '/api/admin/push/key' && req.method === 'GET') return json(200, { key: pushEnabled(env) ? env.VAPID_PUBLIC_KEY : null });
    if (p === '/api/admin/push/subscribe' && req.method === 'POST') {
      if (!pushEnabled(env)) return json(503, { error: 'Push ist auf dem Server noch nicht eingerichtet.' });
      let body;
      try { body = await readJson(req); } catch { return json(400, { error: 'Ungültige Anfrage.' }); }
      const ep = str(body.endpoint, 1000), k = body.keys || {};
      if (!/^https:\/\//.test(ep) || !k.p256dh || !k.auth) return json(400, { error: 'Ungültige Anmeldung.' });
      await env.DB.prepare('INSERT INTO push_subs (endpoint, p256dh, auth, label, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth')
        .bind(ep, str(k.p256dh, 200), str(k.auth, 100), str(body.label, 80) || null, new Date().toISOString()).run();
      await pushOwner(env, { title: '🔔 Benachrichtigungen aktiv', body: 'Du bekommst jetzt neue Buchungen und Kundenantworten aufs Gerät.', tag: 'welcome' });
      return json(200, { ok: true });
    }
    if (p === '/api/admin/push/unsubscribe' && req.method === 'POST') {
      let body;
      try { body = await readJson(req); } catch { return json(400, { error: 'Ungültige Anfrage.' }); }
      await env.DB.prepare('DELETE FROM push_subs WHERE endpoint = ?').bind(str(body.endpoint, 1000)).run();
      return json(200, { ok: true });
    }

    // Anhang einer eingegangenen Mail abrufen
    const atm = p.match(/^\/api\/admin\/messages\/(\d+)\/attachments\/([0-9a-f-]{36})$/);
    if (atm && req.method === 'GET') {
      const msg = await env.DB.prepare('SELECT resend_id, attachments FROM messages WHERE id = ?').bind(Number(atm[1])).first();
      if (!msg?.resend_id) return json(404, { error: 'Nachricht nicht gefunden.' });
      let list;
      try { list = await receivedAttachments(env, msg.resend_id); } catch (e) { return json(502, { error: 'Anhang bei Resend nicht abrufbar.' }); }
      const a = list.find((x) => x.id === atm[2]);
      if (!a?.download_url) return json(404, { error: 'Anhang nicht gefunden.' });
      const f = await fetch(a.download_url);
      if (!f.ok) return json(502, { error: 'Anhang konnte nicht geladen werden.' });
      const name = String(a.filename || 'anhang').replace(/[^\w.\- ]+/g, '_');
      return new Response(f.body, { headers: { 'Content-Type': a.content_type || 'application/octet-stream',
        'Content-Disposition': 'inline; filename="' + name + '"', 'Cache-Control': 'private, max-age=600', 'X-Content-Type-Options': 'nosniff' } });
    }

    // LiveCockpit-Generator: FIN -> Freigabecode + MGU-Store-Link, optional direkt freischalten
    // Alle aktuell freigeschalteten Fahrzeuge (öffentliche Liste im livecockpit-Repo) mit FIN, soweit bekannt
    if (p === '/api/admin/livecockpit/unlocked' && req.method === 'GET') {
      const res = await fetch('https://raw.githubusercontent.com/' + LC_REPO + '/main/allowlist/vehicles.json?t=' + Date.now(), { headers: { 'User-Agent': 'vectratech-termine' } }).catch(() => null);
      const list = res && res.ok ? await res.json().catch(() => null) : null;
      if (!list || !Array.isArray(list.vehicles)) return json(502, { error: 'Freigabeliste von GitHub nicht abrufbar.' });
      const known = {};
      const { results: bs } = await env.DB.prepare("SELECT code, name, vin, date, service FROM bookings WHERE vin IS NOT NULL AND vin != '' AND status != 'blockiert'").all();
      for (const b of bs) { if (!VIN_RE.test(b.vin)) continue; const c = await lcCode(b.vin); (known[c] ||= { vin: b.vin, bookings: [] }).bookings.push({ code: b.code, name: b.name, date: b.date, service: svcName(b) }); }
      try { for (const x of (await env.DB.prepare('SELECT code, vin, note FROM lc_vins').all()).results) (known[x.code] ||= { vin: x.vin, bookings: [] }).note = x.note; } catch { /* Tabelle fehlt noch */ }
      const vehicles = list.vehicles.map((v) => ({ code: lcFormat(v.code), label: v.label || '', added: v.added || '', channel: v.channel || '', ...(known[v.code] || {}) }))
        .sort((a, b) => String(b.added).localeCompare(String(a.added)));
      return json(200, { vehicles, seq: list.seq || null });
    }
    // FIN zu einem freigeschalteten Code nachtragen (nur wenn sie zum Code passt)
    if (p === '/api/admin/livecockpit/unlocked' && req.method === 'POST') {
      let body;
      try { body = await readJson(req); } catch { return json(400, { error: 'Ungültige Anfrage.' }); }
      const vin = str(body.vin, 30).toUpperCase().replace(/[\s-]/g, ''), code = str(body.code, 20).toUpperCase().replace(/-/g, '');
      if (!VIN_RE.test(vin)) return json(400, { error: 'Bitte eine gültige FIN eingeben (17 Zeichen, ohne I, O, Q).' });
      if ((await lcCode(vin)) !== code) return json(400, { error: 'Diese FIN gehört nicht zu diesem Freischalt-Code.' });
      await env.DB.prepare('INSERT OR REPLACE INTO lc_vins (code, vin, note, created_at) VALUES (?, ?, ?, ?)').bind(code, vin, str(body.note, 40) || null, new Date().toISOString()).run();
      return json(200, { ok: true });
    }
    if (p === '/api/admin/livecockpit/generate' && req.method === 'POST') {
      let body;
      try { body = await readJson(req); } catch { return json(400, { error: 'Ungültige Anfrage.' }); }
      const vin = str(body.vin, 30).toUpperCase().replace(/[\s-]/g, '');
      if (!VIN_RE.test(vin)) return json(400, { error: 'Bitte eine gültige FIN eingeben (17 Zeichen, ohne I, O, Q).' });
      const code = await lcCode(vin);
      const out = { lcCode: lcFormat(code), lcUrl: await lcCatalogUrl(env, code), lcReady: Boolean(env.GH_GATE_TOKEN) };
      if (body.approve) {
        if (!env.GH_GATE_TOKEN) return json(503, { error: 'GitHub-Token (GH_GATE_TOKEN) ist nicht eingerichtet.' });
        // Bezeichnung ist öffentlich: nur Datum + Freitext ohne FIN/Namen
        const label = ('Manuell ' + new Date().toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin' }) + (body.label ? ' ' + str(body.label, 20) : '')).replace(/[A-HJ-NPR-Z0-9]{17}/gi, '');
        const r = await lcDispatch(env, code, label);
        if (!r.ok) return json(502, { error: 'GitHub ' + r.status + ': ' + (await r.text()).slice(0, 160) });
        out.approved = true;
        // FIN nur intern merken (für die Liste „Freigeschaltete VINs“)
        await env.DB.prepare('INSERT OR REPLACE INTO lc_vins (code, vin, note, created_at) VALUES (?, ?, ?, ?)').bind(code, vin, str(body.label, 40) || null, new Date().toISOString()).run().catch(() => {});
      }
      return json(200, out);
    }

    // LiveCockpit manuell freischalten
    const lm = p.match(/^\/api\/admin\/bookings\/([A-F0-9]{8})\/livecockpit$/);
    if (lm && req.method === 'POST') {
      const b = await byCode(env, lm[1]);
      if (!lcEligible(b)) return json(400, { error: 'Diese Buchung hat keine FIN für LiveCockpit.' });
      if (b.lc_approved_at) return json(200, { ok: true, already: true, ...(await lcInfo(env, b)) });
      const r = await lcApprove(env, b, 'manuell im Admin');
      if (!r.ok) return json(502, { error: r.error || 'Freischaltung fehlgeschlagen.' });
      const after = await byCode(env, b.code);
      return json(200, { ok: true, adminNote: after.admin_note, ...(await lcInfo(env, after)) });
    }

    // Mailverlauf einer Buchung (markiert Antworten als gelesen)
    const hm = p.match(/^\/api\/admin\/bookings\/([A-F0-9]{8})\/messages$/);
    if (hm && req.method === 'GET') {
      const { results } = await env.DB.prepare('SELECT id, direction, from_addr, to_addr, subject, body, created_at, read_at, attachments FROM messages WHERE booking_code = ? ORDER BY created_at, id').bind(hm[1]).all();
      for (const m of results) { try { m.attachments = m.attachments ? JSON.parse(m.attachments) : []; } catch { m.attachments = []; } }
      await env.DB.prepare("UPDATE messages SET read_at = ? WHERE booking_code = ? AND direction = 'in' AND read_at IS NULL").bind(new Date().toISOString(), hm[1]).run();
      return json(200, { messages: results, replyEnabled: Boolean(env.REPLY_DOMAIN) });
    }

    // Freie Nachricht an den Kunden einer Buchung
    const mm = p.match(/^\/api\/admin\/bookings\/([A-F0-9]{8})\/message$/);
    if (mm && req.method === 'POST') {
      const b = await byCode(env, mm[1]);
      if (!b || !b.email) return json(404, { error: 'Buchung nicht gefunden.' });
      if (!mailEnabled(env)) return json(503, { error: 'Mailversand ist nicht eingerichtet.' });
      if (await limited(env, 'adminmsg', 30, 3_600_000)) return json(429, { error: 'Zu viele Nachrichten – bitte später erneut.' });
      let body;
      try { body = await readJson(req); } catch { return json(400, { error: 'Ungültige Anfrage.' }); }
      const subject = str(body.subject, 200), text = String(body.text || '').replace(/\r\n/g, '\n').trim().slice(0, 5000);
      if (!subject || text.length < 5) return json(400, { error: 'Betreff und Text dürfen nicht leer sein.' });
      const r = await sendOne(env, customerMail(env, b, { subject, text }));
      if (!r.ok) return json(502, { error: 'Mail konnte nicht gesendet werden.' });
      const stamp = new Date().toLocaleString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
      const log = '✉ ' + stamp + ' Mail gesendet: ' + subject;
      const note = [b.admin_note, log].filter(Boolean).join('\n').slice(-1000);
      await env.DB.prepare('UPDATE bookings SET admin_note = ? WHERE code = ?').bind(note, b.code).run();
      return json(200, { ok: true, adminNote: note });
    }

    const locm = p.match(/^\/api\/admin\/bookings\/([A-F0-9]{8})\/location$/);
    if (locm && req.method === 'POST') {
      const b = await byCode(env, locm[1]);
      if (!b || b.status === 'blockiert') return json(404, { error: 'Buchung nicht gefunden.' });
      if (b.status === 'erledigt') return json(400, { error: 'Der Auftrag ist schon abgeschlossen.' });
      let body;
      try { body = await readJson(req); } catch { return json(400, { error: 'Ungültige Anfrage.' }); }
      if (!['remote', 'vorort'].includes(body.to)) return json(400, { error: 'Bitte remote oder vor Ort wählen.' });
      // Anfrage: nur Ort + Zahlart ändern, Status bleibt (Freigabe entscheidet dann über die Bezahlung); keine Mail vor der Freigabe
      const r = await switchLocation(env, ctx, b, body.to, { notify: body.notify === true && b.status !== 'anfrage', onsitePay: body.onsitePay }, url.origin);
      if (r.error) return json(400, { error: r.error });
      const nb = r.booking || {};
      return json(200, { ok: true, mailed: r.mailed, restUrl: r.restUrl, booking: { code: nb.code, status: nb.status, location: nb.location, pay_method: nb.pay_method, payment_status: nb.payment_status, admin_note: nb.admin_note, checkout_id: nb.checkout_id } });
    }
    // Von Hand als bezahlt markieren (Überweisung, bar, sonstiges) – ohne den Auftrag abzuschließen
    const mpd = p.match(/^\/api\/admin\/bookings\/([A-F0-9]{8})\/mark-paid$/);
    if (mpd && req.method === 'POST') {
      let b = await byCode(env, mpd[1]);
      if (!b || b.status === 'blockiert') return json(404, { error: 'Buchung nicht gefunden.' });
      if (b.status === 'anfrage') return json(400, { error: 'Das ist noch eine Anfrage – bitte erst freigeben.' });
      let body;
      try { body = await readJson(req); } catch { return json(400, { error: 'Ungültige Anfrage.' }); }
      const via = Object.hasOwn(MANUAL_VIA, body.via) ? body.via : null;
      if (!via) return json(400, { error: 'Bitte den Zahlungsweg wählen.' });
      if (b.checkout_id && !isSettled(b) && payEnabled(env)) b = (await markPaidIfPaid(env, ctx, b.checkout_id, url.origin, b.code)) || b; // vielleicht gerade online bezahlt
      if (b.payment_status === 'bezahlt') return json(409, { error: 'Die Buchung ist schon bezahlt – bitte neu laden.' });
      // Angezahlt: offene Rest-Links zurückziehen, sonst könnte der Kunde doppelt zahlen
      if (b.payment_status === 'angezahlt') await env.DB.prepare("UPDATE extra_payments SET status = 'storniert' WHERE booking_code = ? AND title = ? AND status = 'offen'").bind(b.code, REST_TITLE).run();
      const amount = openOnSite(b, b.payment_status === 'angezahlt' ? await restLinkedOf(env, b.code) : 0);
      const now = new Date().toISOString();
      const upd = { payment_status: 'bezahlt', paid_at: now, manual_via: via, ...(b.status === 'reserviert' ? { status: 'offen' } : {}) };
      // Unbezahlt mit offenem Checkout: schließen (sonst doppelte Zahlung möglich); bei Anzahlung bleibt der Checkout als Beleg
      if (!isSettled(b) && b.checkout_id) { if (isStripeId(b.checkout_id)) await stripeExpire(env, b.checkout_id).catch(() => {}); upd.checkout_id = null; await clearGroupCheckout(env, b); }
      const keys = Object.keys(upd);
      const res = await env.DB.prepare(`UPDATE bookings SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE code = ? AND (payment_status IS NULL OR payment_status != 'bezahlt')`)
        .bind(...keys.map((k) => upd[k]), b.code).run();
      if (!res.meta?.changes) return json(409, { error: 'Die Buchung wurde gerade geändert – bitte neu laden.' });
      const nb = { ...b, ...upd };
      const remark = str(body.note, 200);
      let mailed = false;
      if (body.notify && nb.email && mailEnabled(env)) {
        mailed = (await sendOne(env, customerMail(env, nb, bilingual(nb, (L) => mailText(L, 'subjBooked'),
          (L) => `${greet(nb, L)}\n\n${mailText(L, 'introBooked')}\n\n${customerDetails(env, nb, url.origin, L)}\n\n${bye(L)}`)))).ok;
      }
      const note = await addAdminLog(env, nb, `💶 Als bezahlt markiert: ${euro(amount)} per ${MANUAL_VIA[via]}${b.payment_status === 'angezahlt' ? ' (Rest nach Anzahlung)' : ''}`
        + (b.status === 'reserviert' ? ', Reservierung fest übernommen' : '') + (remark ? ` – ${remark}` : '') + (mailed ? ', Bestätigung per Mail gesendet' : body.notify ? ', Mail FEHLGESCHLAGEN' : ''));
      let lc = null;
      if (lcEligible(nb) && !nb.lc_approved_at) lc = await lcApprove(env, { ...nb, admin_note: note }, MANUAL_VIA[via]);
      const after = await byCode(env, b.code);
      return json(200, { ok: true, mailed, lc, amount, booking: { code: nb.code, status: nb.status, payment_status: 'bezahlt', manual_via: via, checkout_id: after?.checkout_id ?? null,
        admin_note: after?.admin_note ?? note, lc_approved_at: after?.lc_approved_at || null } });
    }
    // Gutschein nachträglich eintragen oder entfernen ({ code: '' }) – nur solange nichts bezahlt ist
    const cpb = p.match(/^\/api\/admin\/bookings\/([A-F0-9]{8})\/coupon$/);
    if (cpb && req.method === 'POST') {
      let b = await byCode(env, cpb[1]);
      if (!b || b.status === 'blockiert') return json(404, { error: 'Buchung nicht gefunden.' });
      let body;
      try { body = await readJson(req); } catch { return json(400, { error: 'Ungültige Anfrage.' }); }
      if (b.checkout_id && !isSettled(b) && payEnabled(env)) b = (await markPaidIfPaid(env, ctx, b.checkout_id, url.origin, b.code)) || b; // vielleicht gerade bezahlt
      if (isSettled(b)) return json(400, { error: 'Die Buchung ist schon (an)bezahlt – ein Gutschein geht nur bei unbezahlten Buchungen.' });
      const code = normCoupon(body.code), before = bookingPrice(b);
      let upd, text;
      if (!code) {
        if (!b.coupon) return json(400, { error: 'Bei dieser Buchung ist kein Gutschein eingetragen.' });
        upd = { coupon: null, coupon_discount: null, coupon_service: null };
        text = `🎟 Gutschein ${b.coupon} entfernt`;
      } else {
        if (code === b.coupon && bookingDiscount(b)) return json(400, { error: `Gutschein ${code} ist schon eingetragen.` });
        const r = await adminCoupon(env, code, b.service);
        if (r.error) return json(400, { error: r.error });
        upd = { coupon: r.coupon.code, coupon_discount: Math.min(r.coupon.amount, listPrice(b)), coupon_service: b.service };
        text = `🎟 Gutschein ${r.coupon.code} nachträglich eingetragen${r.note}${b.coupon && b.coupon !== r.coupon.code ? ` (ersetzt ${b.coupon})` : ''}`;
      }
      // Offener Checkout über den alten Betrag: schließen, der Buchungslink erzeugt beim nächsten Klick einen neuen
      if (b.checkout_id) { if (isStripeId(b.checkout_id)) await stripeExpire(env, b.checkout_id).catch(() => {}); upd.checkout_id = null; await clearGroupCheckout(env, b); }
      const keys = Object.keys(upd);
      await env.DB.prepare(`UPDATE bookings SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE code = ? AND (payment_status IS NULL OR payment_status NOT IN ('bezahlt', 'angezahlt'))`)
        .bind(...keys.map((k) => upd[k]), b.code).run();
      const nb = { ...b, ...upd };
      const note = await addAdminLog(env, nb, `${text}: ${euro(before)} → ${euro(bookingPrice(nb))}`);
      return json(200, { ok: true, booking: { code: nb.code, coupon: nb.coupon, coupon_discount: nb.coupon_discount, coupon_service: nb.coupon_service, checkout_id: nb.checkout_id, admin_note: note, price: bookingPrice(nb) } });
    }
    const xa = p.match(/^\/api\/admin\/bookings\/([A-F0-9]{8})\/extra$/);
    if (xa) {
      const b = await byCode(env, xa[1]);
      if (!b || b.status === 'blockiert') return json(404, { error: 'Buchung nicht gefunden.' });
      if (req.method === 'POST') {
        let body;
        try { body = await readJson(req); } catch { return json(400, { error: 'Ungültige Anfrage.' }); }
        const amount = Math.round(Number(String(body.amount ?? '').replace(',', '.')) * 100) / 100;
        if (!Number.isFinite(amount) || amount < 1 || amount > 5000) return json(400, { error: 'Betrag zwischen 1 und 5000 € angeben.' });
        if (!payEnabled(env)) return json(503, { error: 'Online-Zahlung ist nicht eingerichtet.' });
        const title = str(body.title, 120);
        const provider = providerOk(env, body.provider) ? body.provider : autoProviderName(env, b, amount);
        const ins = await env.DB.prepare('INSERT INTO extra_payments (booking_code, date, amount, title, status, provider, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .bind(b.code, b.date, amount, title || null, 'offen', provider, new Date().toISOString()).run();
        const id = ins.meta.last_row_id;
        await addAdminLog(env, b, `💶 Zahlungslink über ${euro(amount)} erstellt (${provider})${title ? ': ' + title : ''}`);
        return json(201, { id, amount, title, status: 'offen', url: await extraUrl(env, url.origin, id), provider });
      }
      if (req.method === 'GET') {
        let { results } = await env.DB.prepare('SELECT * FROM extra_payments WHERE booking_code = ? ORDER BY id DESC').bind(b.code).all();
        // offene mit Checkout kurz nachprüfen (falls ein Webhook fehlte)
        const open = results.filter((x) => x.status === 'offen' && x.checkout_id);
        if (open.length && payEnabled(env)) {
          for (const x of open.slice(0, 3)) await markPaidIfPaid(env, ctx, x.checkout_id, url.origin).catch(() => null);
          results = (await env.DB.prepare('SELECT * FROM extra_payments WHERE booking_code = ? ORDER BY id DESC').bind(b.code).all()).results;
        }
        return json(200, { providers: ['SumUp', 'Stripe'].filter((n) => providerOk(env, n)), stripeFrom: payProvider(env, b, 1e6) === 'stripe' ? STRIPE_MIN_EUR : null,
          extras: await Promise.all(results.map(async (x) => ({ id: x.id, amount: x.amount, title: x.title, status: x.status, provider: extraProvider(env, b, x), cheaper: autoProviderName(env, b, x.amount),
          createdAt: x.created_at, paidAt: x.paid_at, url: x.status === 'offen' ? await extraUrl(env, url.origin, x.id) : null }))) });
      }
    }
    // Einstellungen (Vorlaufzeit)
    if (p === '/api/admin/settings' && req.method === 'GET') {
      return json(200, { leadMinutes: await leadMinutes(env), leadDefault: CONFIG.minLeadMinutes, leadMax: LEAD_MAX_MIN });
    }
    if (p === '/api/admin/settings' && req.method === 'PUT') {
      let body;
      try { body = await readJson(req); } catch { return json(400, { error: 'Ungültige Anfrage.' }); }
      const n = Number(body.leadMinutes);
      if (!Number.isInteger(n) || n < 0 || n > LEAD_MAX_MIN) return json(400, { error: 'Vorlaufzeit muss zwischen 0 Minuten und 14 Tagen liegen.' });
      await env.DB.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('lead_minutes', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
        .bind(String(n), new Date().toISOString()).run();
      return json(200, { leadMinutes: n });
    }
    // Gutscheine: anzeigen, anlegen, (de)aktivieren, löschen
    if (p === '/api/admin/coupons' && req.method === 'GET') {
      const { results } = await env.DB.prepare(`SELECT c.*, (SELECT COUNT(*) FROM bookings b WHERE b.coupon = c.code AND b.${COUPON_USED}) AS uses FROM coupons c ORDER BY c.active DESC, c.created_at DESC`).all();
      return json(200, { coupons: results.map(couponRow), today: todayYMD(),
        services: Object.entries(CONFIG.services).map(([id, s]) => ({ id, label: s.label, price: s.price, base: s.base || null })), maxVehicles: MAX_VEHICLES });
    }
    if (p === '/api/admin/coupons' && req.method === 'POST') {
      let body;
      try { body = await readJson(req); } catch { return json(400, { error: 'Ungültige Anfrage.' }); }
      const code = normCoupon(body.code), amount = Math.round(Number(body.amount) * 100) / 100;
      const services = [...new Set((Array.isArray(body.services) ? body.services : []).filter((s) => CONFIG.services[s]))];
      const validUntil = body.validUntil ? str(body.validUntil, 10) : null;
      const maxUses = body.maxUses === '' || body.maxUses == null ? null : Number(body.maxUses);
      const minVehicles = body.minVehicles === '' || body.minVehicles == null ? null : Number(body.minVehicles);
      if (!COUPON_RE.test(code)) return json(400, { error: 'Code: 3–30 Zeichen, nur Buchstaben, Ziffern, - und _.' });
      if (!(amount > 0) || amount > 1000) return json(400, { error: 'Bitte einen Rabatt zwischen 0,01 und 1000 € angeben.' });
      if (!services.length) return json(400, { error: 'Bitte mindestens eine Leistung auswählen.' });
      if (validUntil && !/^\d{4}-\d{2}-\d{2}$/.test(validUntil)) return json(400, { error: 'Ungültiges Ablaufdatum.' });
      if (maxUses != null && (!Number.isInteger(maxUses) || maxUses < 1)) return json(400, { error: 'Max. Einlösungen: ganze Zahl ab 1 oder leer.' });
      if (minVehicles != null && (!Number.isInteger(minVehicles) || minVehicles < 1 || minVehicles > MAX_VEHICLES))
        return json(400, { error: `Ab Fahrzeugen: ganze Zahl von 1 bis ${MAX_VEHICLES} oder leer.` });
      try {
        await env.DB.prepare('INSERT INTO coupons (code, amount, services, active, valid_until, max_uses, min_vehicles, note, created_at) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?)')
          .bind(code, amount, services.join(','), validUntil, maxUses, minVehicles > 1 ? minVehicles : null, str(body.note, 200) || null, new Date().toISOString()).run();
      } catch (e) {
        if (String(e.message).includes('UNIQUE') || String(e.message).includes('PRIMARY')) return json(409, { error: 'Diesen Code gibt es schon.' });
        throw e;
      }
      return json(200, { ok: true, code });
    }
    const cpm = p.match(/^\/api\/admin\/coupons\/([A-Za-z0-9_-]{3,30})$/);
    if (cpm && req.method === 'PATCH') {
      let body;
      try { body = await readJson(req); } catch { return json(400, { error: 'Ungültige Anfrage.' }); }
      const r = await env.DB.prepare('UPDATE coupons SET active = ? WHERE code = ?').bind(body.active ? 1 : 0, normCoupon(cpm[1])).run();
      if (!r.meta?.changes) return json(404, { error: 'Gutschein nicht gefunden.' });
      return json(200, { ok: true });
    }
    if (cpm && req.method === 'DELETE') {
      // Bestehende Buchungen behalten ihren festgeschriebenen Rabatt
      await env.DB.prepare('DELETE FROM coupons WHERE code = ?').bind(normCoupon(cpm[1])).run();
      return json(200, { ok: true });
    }
    // Bewertungsanfragen: Liste der Kandidaten bzw. Versand an ausgewählte Buchungen
    if (p === '/api/admin/review-invites' && req.method === 'GET') {
      const list = await reviewInviteCandidates(env);
      return json(200, { mailEnabled: mailEnabled(env), candidates: list.map((b) => ({ code: b.code, name: b.name, date: b.date, lang: b.lang || 'de', service: svcName(b) })) });
    }
    if (p === '/api/admin/review-invites' && req.method === 'POST') {
      let body;
      try { body = await readJson(req); } catch { return json(400, { error: 'Ungültige Anfrage.' }); }
      const codes = Array.isArray(body.codes) ? [...new Set(body.codes.map((c) => String(c).toUpperCase()).filter((c) => /^[A-F0-9]{8}$/.test(c)))].slice(0, 100) : [];
      if (!codes.length) return json(400, { error: 'Keine Buchung ausgewählt.' });
      if (!mailEnabled(env)) return json(503, { error: 'E-Mail-Versand ist nicht eingerichtet.' });
      const allowed = new Map((await reviewInviteCandidates(env)).map((b) => [b.code, b]));
      let sent = 0, failed = 0, skipped = 0;
      for (const code of codes) {
        const b = allowed.get(code);
        if (!b) { skipped++; continue; }
        const r = await sendReviewInvite(env, b).catch(() => ({ ok: false }));
        if (!r.ok) { failed++; continue; }
        sent++;
        await env.DB.prepare('UPDATE bookings SET review_invited_at = ? WHERE code = ?').bind(new Date().toISOString(), b.code).run();
        await addAdminLog(env, b, '⭐ Bewertungsanfrage per Mail gesendet');
      }
      return json(200, { sent, failed, skipped });
    }
    const xd = p.match(/^\/api\/admin\/extra\/(\d+)$/);
    // Anbieter wechseln oder zurückgezogenen Link wiederherstellen
    if (xd && req.method === 'PATCH') {
      let body;
      try { body = await readJson(req); } catch { return json(400, { error: 'Ungültige Anfrage.' }); }
      const x = await env.DB.prepare('SELECT * FROM extra_payments WHERE id = ?').bind(Number(xd[1])).first();
      if (!x) return json(404, { error: 'Nicht gefunden.' });
      if (x.status === 'bezahlt') return json(409, { error: 'Schon bezahlt.' });
      const b = await byCode(env, x.booking_code);
      if (body.restore) {
        if (x.status !== 'storniert' || x.paid_at) return json(409, { error: 'Link ist nicht zurückgezogen.' });
        await env.DB.prepare("UPDATE extra_payments SET status = 'offen' WHERE id = ? AND status = 'storniert'").bind(x.id).run();
        if (b) await addAdminLog(env, b, `💶 Zahlungslink über ${euro(x.amount)} wiederhergestellt`);
        return json(200, { ok: true });
      }
      if (body.provider !== undefined) {
        if (!providerOk(env, body.provider)) return json(400, { error: 'Anbieter nicht verfügbar.' });
        if (x.status !== 'offen') return json(409, { error: 'Link ist nicht offen.' });
        if (x.checkout_id && payEnabled(env)) { // vorher prüfen, ob über den alten Checkout schon bezahlt wurde
          await markPaidIfPaid(env, ctx, x.checkout_id, url.origin).catch(() => null);
          const now = await env.DB.prepare('SELECT status FROM extra_payments WHERE id = ?').bind(x.id).first();
          if (now?.status === 'bezahlt') return json(409, { error: 'Wurde inzwischen bezahlt.' });
        }
        if (isStripeId(x.checkout_id) && body.provider !== 'Stripe') await stripeExpire(env, x.checkout_id);
        await env.DB.prepare('UPDATE extra_payments SET provider = ? WHERE id = ?').bind(body.provider, x.id).run();
        if (b && body.provider !== x.provider) await addAdminLog(env, b, `💶 Zahlungslink über ${euro(x.amount)}: Anbieter → ${body.provider}`);
        return json(200, { ok: true, provider: body.provider });
      }
      return json(400, { error: 'Ungültige Anfrage.' });
    }
    if (xd && req.method === 'DELETE') {
      const x = await env.DB.prepare('SELECT * FROM extra_payments WHERE id = ?').bind(Number(xd[1])).first();
      if (!x) return json(404, { error: 'Nicht gefunden.' });
      if (x.status === 'bezahlt') return json(409, { error: 'Schon bezahlt – kann nicht zurückgezogen werden.' });
      if (isStripeId(x.checkout_id)) await stripeExpire(env, x.checkout_id);
      await env.DB.prepare("UPDATE extra_payments SET status = 'storniert' WHERE id = ? AND status = 'offen'").bind(x.id).run();
      const b = await byCode(env, x.booking_code);
      if (b) await addAdminLog(env, b, `💶 Zahlungslink über ${euro(x.amount)} zurückgezogen`);
      return json(200, { ok: true });
    }

    // ── Remote-Start-Anfragen: freigeben (Kunde bekommt den Zahlungslink), absagen oder Remote Start herausnehmen ──
    // Freigeben/Absagen gilt für die ganze Anfrage (alle Fahrzeuge, eine Zahlung). Geht Remote Start nur bei einem Fahrzeug
    // nicht: dort „Ohne Remote Start“ (Kombi → reine Store-Leistung) bzw. das Fahrzeug löschen, danach freigeben.
    const rq = p.match(/^\/api\/admin\/bookings\/([A-F0-9]{8})\/(approve|decline|no-remote-start)$/);
    if (rq && req.method === 'POST') {
      const b = await byCode(env, rq[1]);
      if (!b || b.status === 'blockiert') return json(404, { error: 'Buchung nicht gefunden.' });
      if (b.status !== 'anfrage') return json(400, { error: 'Das ist keine offene Anfrage (mehr) – bitte neu laden.' });
      let body = {};
      try { body = await readJson(req); } catch { /* ohne Nachricht */ }
      const msg = str(body.message, 1000);
      if (rq[2] === 'no-remote-start') {
        const base = CONFIG.services[b.service]?.base;
        if (!base) return json(400, { error: b.service === 'remote_start' ? 'Hier ist nur Remote Start gebucht – bitte „Absagen“ oder das Fahrzeug löschen.' : 'Diese Leistung enthält kein Remote Start.' });
        // Gutschein bleibt (galt für die Store-Leistung bzw. die Kombi), höchstens bis zum neuen Preis
        const disc = bookingDiscount(b);
        const upd = { service: base, ...(disc ? { coupon_service: base, coupon_discount: Math.min(disc, servicePrice(base)) } : {}) };
        await env.DB.prepare(`UPDATE bookings SET ${Object.keys(upd).map((k) => `${k} = ?`).join(', ')} WHERE code = ? AND status = 'anfrage'`).bind(...Object.values(upd), b.code).run();
        await addAdminLog(env, b, `➖ ${RS_REMOVED} (${svcName(b)} → ${serviceLabel(base)}, ${euro(bookingPrice({ ...b, ...upd }))})`);
        return json(200, { ok: true, booking: await byCode(env, b.code) });
      }
      const rows = (await groupRows(env, b)).filter((r) => r.status === 'anfrage');
      if (rq[2] === 'decline') {
        const gone = [];
        for (const r of rows) {
          const del = await env.DB.prepare("DELETE FROM bookings WHERE code = ? AND status = 'anfrage'").bind(r.code).run();
          if (del.meta?.changes) { await archiveBooking(env, r, 'abgelehnt'); gone.push(r); }
        }
        if (gone.length && b.email && mailEnabled(env)) ctx.waitUntil(notifyDeclined(env, gone, msg));
        return json(200, { ok: true, removed: gone.map((r) => r.code), mailed: Boolean(gone.length && b.email && mailEnabled(env)) });
      }
      // Freigeben: mit Online-Zahlung → reserviert (Bezahlfrist ab jetzt), fest gebucht mit der Zahlung; sonst direkt bestätigt
      const needPay = payEnabled(env) && rows.some((r) => r.pay_method !== 'vorort');
      const start = Math.min(...rows.map((r) => berlinEpoch(r.date, r.hour)));
      if (needPay && start - Date.now() < 60 * 60_000) return json(400, { error: 'Der Termin beginnt in weniger als einer Stunde – zum Bezahlen bleibt keine Zeit. Bitte erst verschieben.' });
      const now = new Date().toISOString(), st = needPay ? 'reserviert' : 'offen';
      const res = await env.DB.batch(rows.map((r) => env.DB.prepare("UPDATE bookings SET status = ?, approved_at = ? WHERE code = ? AND status = 'anfrage'").bind(st, now, r.code)));
      const done = rows.filter((r, i) => res[i]?.meta?.changes).map((r) => ({ ...r, status: st, approved_at: now }));
      if (!done.length) return json(409, { error: 'Die Anfrage wurde gerade schon bearbeitet – bitte neu laden.' });
      const mailed = Boolean(b.email && mailEnabled(env));
      if (mailed) ctx.waitUntil(needPay ? notifyApproved(env, done, url.origin, msg) : notifyBooked(env, done.length > 1 ? done : done[0], url.origin, rsRemoved(done)));
      const payUntil = needPay ? Math.min(...done.map(holdUntilMs)) : null;
      for (const r of done) await addAdminLog(env, r, `✅ Anfrage freigegeben${needPay ? ` – Zahlungslink an Kunden, zahlbar bis ${untilText(payUntil, 'de')}` : ' – Termin bestätigt'}${msg ? `: „${msg.slice(0, 200)}“` : ''}${mailed ? '' : ' (ohne Mail)'}`);
      return json(200, { ok: true, status: st, codes: done.map((r) => r.code), payUntil: payUntil ? new Date(payUntil).toISOString() : null, mailed });
    }

    const am = p.match(/^\/api\/admin\/bookings\/([A-F0-9]{8})$/);
    if (am) {
      let b = await byCode(env, am[1]);
      if (!b) return json(404, { error: 'Buchung nicht gefunden.' });
      if (req.method === 'PATCH') {
        let body;
        try { body = await readJson(req); } catch { return json(400, { error: 'Ungültige Anfrage.' }); }
        if (body.status !== undefined) {
          if (!STATUSES.includes(body.status) || body.status === 'blockiert' || b.status === 'blockiert')
            return json(400, { error: 'Ungültiger Status.' });
          if ((body.status === 'anfrage' || b.status === 'anfrage') && body.status !== b.status)
            return json(400, { error: 'Anfragen bitte über „Freigeben“ oder „Absagen“ bearbeiten.' });
          if (b.parked_at && body.status !== b.status)
            return json(400, { error: 'Dieser Termin ist zum Verschieben geparkt – bitte erst ein neues Datum setzen (⇄) oder reaktivieren (↩).' });
          await env.DB.prepare('UPDATE bookings SET status = ? WHERE code = ?').bind(body.status, b.code).run();
        }
        if (body.adminNote !== undefined)
          await env.DB.prepare('UPDATE bookings SET admin_note = ? WHERE code = ?').bind(str(body.adminNote, 1000) || null, b.code).run();
        if (body.customer && typeof body.customer === 'object' && b.status !== 'blockiert') {
          // Kundendaten bearbeiten: nur übergebene Felder, jede Änderung landet in der internen Notiz
          const c = body.customer, next = {};
          if (c.name !== undefined) { next.name = str(c.name, 80); if (next.name.length < 2) return json(400, { error: 'Bitte einen Namen angeben.' }); }
          if (c.email !== undefined) { next.email = str(c.email, 120); if (next.email && !EMAIL_RE.test(next.email)) return json(400, { error: 'Die E-Mail-Adresse ist ungültig.' }); }
          if (c.phone !== undefined) next.phone = str(c.phone, 40) || null;
          if (c.street !== undefined) next.street = str(c.street, 120) || null;
          if (c.zip !== undefined) next.zip = str(c.zip, 12).toUpperCase() || null;
          if (c.city !== undefined) next.city = str(c.city, 80) || null;
          if (c.state !== undefined) next.state = str(c.state, 60) || null;
          if (c.country !== undefined) {
            const cc = str(c.country, 2).toUpperCase();
            if (cc && !COUNTRIES.includes(cc)) return json(400, { error: 'Unbekanntes Land.' });
            next.country = cc ? countryName(cc) : null;
          }
          if (c.vin !== undefined) {
            next.vin = str(c.vin, 30).toUpperCase().replace(/[\s-]/g, '') || null;
            if (next.vin && !VIN_RE.test(next.vin)) return json(400, { error: 'Die FIN ist ungültig (17 Zeichen, ohne I, O, Q).' });
          }
          if (c.note !== undefined) next.note = str(c.note, 500) || null;
          if (c.service !== undefined) { next.service = str(c.service, 40); if (!serviceLabel(next.service) && !(next.service === CUSTOM && b.service === CUSTOM)) return json(400, { error: 'Unbekannte Leistung.' }); }
          if (c.location !== undefined && c.location !== (b.location === 'vorort' ? 'vorort' : 'remote')) return json(400, { error: 'Remote/vor Ort bitte über „Ort umstellen“ ändern (wegen der Bezahlung).' });
          if (c.lang !== undefined) { if (!LANGS.includes(c.lang)) return json(400, { error: 'Unbekannte Sprache.' }); next.lang = c.lang; }
          if (c.listPrice !== undefined) {
            // Preis von Hand anpassen: Listenpreis dieser Buchung festschreiben (price_service = aktuelle Leistung),
            // damit listPrice() ihn nimmt. Gutschein gilt weiter. Gate + Checkout-Absicherung unten (wie /coupon).
            const raw = String(c.listPrice).replace(',', '.').trim(), lp = Number(raw);
            if (raw === '' || !Number.isFinite(lp) || lp < 0 || lp > 100000) return json(400, { error: 'Bitte einen gültigen Preis angeben (0–100000 €).' });
            next.list_price = Math.round(lp * 100) / 100;
            next.price_service = next.service ?? b.service;
          }
          // Ändert der Edit den zu zahlenden Betrag (Preis oder andere Leistung)? Dann wie /coupon absichern:
          // erst eine evtl. gerade erfolgte Online-Zahlung einlesen, dann das Preis-Gate prüfen.
          const priceMayChange = 'list_price' in next || ('service' in next && next.service !== b.service);
          if (priceMayChange && b.checkout_id && !isSettled(b) && payEnabled(env)) b = (await markPaidIfPaid(env, ctx, b.checkout_id, url.origin, b.code)) || b;
          if ('list_price' in next && isSettled(b)) return json(400, { error: 'Der Preis lässt sich nur bei noch unbezahlten Terminen ändern.' });
          const LABELS = { name: 'Name', email: 'E-Mail', phone: 'Telefon', street: 'Straße', zip: 'PLZ', city: 'Ort', state: 'Bundesstaat', country: 'Land', vin: 'FIN', note: 'Anmerkung', service: 'Leistung', location: 'Ort (remote/vor Ort)', lang: 'Sprache' };
          const changed = Object.keys(next).filter((k) => (next[k] ?? '') !== (b[k] ?? ''));
          if (changed.length) {
            const oldP = bookingPrice(b), newP = bookingPrice({ ...b, ...next });
            const priceChanged = oldP !== newP;
            const cols = [...changed];
            // Unbezahlt mit offenem Checkout und der Betrag ändert sich: alte Session entwerten (Stripe schließen,
            // checkout_id leeren) – sonst zahlt der Kunde den alten Betrag. Genau wie /coupon und /mark-paid.
            if (priceChanged && !isSettled(b) && b.checkout_id) {
              if (isStripeId(b.checkout_id)) await stripeExpire(env, b.checkout_id).catch(() => {});
              next.checkout_id = null; cols.push('checkout_id');
              await clearGroupCheckout(env, b); // Gruppenbuchung: geteilte Session auch bei unbezahlten Geschwistern entwerten
            }
            // Beim Betragswechsel die Schreiboperation gegen eine zwischenzeitliche Zahlung absichern (Race Lesen↔Schreiben)
            const guard = priceChanged && !isSettled(b) ? " AND (payment_status IS NULL OR payment_status NOT IN ('bezahlt', 'angezahlt'))" : '';
            const res = await env.DB.prepare(`UPDATE bookings SET ${cols.map((k) => `${k} = ?`).join(', ')} WHERE code = ?${guard}`).bind(...cols.map((k) => next[k]), b.code).run();
            if (guard && !res.meta?.changes) return json(409, { error: 'Die Buchung wurde gerade bezahlt oder geändert – bitte neu laden.' });
            const human = changed.filter((k) => k !== 'price_service' && k !== 'list_price' && k !== 'service');
            const bits = [];
            if (human.length) bits.push(human.map((k) => LABELS[k]).join(', '));
            if (changed.includes('service')) bits.push(`Leistung ${svcName(b)} → ${svcName({ ...b, ...next })}`);
            if (changed.includes('list_price') || priceChanged) bits.push(`Preis ${euro(oldP)} → ${euro(newP)}`);
            await addAdminLog(env, b, `✎ Daten geändert: ${bits.join(' · ')}`);
          }
        }
        return json(200, await byCode(env, b.code));
      }
      if (req.method === 'DELETE') {
        await archiveBooking(env, b, b.status === 'anfrage' ? 'abgelehnt' : 'storniert'); // gelöschte Anfrage war nie ein Auftrag
        await env.DB.prepare('DELETE FROM bookings WHERE code = ?').bind(b.code).run();
        if (url.searchParams.get('notify') === '1') ctx.waitUntil(notifyCancelled(env, b, true));
        return json(200, { ok: true });
      }
    }
  }

  return json(404, { error: 'Unbekannter Endpunkt.' });
}

// Bewertungen übersetzen mit Cloudflare Workers AI (Gratis-Kontingent). Ergebnis wird in review_translations gespeichert;
// im Admin lassen sich Übersetzungen ansehen und von Hand korrigieren.
// Sprachen der Website (Sprachwahl oben). Übersetzt wird auch in jede andere gültige Sprache (z. B. später neu
// hinzugefügte), der Name kommt dann aus Intl.DisplayNames – so muss bei einer neuen Seitensprache hier nichts geändert werden.
const REVIEW_LANGS = ['de', 'en', 'fr', 'pl', 'ru', 'hr', 'sq', 'it', 'es', 'nl', 'tr', 'ko', 'ar'];
const LANG_NAMES = { de: 'German', en: 'English', fr: 'French', pl: 'Polish', ru: 'Russian', hr: 'Croatian', sq: 'Albanian', it: 'Italian', es: 'Spanish', nl: 'Dutch', tr: 'Turkish', ko: 'Korean', ar: 'Arabic (Modern Standard)' };
function langName(code) {
  if (typeof code !== 'string') return null;
  if (LANG_NAMES[code]) return LANG_NAMES[code];
  if (!/^[a-z]{2,3}$/.test(code)) return null;
  try { const n = new Intl.DisplayNames(['en'], { type: 'language' }).of(code); return n && n !== code ? n : null; } catch { return null; }
}
const TR_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
// Die Quellsprache wird nicht vorgegeben: gespeichert war früher die Seitensprache beim Absenden, nicht die Sprache des Texts.
// Das Modell mischt gelegentlich chinesische/japanische Zeichen in Übersetzungen (z. B. Koreanisch, Türkisch): solche Ergebnisse sind unbrauchbar
const HAN_KANA = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/;
const strayChars = (out, src, to) => to !== 'zh' && to !== 'ja' && HAN_KANA.test(out) && !HAN_KANA.test(src);
async function translateReview(env, text, to) {
  for (let i = 0; i < 3; i++) {
    const out = await translateOnce(env, text, to, i ? 0.4 : 0.2);
    if (!strayChars(out, text, to)) return out;
  }
  throw new Error('fremde Schriftzeichen');
}
async function translateOnce(env, text, to, temperature) {
  const res = await env.AI.run(TR_MODEL, {
    messages: [
      { role: 'system', content: 'You translate customer reviews for a website. The review was written by a customer of VectraTech, a small business (a father and son) that installs apps (CarPlay, Android Auto, etc.) on BMW infotainment systems. '
        + 'Detect the language of the review yourself. Translate faithfully and naturally into fluent, native-sounding ' + langName(to) + ': keep the meaning, tone, informality and sentiment; quietly fix obvious typos; keep names (people, brands, products) unchanged. '
        + 'If the review is already in ' + langName(to) + ', return it unchanged. '
        + 'Write every word in ' + langName(to) + '; never mix in words or characters from other languages. '
        + 'Do not add, explain, censor or summarize anything. Output only the translated review text, nothing else.' },
      { role: 'user', content: `Translate this review into ${langName(to)}:\n\n<review>\n${text}\n</review>` },
    ],
    max_tokens: 1024, temperature,
  });
  const out = String(res?.response || '').trim().replace(/^<review>\s*|\s*<\/review>$/g, '').replace(/^["“„]|["”“]$/g, '').trim();
  if (!out || out.length > text.length * 4 + 200) throw new Error('unbrauchbar');
  return out;
}

// Sprache einer Bewertung am Text erkennen (ISO-639-1). Bosnisch/Serbisch zählen wie auf der Seite als „hr“ (BKS).
async function detectReviewLang(env, text) {
  const res = await env.AI.run(TR_MODEL, {
    messages: [
      { role: 'system', content: 'Identify the main language of the customer review. Reply with only its ISO 639-1 code (two lowercase letters, e.g. de, en, fr), nothing else.' },
      { role: 'user', content: `<review>\n${String(text).slice(0, 1500)}\n</review>` },
    ],
    max_tokens: 5, temperature: 0,
  });
  let c = String(res?.response || '').trim().toLowerCase().replace(/[^a-z]/g, '').slice(0, 2);
  if (c === 'bs' || c === 'sr' || c === 'sh') c = 'hr';
  return c.length === 2 && langName(c) ? c : null;
}

// Freigegebene Bewertungen einmal prüfen: Bisher wurde als Sprache die eingestellte Seitensprache gespeichert
// (z. B. englischer Text auf der deutschen Seite -> „de“). Stimmt sie nicht, wird sie korrigiert – dann übersetzt
// die Seite die Bewertung automatisch und „Original anzeigen“ zeigt den echten Text. Geprüfte IDs stehen in settings.
async function checkReviewLangs(env, rows) {
  const KEY = 'review_lang_checked';
  const row = await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(KEY).first().catch(() => null);
  let done = [];
  try { done = JSON.parse(row?.value || '[]'); } catch { /* neu anfangen */ }
  const todo = rows.filter((r) => r.text && !done.includes(r.id)).slice(0, 5);
  if (!todo.length) return;
  for (const r of todo) {
    const lang = await detectReviewLang(env, r.text).catch(() => null);
    if (!lang) break; // KI gerade nicht erreichbar: beim nächsten Seitenaufruf erneut versuchen
    if (lang !== r.lang) await env.DB.prepare('UPDATE reviews SET lang = ? WHERE id = ?').bind(lang, r.id).run();
    done.push(r.id);
  }
  await env.DB.prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
    .bind(KEY, JSON.stringify(done.slice(-1000)), new Date().toISOString()).run();
}

export default {
  async fetch(req, env, ctx) {
    const cors = corsHeaders(req, env);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    let res;
    try {
      res = await handle(req, env, ctx);
    } catch (err) {
      console.error(err);
      res = new Response(JSON.stringify({ error: 'Serverfehler.' }), {
        status: 500, headers: { 'Content-Type': 'application/json; charset=utf-8', ...BASE_HEADERS },
      });
    }
    for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
    return res;
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runScheduled(env, ctx).catch((e) => console.error('Cron fehlgeschlagen:', e)));
  },
};
