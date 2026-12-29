'use strict';

const API = window.TERMIN_API;
const $ = (s) => document.querySelector(s);
const pad = (n) => String(n).padStart(2, '0');
const toYMD = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromYMD = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const VIN_RE = /^[A-HJ-NPR-Z0-9]{17}$/;

// ───────── Sprache ─────────
// Neue Sprache: Datei i18n/<code>.js anlegen, in index.html einbinden und hier eintragen
const LANGS = { de: 'de-DE', en: 'en-GB', fr: 'fr-FR', pl: 'pl-PL', ru: 'ru-RU', hr: 'hr-HR', sq: 'sq-AL', it: 'it-IT', es: 'es-ES', nl: 'nl-NL', tr: 'tr-TR', ar: 'ar-u-nu-latn' };
let lang = 'de';
const locale = () => LANGS[lang] || 'de-DE';
const AUTO_LANG = (() => { // wie assets/home.js: Deutsch bei deutscher Browsersprache oder deutscher Zeitzone, sonst erste angebotene Sprache (bs/sr/sh/cnr → BKS), sonst Englisch
  const map = { bs: 'hr', sr: 'hr', sh: 'hr', cnr: 'hr' };
  const list = (navigator.languages?.length ? [...navigator.languages] : [navigator.language || '']).map((l) => String(l).toLowerCase().split('-')[0]).map((l) => map[l] || l);
  let tz = ''; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { /* alter Browser */ }
  return list.includes('de') || ['Europe/Berlin', 'Europe/Busingen', 'Europe/Vienna'].includes(tz) ? 'de' : list.find((l) => LANGS[l]) || 'en';
})();
const langQuery = (sep = '?') => (lang === 'de' && AUTO_LANG === 'de' ? '' : `${sep}lang=${lang}`);
function t(key, vars = {}) {
  const s = (window.I18N[lang] || window.I18N.de)[key] ?? window.I18N.de[key] ?? key;
  return typeof s === 'string' ? s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? '')) : s;
}
const fmtLong = (d) => d.toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const timeText = (h) => (lang === 'de' ? `${pad(h)}:00 – ${pad(h + 1)}:00` : `${pad(h)}:00–${pad(h + 1)}:00`);
// Termine sind deutsche Zeit. Für Kunden in anderen Zeitzonen zeigen wir die Ortszeit zusätzlich an.
const USER_TZ = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { return ''; } })();
const BERLIN = 'Europe/Berlin';
function berlinEpoch(ymd, hour) { // UTC-Zeitpunkt einer deutschen Uhrzeit (Sommer-/Winterzeit-sicher)
  const [y, m, d] = ymd.split('-').map(Number);
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: BERLIN, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  let t = Date.UTC(y, m - 1, d, hour);
  for (let i = 0; i < 2; i++) {
    const p = Object.fromEntries(f.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    t = Date.UTC(y, m - 1, d, hour) - (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - t);
  }
  return t;
}
const sameAsBerlin = (ms) => { const o = { day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };
  return new Intl.DateTimeFormat('en', { ...o, timeZone: BERLIN }).format(ms) === new Intl.DateTimeFormat('en', o).format(ms); };
function localHM(ymd, hour) { // "04:00" oder "Mo., 04:00" – leer, wenn gleiche Zeit wie Deutschland
  if (!USER_TZ || USER_TZ === BERLIN) return '';
  const ms = berlinEpoch(ymd, hour);
  if (sameAsBerlin(ms)) return '';
  const day = new Date(ms).toLocaleDateString('en-CA') !== ymd;
  return new Date(ms).toLocaleTimeString(locale(), { ...(day ? { weekday: 'short' } : {}), hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
}
function localFull(ymd, hour) {
  if (!localHM(ymd, hour)) return '';
  const ms = berlinEpoch(ymd, hour);
  const d = new Date(ms).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' });
  const tm = (x) => new Date(x).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return t('localFull', { tz: USER_TZ, date: d, time: `${tm(ms)}–${tm(ms + 3600000)}` });
}
const svcLabel = (s) => s.labels?.[lang] || window.I18N[lang]?.[`svc_${s.id}`] || (lang === 'de' ? s.label : s.labelEn || s.label);
const svcById = (id) => (state.config?.services || []).find((s) => s.id === id);
// Kombi „Store-Installation + Remote Start“ zur Store-Leistung id (auf der Seite das Häkchen „Remote Start dazu“)
const comboOf = (id) => (state.gen === 'alt' ? undefined : (state.config?.services || []).find((s) => s.base === id));
// Gutschein gilt für die Leistung – bei der Kombi auch, wenn er für die Store-Leistung gilt (wie im Worker)
const couponFits = (c, s) => Boolean(c && s && (c.services.includes(s.id) || (s.base && c.services.includes(s.base))));

// Kompakter Hinweis auf die Kundenbewertungen (Startseite), nur wenn es freigegebene gibt
let rvMini = null;
function renderRvMini() {
  const a = document.getElementById('rvMini');
  if (!a || !rvMini || !rvMini.count) return;
  a.href = `../${langQuery()}#bewertungen`;
  document.getElementById('rvMiniStars').style.setProperty('--f', `${(rvMini.avg / 5) * 100}%`);
  const avgEl = document.getElementById('rvMiniAvg');
  avgEl.textContent = rvMini.avg.toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  avgEl.append(Object.assign(document.createElement('span'), { className: 'sr-only', textContent: ' / 5' }));
  document.getElementById('rvMiniTxt').textContent = t(rvMini.count === 1 ? 'rvMini1' : 'rvMini', { n: rvMini.count });
  a.removeAttribute('aria-label');
  a.classList.add('on');
}
fetch(`${API}/api/reviews`).then((r) => (r.ok ? r.json() : null)).then((d) => { rvMini = d; renderRvMini(); }).catch(() => {});

function applyLang(next, { persist = true } = {}) {
  lang = LANGS[next] && window.I18N[next] ? next : 'de';
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  document.title = t('title');
  const canon = document.querySelector('link[rel="canonical"]');
  if (canon) canon.setAttribute('href', 'https://vectratech.de/terminbuchung/' + (lang === 'de' ? '' : '?lang=' + lang));
  document.querySelectorAll('[data-t]').forEach((el) => { el.textContent = t(el.dataset.t); });
  document.querySelectorAll('[data-t-html]').forEach((el) => { el.innerHTML = t(el.dataset.tHtml); });
  document.querySelectorAll('[data-t-aria]').forEach((el) => { el.setAttribute('aria-label', t(el.dataset.tAria)); });
  $('#langSelect').value = lang;
  { const o = $('#langSelect').options[$('#langSelect').selectedIndex]; const fc = document.querySelector('.lang-switch .lang-code'); if (o && fc) fc.textContent = o.textContent.split(' · ')[0]; }
  $('#weekdays').replaceChildren(...t('weekdays').map((w) => Object.assign(document.createElement('span'), { textContent: w })));
  const q = langQuery();
  $('#homeLink').href = `../${q}`; $('#homeLink').title = t('homeTitle');
  $('#footHome').href = `../${q}`;
  renderRvMini();
  $('#footPrivacy').href = lang === 'de' ? '../datenschutz.html' : '../privacy.html';
  $('#footWithdrawal').href = lang === 'de' ? '../widerrufsbelehrung.html' : '../widerrufsbelehrung.html#en';
  $('#footTerms').href = lang === 'de' ? '../agb.html' : '../agb.html#en';
  for (const id of ['#footRevoke', '#dlgRevoke']) $(id).href = lang === 'de' ? '../widerruf.html' : '../widerruf.html?lang=en';
  document.querySelectorAll('.binding-link').forEach((l) => { l.href = $('#footWithdrawal').href; });
  if (persist) {
    try { const u = new URL(location.href); if (langQuery()) u.searchParams.set('lang', lang); else u.searchParams.delete('lang'); history.replaceState(null, '', u); } catch { /* egal */ }
  }
  if (!state.config) return;
  renderCalendar();
  renderVehBar();
  renderServices();
  updateFormState();
  renderPre();
  renderQuick();
  renderCountries();
  renderPhoneCc();
  if (state.selectedDate && document.querySelector('#panel-pick.active')) selectDate(state.selectedDate);
  if (state.selectedSlot && document.querySelector('#panel-form.active')) renderSummary();
  $('#formError').textContent = '';
  if (state.move) { renderMove(); if (state.selectedSlot && document.querySelector('#panel-move.active')) renderSummary($('#moveSummary')); }
  if (state.pending && document.querySelector('#panel-pay.active')) renderPending();
  if (state.done && document.querySelector('#panel-done.active')) renderDone(...state.done);
}

const state = {
  config: null,
  today: null,
  maxDate: null,
  viewMonth: null,
  selectedDate: null,
  selectedSlot: null,
  move: null,
  pending: null, // Buchung, die noch auf die Zahlung wartet
  coupon: null, // eingelöster Gutschein { code, amount, services, minVehicles }
  count: 1, // Anzahl Fahrzeuge (je Fahrzeug ein Termin, eine gemeinsame Zahlung)
  picks: [], // gewählte Termine [{ date, hour }], sortiert; Fahrzeug 1 = frühester
  slotsData: null, // zuletzt geladene Slots des gewählten Tages
  quick: null, // Schnellwahl: die nächsten freien Termine [{ date, hour }]
  svcOpen: false, // „Andere Leistung wählen“ bzw. „Weitere Leistungen anzeigen“ geöffnet
  gen: '', // BMW des Kunden, von der Startseite mitgebracht: 'alt' = iDrive 3 bis 6, 'neu' = iDrive 7/8, '' = unbekannt
};

// ───────── Mehrere Fahrzeuge ─────────
const maxVeh = () => Math.max(1, Math.min(10, Number(state.config?.maxVehicles) || 1));
const multi = () => !state.move && state.count > 1;
const sortPicks = () => state.picks.sort((a, b) => a.date.localeCompare(b.date) || a.hour - b.hour);
const pickIndex = (date, hour) => state.picks.findIndex((p) => p.date === date && p.hour === hour);
const shortWhen = (p) => `${fromYMD(p.date).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short' })}, ${pad(p.hour)}:00`;
// Fahrzeug i im Formular: Fahrzeug 1 nutzt die festen Felder (#services/#vin), weitere werden in #vehExtra erzeugt
const svcName = (i) => (i ? `service-${i}` : 'service');
const vinEl = (i) => (i ? document.getElementById(`vin-${i}`) : $('#vin'));
const vinFieldEl = (i) => (i ? document.getElementById(`vinField-${i}`) : $('#vinField'));
const svcBoxEl = (i) => (i ? document.getElementById(`services-${i}`) : $('#services'));
// Gewählte Leistung von Fahrzeug i: Store-Leistung bzw. ihre Kombi mit Remote Start, wenn das Häkchen gesetzt ist
function effSvc(i) {
  const base = svcById(checked(svcName(i)));
  const combo = base && comboOf(base.id);
  return combo && document.getElementById(`rs-${i}`)?.checked ? combo : base;
}
const vehicles = () => Array.from({ length: multi() ? state.count : 1 }, (_, i) => ({ i, svc: effSvc(i), vin: vinEl(i) }));
// Remote Start gewählt (auch in Kombi): die ganze Buchung ist erst eine Anfrage, bezahlt wird nach unserer Freigabe
const isRequest = () => vehicles().some((v) => v.svc?.request);
// Remote Start (einzeln oder als Kombi) hat eigene Hinweise; CarPlay für iDrive 3 bis 6 ist auch eine Anfrage, bekommt aber die neutralen Texte
const isRs = (svc) => Boolean(svc && (svc.id === 'remote_start' || svc.base));
// Großbuchstaben beim Tippen, ohne dass der Cursor ans Ende springt
const upper = (el) => { const v = el.value.toUpperCase(), p = el.selectionStart; if (v === el.value) return; el.value = v; try { el.setSelectionRange(p, p); } catch { /* egal */ } };
const normVin = (v) => String(v || '').toUpperCase().replace(/[\s-]/g, '');
// Gutschein mit Mindestanzahl Fahrzeuge (zählt alle Fahrzeuge der Buchung), aber zu wenige gewählt
const couponTooFew = () => Boolean(state.coupon?.minVehicles) && vehicles().length < state.coupon.minVehicles;
// Preise je Fahrzeug; der Gutschein gilt einmal pro Buchung (erstes Fahrzeug mit passender Leistung) – der Server rechnet genauso
function priceInfo() {
  let left = Boolean(state.coupon) && !couponTooFew();
  const items = vehicles().map(({ svc }) => {
    if (!svc) return { svc, price: 0, list: 0, disc: 0 };
    let disc = 0;
    if (left && couponFits(state.coupon, svc)) { disc = Math.min(state.coupon.amount, svc.price); left = false; }
    return { svc, list: svc.price, disc, price: svc.price - disc };
  });
  const sum = (k) => items.reduce((s, x) => s + x[k], 0);
  return { items, total: sum('price'), list: sum('list'), disc: sum('disc'), all: items.every((x) => x.svc), any: items.some((x) => x.svc) };
}

// ───────── API ─────────
// Buchbar sind täglich 10–21 Uhr: Zeiten außerhalb gar nicht erst anzeigen, auch wenn der Worker sie noch liefert
const BOOK_FROM = 10, BOOK_TO = 21;
async function limitHours(path, data) {
  if (path.startsWith('/api/slots') && Array.isArray(data.slots)) data.slots = data.slots.filter((s) => s.hour >= BOOK_FROM && s.hour < BOOK_TO);
  // Tage mit höchstens 2 freien Zeiten: nachsehen, ob davon welche im Fenster liegen (sonst wäre ein voller Tag als frei markiert)
  if (path.startsWith('/api/availability') && data.days) await Promise.all(Object.keys(data.days).filter((d) => data.days[d].free > 0 && data.days[d].free <= 2).map(async (d) => {
    const r = await api(`/api/slots?date=${d}`);
    if (r.ok && r.data.slots) data.days[d] = { free: r.data.slots.filter((s) => s.status === 'free').length, booked: r.data.slots.filter((s) => s.status === 'booked').length };
  }));
}
async function api(path, opts = {}) {
  let res;
  try {
    res = await fetch(API + path, { headers: { 'Content-Type': 'application/json' }, ...opts });
  } catch {
    return { ok: false, status: 0, data: { error: t('errServer') } };
  }
  let data = {};
  try { data = await res.json(); } catch { /* leer */ }
  if (res.ok) await limitHours(path, data);
  return { ok: res.ok, status: res.status, data };
}

// ───────── Toast ─────────
let toastTimer;
function toast(msg, bad = false) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.toggle('bad', bad);
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 4200);
}

// ───────── Mitgebrachte Leistung (?leistung=…) oben anzeigen: was man bucht und was es kostet ─────────
function renderPre() {
  const svc = state.preService && !state.move && !multi() ? effSvc(0) || svcById(state.preService) : null;
  $('#preSvc').hidden = !svc;
  if (!svc) return;
  $('#preSvcName').textContent = svcLabel(svc);
  $('#preSvcPrice').textContent = `${svc.price} €`;
}

// ───────── Schnellwahl: die nächsten freien Termine mit einem Tipp ─────────
function relDay(ymd) { // „Heute“, „Morgen“ (in jeder Sprache vom Browser), sonst „Mo., 28. Dez.“
  const n = Math.round((fromYMD(ymd) - state.today) / 86400000);
  if (n < 2) try { const s = new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' }).format(n, 'day'); return s.charAt(0).toLocaleUpperCase(locale()) + s.slice(1); } catch { /* alter Browser */ }
  return fromYMD(ymd).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short' });
}
async function loadQuick() {
  const found = [];
  try {
    const { ok, data } = await api(`/api/availability?from=${toYMD(state.today)}&days=14`);
    const days = ok ? Object.keys(data.days || {}).filter((d) => data.days[d].free > 0).sort().slice(0, 2) : [];
    const res = await Promise.all(days.map((d) => api(`/api/slots?date=${d}`)));
    res.forEach((r, i) => {
      const free = r.ok ? r.data.slots.filter((s) => s.status === 'free') : [];
      if (!free.length) return;
      const later = free.find((s) => s.hour >= free[0].hour + 3) || free[1]; // zweiter Vorschlag etwas später am selben Tag
      [free[0], later].forEach((s) => { if (s) found.push({ date: days[i], hour: s.hour }); });
    });
  } catch { /* ohne Schnellwahl geht es über den Kalender */ }
  state.quick = found.slice(0, 3);
  renderQuick();
}
function renderQuick() {
  if (!state.quick) return; // lädt noch (Platzhalter)
  $('#quick').hidden = !state.quick.length || multi();
  $('#quickList').replaceChildren(...state.quick.map((q) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'quick-b' });
    b.append(Object.assign(document.createElement('span'), { textContent: relDay(q.date) }), ' ', Object.assign(document.createElement('strong'), { textContent: `${pad(q.hour)}:00` }));
    const loc = localHM(q.date, q.hour);
    if (loc) b.append(' ', Object.assign(document.createElement('small'), { textContent: t('local', { t: loc }) }));
    b.addEventListener('click', async () => {
      if (b.disabled) return;
      b.classList.add('chosen');
      const d = fromYMD(q.date);
      state.viewMonth = new Date(d.getFullYear(), d.getMonth(), 1);
      await selectDate(q.date);
      const slot = state.slotsData?.date === q.date && state.slotsData.slots.find((s) => s.hour === q.hour && s.status === 'free');
      const el = document.querySelector(`#slots .slot[data-hour="${q.hour}"]`);
      if (slot && el) chooseSlot(slot, el); else loadQuick(); // inzwischen vergeben: neue Vorschläge
      setTimeout(() => b.classList.remove('chosen'), 1200);
    });
    return b;
  }));
}

// ───────── Schritte / Panels ─────────
function setStep(n) {
  document.querySelectorAll('.steps li').forEach((li) => {
    const s = Number(li.dataset.step);
    li.classList.toggle('active', s === n);
    li.classList.toggle('done', s < n);
    if (s === n) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
  });
  document.dispatchEvent(new CustomEvent('vt:step', { detail: { n } }));
}

// Wartung: Kalender/Formular ausblenden; Verwalten (Verschieben, Zahlungsstatus) zeigt die Karte wieder
function setMaintenance(on) {
  $('#maintBox').hidden = !on;
  document.body.classList.toggle('maint', on);
}
// Barrierefreiheit: nach einem Panel-Wechsel den Fokus auf die Überschrift bzw. Zusammenfassung setzen,
// damit Tastatur- und Screenreader-Nutzer nicht am Seitenanfang landen.
function focusPanel(panel) {
  const target = [...panel.querySelectorAll('h2, h3, .summary')].find((el) => el.offsetParent);
  if (!target) return;
  target.setAttribute('tabindex', '-1');
  target.focus({ preventScroll: true });
}

// Hinscrollen und nachsehen, ob wir auch angekommen sind: Safari auf dem iPhone bricht weiches Scrollen ab, wenn sich die Seite
// gleichzeitig umbaut – man blieb mitten im Formular stehen. Sobald der Kunde selbst tippt oder scrollt, greifen wir nicht mehr ein.
let scrollJob = 0;
for (const ev of ['pointerdown', 'touchstart', 'wheel', 'keydown']) addEventListener(ev, () => { scrollJob++; }, { capture: true, passive: true });
function scrollToEl(el, { smooth = false } = {}) {
  if (!el) return;
  const job = ++scrollJob;
  const goal = () => Math.max(0, Math.min(Math.round(el.getBoundingClientRect().top + scrollY - 14), document.documentElement.scrollHeight - innerHeight));
  if (smooth && !reduceMotion) scrollTo({ top: goal(), behavior: 'smooth' }); else scrollTo(0, goal());
  let last = -1, n = 0;
  (function check() {
    setTimeout(() => {
      if (job !== scrollJob || ++n > 12) return;
      const off = Math.abs(scrollY - goal()) > 6;
      if (off && scrollY === last) scrollTo(0, goal()); // steht still, aber an der falschen Stelle
      last = scrollY;
      if (off || n < 4) check();
    }, 150);
  })();
}

let panelTimer = 0;
function showPanel(id) {
  clearTimeout(panelTimer); // Wechsel mitten im Wechsel: nur der letzte zählt
  document.querySelectorAll('.panel.leaving').forEach((p) => p.classList.remove('leaving'));
  const current = document.querySelector('.panel.active');
  const next = document.getElementById(id);
  if (current === next) return;
  const enter = () => { next.classList.add('active'); focusPanel(next); scrollToEl($('.steps')); }; // oben anfangen: Fortschritt, Termin, Leistung
  current?.classList.remove('active');
  if (!current || reduceMotion) { enter(); return; }
  current.classList.add('leaving');
  panelTimer = setTimeout(() => { current.classList.remove('leaving'); enter(); }, 280);
}

// ───────── Kalender ─────────
const isOpenDay = (d) => Boolean(state.config.openingHours[d.getDay()]);

function renderCalendar() {
  const vm = state.viewMonth;
  $('#monthLabel').textContent = vm.toLocaleDateString(locale(), { month: 'long', year: 'numeric' });

  const firstOfThis = new Date(state.today.getFullYear(), state.today.getMonth(), 1);
  const firstOfMax = new Date(state.maxDate.getFullYear(), state.maxDate.getMonth(), 1);
  $('#prevMonth').disabled = vm <= firstOfThis;
  $('#nextMonth').disabled = vm >= firstOfMax;

  const days = $('#days');
  days.replaceChildren();
  const inThis = vm.getTime() === firstOfThis.getTime();
  const from = inThis ? Math.max(1, state.today.getDate() - ((state.today.getDay() + 6) % 7)) : 1; // Montag dieser Woche
  const offset = from > 1 ? 0 : (vm.getDay() + 6) % 7; // Montag zuerst
  const count = new Date(vm.getFullYear(), vm.getMonth() + 1, 0).getDate();
  let i = 0;
  for (let k = 0; k < offset; k++) days.append(Object.assign(document.createElement('span'), { className: 'day blank' }));
  for (let d = from; d <= count; d++) {
    const date = new Date(vm.getFullYear(), vm.getMonth(), d);
    const ymd = toYMD(date);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'day';
    btn.textContent = d;
    btn.style.setProperty('--i', i++);
    btn.setAttribute('aria-label', fmtLong(date));
    const disabled = date < state.today || date > state.maxDate || !isOpenDay(date);
    btn.disabled = disabled;
    if (ymd === toYMD(state.today)) btn.classList.add('today');
    if (ymd === state.selectedDate) btn.classList.add('selected');
    btn.setAttribute('aria-pressed', ymd === state.selectedDate ? 'true' : 'false');
    if (!disabled) btn.addEventListener('click', () => selectDate(ymd, true));
    btn.dataset.ymd = ymd;
    days.append(btn);
  }
  paintAvailability();
}

// Kalenderfarben: grün = viele frei, gelb = mehr als 2 gebucht, rot = ausgebucht/nicht mehr verfügbar
state.avail = {};
async function paintAvailability() {
  const vm = state.viewMonth;
  const key = toYMD(vm);
  if (!state.avail[key]) {
    const count = new Date(vm.getFullYear(), vm.getMonth() + 1, 0).getDate();
    try {
      const r = await api(`/api/availability?from=${key}&days=${count}`);
      state.avail[key] = r.ok ? r.data.days || {} : {};
    } catch { state.avail[key] = {}; }
  }
  if (toYMD(state.viewMonth) !== key) return; // inzwischen weitergeblättert
  const map = state.avail[key];
  document.querySelectorAll('#days .day[data-ymd]').forEach((btn) => {
    const a = map[btn.dataset.ymd];
    btn.classList.remove('av-many', 'av-few', 'av-none');
    if (!a) return;
    const date = fromYMD(btn.dataset.ymd);
    const inRange = date >= state.today && date <= state.maxDate && isOpenDay(date);
    if (!inRange) return;
    if (a.free === 0) { btn.classList.add('av-none'); btn.disabled = true; }
    else btn.classList.add(a.booked > 2 ? 'av-few' : 'av-many');
    btn.setAttribute('aria-label', `${fmtLong(date)} – ${t(a.free === 0 ? 'availNone' : a.booked > 2 ? 'availFew' : 'availMany')}`);
  });
}

function changeMonth(delta) {
  state.viewMonth = new Date(state.viewMonth.getFullYear(), state.viewMonth.getMonth() + delta, 1);
  renderCalendar();
}

// ───────── Slots ─────────
async function selectDate(ymd, byUser = false) {
  state.selectedDate = ymd;
  state.selectedSlot = null;
  renderCalendar();
  setStep(2);

  const date = fromYMD(ymd);
  $('#slotsTitle').textContent = date.toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' });
  $('#slotsTitle').setAttribute('tabindex', '-1');
  $('#slotsTitle').focus({ preventScroll: true });
  $('#slotsSub').textContent = t('loadingSlots');

  const slots = $('#slots');
  slots.replaceChildren(...Array.from({ length: 6 }, () => Object.assign(document.createElement('div'), { className: 'skeleton' })));

  const { ok, data } = await api(`/api/slots?date=${ymd}`);
  if (state.selectedDate !== ymd) return;
  if (!ok) {
    slots.replaceChildren();
    $('#slotsSub').textContent = data.error || t('loadError');
    return;
  }
  state.slotsData = data;
  renderSlots(data);
  // Handy: die Uhrzeiten liegen unter dem Kalender – nach dem Tippen auf einen Tag hinscrollen
  if (byUser && matchMedia('(max-width: 820px)').matches) scrollToEl($('.slots-wrap'), { smooth: true });
}

function renderSlots(data) {
  const slots = $('#slots');
  slots.replaceChildren();
  const free = data.slots.filter((s) => s.status === 'free').length;
  const showTz = data.slots.some((s) => localHM(data.date, s.hour));
  $('#tzHint').hidden = !showTz;
  if (showTz) $('#tzHint').textContent = t('tzHint', { tz: USER_TZ });
  $('#slotsSub').textContent = data.closed ? t('closed') : free === 0 ? t('full') : t('slotsFree', { free, all: data.slots.length });

  data.slots.forEach((s, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `slot ${s.status}`;
    b.dataset.hour = s.hour;
    b.style.setProperty('--i', i);
    const strong = document.createElement('strong');
    strong.textContent = `${pad(s.hour)}:00`;
    const small = document.createElement('small');
    small.textContent = s.status === 'free' ? t('until', { t: `${pad(s.hour + 1)}:00` }) : s.status === 'booked' ? t('taken') : t('past');
    const tag = document.createElement('i');
    tag.className = 'tag';
    b.append(tag, strong, ' ', small);
    if (s.status !== 'free') b.setAttribute('aria-disabled', 'true');
    const loc = localHM(data.date, s.hour);
    if (loc && s.status === 'free') b.append(Object.assign(document.createElement('small'), { className: 'local', textContent: t('local', { t: loc }) }));

    if (s.status === 'free') {
      b.addEventListener('pointermove', (e) => {
        const r = b.getBoundingClientRect();
        b.style.setProperty('--mx', `${e.clientX - r.left}px`);
        b.style.setProperty('--my', `${e.clientY - r.top}px`);
      });
      b.addEventListener('click', () => chooseSlot(s, b));
    } else {
      b.addEventListener('click', () => { b.classList.remove('shake'); void b.offsetWidth; b.classList.add('shake'); });
    }
    slots.append(b);
  });
  refreshSlotMarks();
}

// Mehrere Fahrzeuge: bereits gewählte Termine im Raster markieren („Fahrzeug 2“)
function refreshSlotMarks() {
  document.querySelectorAll('#slots .slot[data-hour]').forEach((b) => {
    const k = multi() ? pickIndex(state.selectedDate, Number(b.dataset.hour)) : -1;
    b.classList.toggle('picked', k >= 0);
    if (b.classList.contains('free')) b.setAttribute('aria-pressed', k >= 0 ? 'true' : 'false');
    let tag = b.querySelector('.pick-tag');
    if (k < 0) { tag?.remove(); return; }
    if (!tag) { tag = Object.assign(document.createElement('small'), { className: 'pick-tag' }); b.append(tag); }
    tag.textContent = `✓ ${t('vehN', { n: k + 1 })}`;
  });
}
// Leiste über dem Kalender: Anzahl Fahrzeuge (1 = wie bisher) und Liste der gewählten Termine
function renderVehBar() {
  const bar = $('#vehBar');
  if (!bar || !state.config) return;
  const max = maxVeh();
  bar.hidden = Boolean(state.move) || max < 2;
  if (bar.hidden) { renderPre(); return; }
  if (state.count > max) setCount(max);
  const opts = Array.from({ length: max }, (_, k) => {
    const n = k + 1;
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'veh-opt', textContent: String(n) });
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(n === state.count));
    b.tabIndex = n === state.count ? 0 : -1;
    b.addEventListener('click', () => setCount(n));
    b.addEventListener('keydown', (e) => { // Pfeiltasten wie bei Radiobuttons (bei Arabisch links/rechts gespiegelt)
      const rtl = document.documentElement.dir === 'rtl';
      const d = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1, ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (!d) return;
      e.preventDefault();
      const next = Math.min(max, Math.max(1, state.count + d));
      setCount(next);
      $(`#vehSeg .veh-opt:nth-child(${next})`)?.focus();
    });
    return b;
  });
  $('#vehSeg').replaceChildren(...opts);
  $('#vehHint').hidden = state.count < 2;
  renderPicks();
  renderQuick();
  renderPre();
}
function setCount(n) {
  state.count = n;
  if (state.picks.length > n) state.picks = state.picks.slice(0, n);
  if (n === 1) state.picks = [];
  renderVehBar();
  refreshSlotMarks();
}
function renderPicks() {
  const box = $('#vehPicks');
  box.hidden = !multi();
  if (box.hidden) { box.replaceChildren(); return; }
  sortPicks();
  const done = state.picks.length >= state.count;
  const parts = [Object.assign(document.createElement('p'), { className: 'veh-status', textContent: done ? t('vehAllPicked', { n: state.count }) : t('vehPickNext', { i: state.picks.length + 1, n: state.count }) })];
  if (state.picks.length) {
    const list = Object.assign(document.createElement('ul'), { className: 'veh-list' });
    state.picks.forEach((p, i) => {
      const li = document.createElement('li');
      const x = Object.assign(document.createElement('button'), { type: 'button', className: 'veh-x', textContent: '✕' });
      x.setAttribute('aria-label', `${t('vehRemove')}: ${t('vehN', { n: i + 1 })}, ${shortWhen(p)}`);
      x.addEventListener('click', () => { state.picks.splice(i, 1); renderPicks(); refreshSlotMarks(); });
      li.append(Object.assign(document.createElement('b'), { textContent: t('vehN', { n: i + 1 }) }), ` ${shortWhen(p)}`, x);
      list.append(li);
    });
    parts.push(list);
  }
  if (done) {
    const next = Object.assign(document.createElement('button'), { type: 'button', className: 'primary veh-next' });
    next.append(Object.assign(document.createElement('span'), { className: 'label', textContent: `${t('vehNext')} →` }));
    next.addEventListener('click', goToForm);
    parts.push(next);
  }
  box.replaceChildren(...parts);
}
// Nach einem 409 (Termin inzwischen vergeben): gewählte Termine verwerfen, die nicht mehr frei sind
async function prunePicks() {
  const dates = [...new Set(state.picks.map((p) => p.date))];
  const free = {};
  await Promise.all(dates.map(async (d) => {
    const { ok, data } = await api(`/api/slots?date=${d}`);
    free[d] = ok ? new Set(data.slots.filter((s) => s.status === 'free').map((s) => s.hour)) : null;
  }));
  state.picks = state.picks.filter((p) => !free[p.date] || free[p.date].has(p.hour));
  renderPicks();
}

// Admin bekommt eine Push-Nachricht, wenn ein Termin ausgewählt wird (nur Datum, Uhrzeit, Leistung, Sprache)
const interestSent = new Set();
let interestCount = 0; // wievielte Terminauswahl in dieser Sitzung (für den Admin)
function notifyInterest(date, hour, stage = 'slot') {
  const k = `${stage} ${date} ${hour}`;
  if (interestSent.has(k) || [...interestSent].filter((x) => x.startsWith(stage + ' ')).length >= (stage === 'form' ? 2 : 3)) return;
  interestSent.add(k);
  if (stage === 'slot') interestCount++;
  fetch(API + '/api/interest', { method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: true,
    body: JSON.stringify({ date, hour, stage, n: interestCount, service: effSvc(0)?.id || checked('service'), lang }) }).catch(() => {});
}
// Zweite Meldung, sobald jemand anfängt, seinen Namen einzugeben (nur das Ereignis, nicht der Name)
['#firstName', '#lastName'].forEach((s) => $(s)?.addEventListener('input', (e) => {
  if (!state.move && state.selectedSlot && state.selectedDate && e.target.value.trim()) notifyInterest(state.selectedDate, state.selectedSlot.hour, 'form');
}));
function chooseSlot(slot, el) {
  if (multi()) { // mehrere Fahrzeuge: Termine sammeln (erneuter Klick entfernt), weiter sobald alle gewählt
    const k = pickIndex(state.selectedDate, slot.hour);
    if (k >= 0) { state.picks.splice(k, 1); renderPicks(); refreshSlotMarks(); return; }
    if (state.picks.length >= state.count) { toast(t('vehAllPicked', { n: state.count })); $('#vehPicks').scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'nearest' }); return; }
    state.selectedSlot = slot;
    state.picks.push({ date: state.selectedDate, hour: slot.hour });
    notifyInterest(state.selectedDate, slot.hour);
    renderPicks(); refreshSlotMarks();
    if (state.picks.length >= state.count) setTimeout(() => { if (multi() && state.picks.length >= state.count && $('#panel-pick').classList.contains('active')) goToForm(); }, reduceMotion ? 0 : 320);
    return;
  }
  state.selectedSlot = slot;
  if (!state.move) { notifyInterest(state.selectedDate, slot.hour); state.picks = [{ date: state.selectedDate, hour: slot.hour }]; }
  el.classList.add('chosen');
  setTimeout(() => {
    if (state.selectedSlot !== slot) return; // inzwischen einen anderen Tag angetippt
    if (state.move) { renderSummary($('#moveSummary')); $('#moveError').textContent = ''; showPanel('panel-move'); return; }
    goToForm();
  }, reduceMotion ? 0 : 220);
}
function goToForm() {
  sortPicks();
  if (state.picks.length) { state.selectedDate = state.picks[0].date; state.selectedSlot = { ...(state.selectedSlot || {}), hour: state.picks[0].hour }; }
  renderServices();
  updateFormState();
  renderSummary();
  document.dispatchEvent(new CustomEvent('vt:slot', { detail: { slot: state.selectedSlot } }));
  setStep(3);
  showPanel('panel-form');
}

function renderSummary(box = $('#summary')) {
  box.classList.remove('summary-multi');
  if (box.id === 'summary' && multi() && state.picks.length > 1) { // mehrere Fahrzeuge: alle Termine untereinander
    box.classList.add('summary-multi');
    const ul = Object.assign(document.createElement('ul'), { className: 'sum-list' });
    state.picks.forEach((p, i) => {
      const li = document.createElement('li');
      li.append(Object.assign(document.createElement('b'), { textContent: t('vehN', { n: i + 1 }) }),
        Object.assign(document.createElement('span'), { textContent: `${fmtLong(fromYMD(p.date))} · ${timeText(p.hour)} ${t('oclock')}`.trim() }));
      const lf = localFull(p.date, p.hour);
      if (lf) li.append(Object.assign(document.createElement('span'), { className: 'muted local-full', textContent: lf }));
      ul.append(li);
    });
    box.replaceChildren(ul);
    return;
  }
  const date = fromYMD(state.selectedDate);
  box.replaceChildren();
  const ico = document.createElement('div');
  ico.className = 'cal-ico';
  const m = document.createElement('b'); m.textContent = date.toLocaleDateString(locale(), { month: 'short' });
  const d = document.createElement('span'); d.textContent = date.getDate();
  ico.append(m, d);
  const txt = document.createElement('div');
  const s = document.createElement('strong'); s.textContent = `${timeText(state.selectedSlot.hour)} ${t('oclock')}`.trim();
  const sub = document.createElement('span'); sub.className = 'muted'; sub.textContent = fmtLong(date);
  txt.append(s, sub);
  const lf = localFull(state.selectedDate, state.selectedSlot.hour);
  if (lf) txt.append(Object.assign(document.createElement('span'), { className: 'muted local-full', textContent: lf }));
  box.append(ico, txt);
}

// ───────── Formular ─────────
const checked = (name) => document.querySelector(`input[name="${name}"]:checked`)?.value || '';

function renderCountries() {
  const sel = $('#country');
  const keep = sel.value || t('countryDefault');
  let names; try { names = new Intl.DisplayNames([lang], { type: 'region' }); } catch { names = { of: (c) => c }; }
  const list = (state.config.countries || []).map((c) => ({ c, n: names.of(c) || c })).sort((a, b) => a.n.localeCompare(b.n, locale()));
  sel.replaceChildren(Object.assign(document.createElement('option'), { value: '', textContent: t('chooseCountry') }),
    ...list.map(({ c, n }) => Object.assign(document.createElement('option'), { value: c, textContent: n })));
  sel.value = keep;
  updateStateField();
}
// Telefon: Ländervorwahl per Auswahl (Pflicht); folgt dem gewählten Land, bis der Kunde sie selbst ändert
const PHONE_CC = { AD: '376', AE: '971', AF: '93', AG: '1', AI: '1', AL: '355', AM: '374', AO: '244', AR: '54', AS: '1', AT: '43', AU: '61', AW: '297', AX: '358', AZ: '994', BA: '387', BB: '1', BD: '880', BE: '32', BF: '226', BG: '359', BH: '973', BI: '257', BJ: '229', BL: '590', BM: '1', BN: '673', BO: '591', BQ: '599', BR: '55', BS: '1', BT: '975', BW: '267', BY: '375', BZ: '501', CA: '1', CC: '61', CD: '243', CF: '236', CG: '242', CH: '41', CI: '225', CK: '682', CL: '56', CM: '237', CN: '86', CO: '57', CR: '506', CU: '53', CV: '238', CW: '599', CX: '61', CY: '357', CZ: '420', DE: '49', DJ: '253', DK: '45', DM: '1', DO: '1', DZ: '213', EC: '593', EE: '372', EG: '20', EH: '212', ER: '291', ES: '34', ET: '251', FI: '358', FJ: '679', FK: '500', FM: '691', FO: '298', FR: '33', GA: '241', GB: '44', GD: '1', GE: '995', GF: '594', GG: '44', GH: '233', GI: '350', GL: '299', GM: '220', GN: '224', GP: '590', GQ: '240', GR: '30', GT: '502', GU: '1', GW: '245', GY: '592', HK: '852', HN: '504', HR: '385', HT: '509', HU: '36', ID: '62', IE: '353', IL: '972', IM: '44', IN: '91', IQ: '964', IR: '98', IS: '354', IT: '39', JE: '44', JM: '1', JO: '962', JP: '81', KE: '254', KG: '996', KH: '855', KI: '686', KM: '269', KN: '1', KP: '850', KR: '82', KW: '965', KY: '1', KZ: '7', LA: '856', LB: '961', LC: '1', LI: '423', LK: '94', LR: '231', LS: '266', LT: '370', LU: '352', LV: '371', LY: '218', MA: '212', MC: '377', MD: '373', ME: '382', MF: '590', MG: '261', MH: '692', MK: '389', ML: '223', MM: '95', MN: '976', MO: '853', MP: '1', MQ: '596', MR: '222', MS: '1', MT: '356', MU: '230', MV: '960', MW: '265', MX: '52', MY: '60', MZ: '258', NA: '264', NC: '687', NE: '227', NF: '672', NG: '234', NI: '505', NL: '31', NO: '47', NP: '977', NR: '674', NU: '683', NZ: '64', OM: '968', PA: '507', PE: '51', PF: '689', PG: '675', PH: '63', PK: '92', PL: '48', PM: '508', PR: '1', PS: '970', PT: '351', PW: '680', PY: '595', QA: '974', RE: '262', RO: '40', RS: '381', RU: '7', RW: '250', SA: '966', SB: '677', SC: '248', SD: '249', SE: '46', SG: '65', SH: '290', SI: '386', SJ: '47', SK: '421', SL: '232', SM: '378', SN: '221', SO: '252', SR: '597', SS: '211', ST: '239', SV: '503', SX: '1', SY: '963', SZ: '268', TC: '1', TD: '235', TG: '228', TH: '66', TJ: '992', TK: '690', TL: '670', TM: '993', TN: '216', TO: '676', TR: '90', TT: '1', TV: '688', TW: '886', TZ: '255', UA: '380', UG: '256', US: '1', UY: '598', UZ: '998', VA: '39', VC: '1', VE: '58', VG: '1', VI: '1', VN: '84', VU: '678', WF: '681', WS: '685', XK: '383', YE: '967', YT: '262', ZA: '27', ZM: '260', ZW: '263' };
const LANG_CC = { de: 'DE', hr: 'HR', pl: 'PL', it: 'IT', es: 'ES', sq: 'AL', nl: 'NL', tr: 'TR' };
let phoneCcTouched = false;
const flag = (c) => String.fromCodePoint(...[...c].map((ch) => 0x1F1E6 + ch.charCodeAt(0) - 65));
function renderPhoneCc() {
  const sel = $('#phoneCc');
  const keep = sel.value || (PHONE_CC[$('#country').value] ? $('#country').value : LANG_CC[lang] || '');
  let names; try { names = new Intl.DisplayNames([lang], { type: 'region' }); } catch { names = { of: (c) => c }; }
  const list = Object.keys(PHONE_CC).map((c) => ({ c, n: names.of(c) || c })).sort((a, b) => a.n.localeCompare(b.n, locale()));
  sel.replaceChildren(Object.assign(document.createElement('option'), { value: '', textContent: '+ …' }),
    ...list.map(({ c, n }) => Object.assign(document.createElement('option'), { value: c, textContent: `${flag(c)} +${PHONE_CC[c]} ${n}` })));
  sel.value = keep;
  ccFace();
}
function ccFace() { const c = $('#phoneCc').value; $('#ccFace').textContent = PHONE_CC[c] ? `${flag(c)} +${PHONE_CC[c]}` : '+ …'; }
function followCountryCc() {
  const c = $('#country').value;
  if (!phoneCcTouched && PHONE_CC[c]) $('#phoneCc').value = c;
  ccFace();
}
// "+49 1701234567": eine selbst eingegebene internationale Nummer (+… oder 00…) hat Vorrang vor der Auswahl
function phoneValue() {
  const raw = $('#phone').value.trim().replace(/\(0\)/g, '');
  const zeroOk = ['39', '378', '225', '229', '241', '242']; // Italien, San Marino, Elfenbeinküste, Benin, Gabun, Kongo: die 0 gehört zur Nummer
  if (/^(\+|00)/.test(raw)) {
    const d = raw.replace(/^00/, '').replace(/\D/g, '');
    const own = Object.values(PHONE_CC).filter((c) => d.startsWith(c + '0')).sort((a, b) => b.length - a.length)[0];
    return d ? '+' + (own && !zeroOk.includes(own) ? own + d.slice(own.length).replace(/^0+/, '') : d) : '';
  }
  const cc = PHONE_CC[$('#phoneCc').value];
  let nat = raw.replace(/\D/g, '');
  if (!zeroOk.includes(cc)) nat = nat.replace(/^0+/, '');
  if (cc === '7' && nat.length === 11 && nat[0] === '8') nat = nat.slice(1); // 8 9xx … = +7 9xx …
  return cc && nat ? `+${cc} ${nat}` : '';
}
function updateStateField() {
  const need = (state.config?.stateRequired || []).includes($('#country').value);
  $('#stateField').hidden = !need;
}
// „Standard View“ / „Fullscreen View“ (in allen Sprachen englisch) nach vorne ziehen und orange hervorheben,
// damit man auf einen Blick sieht, welche Variante man wählt: „Fullscreen View: Installation MGU-Store …“
function serviceTitle(text) {
  const strong = document.createElement('strong');
  const m = text.match(/\s*\b(Standard View|Fullscreen View)\b/);
  if (!m) { strong.textContent = text; return strong; }
  const key = Object.assign(document.createElement('span'), { className: 'svc-key', lang: 'en' });
  key.append(Object.assign(document.createElement('bdi'), { textContent: m[1] }), ':');
  strong.append(key, ' ' + (text.slice(0, m.index) + text.slice(m.index + m[0].length)).replace(/\s+\(/, ' (').trim());
  return strong;
}
// Welche Leistungen stehen zur Auswahl? Zuerst nur die Hauptleistungen, der Rest erst nach „Weitere Leistungen anzeigen“:
//   iDrive 7/8: Standard + Fullscreen · unbekannt: dazu CarPlay für iDrive 3 bis 6
//   iDrive 3 bis 6: nie die 45-€-Freischaltung und Remote Start (gehört beides zu neueren BMW)
const OLD_SVC = 'carplay_id3_6', STORE_SVCS = ['mgu_standard', 'mgu_fullscreen'];
function serviceList(keep) {
  const all = (state.config.services || []).filter((s) => !s.base);
  const main = (s) => s.id === keep || STORE_SVCS.includes(s.id) || (s.id === OLD_SVC && state.gen !== 'neu');
  const list = state.svcOpen && state.gen !== 'alt' ? all : all.filter(main);
  return state.gen === 'neu' ? list.sort((a, b) => (a.id === OLD_SVC) - (b.id === OLD_SVC)) : list; // neuere BMW: das für ältere ganz unten
}
// Restliche Leistungen einblenden; Fokus auf die Auswahl bzw. die erste neue Leistung in der Liste von Fahrzeug i
function openServices(i = 0) {
  const radios = () => [...svcBoxEl(i).querySelectorAll('input[type="radio"]')];
  const before = radios().map((r) => r.value);
  state.svcOpen = true; renderServices(); updateFormState();
  const now = radios();
  (now.find((r) => r.checked) || now.find((r) => !before.includes(r.value)) || now[0])?.focus({ preventScroll: true });
}
// Leistungen als Radiobuttons in box (name: service bzw. service-1, service-2 … für weitere Fahrzeuge).
// Kombis (Store + Remote Start) sind keine eigenen Radiobuttons, sondern das Häkchen #rs-i unter der gewählten Store-Leistung.
function serviceOptions(box, name, keep, i = 0) {
  box.querySelectorAll('.service').forEach((el) => el.remove());
  const keepSvc = svcById(keep), keepBase = keepSvc?.base || keep;
  for (const s of serviceList(keepBase)) {
    const label = document.createElement('label');
    label.className = 'service';
    const input = Object.assign(document.createElement('input'), { type: 'radio', name, value: s.id, checked: s.id === keepBase });
    input.addEventListener('change', () => { box.classList.remove('invalid'); updateFormState(); });
    const dot = Object.assign(document.createElement('span'), { className: 'radio' });
    dot.setAttribute('aria-hidden', 'true');
    const nameEl = Object.assign(document.createElement('span'), { className: 'service-name' });
    nameEl.append(serviceTitle(svcLabel(s)));
    const note = s.notes?.[lang] || (s.note && window.I18N[lang]?.noteMguStore) || (lang === 'de' ? s.note : s.noteEn);
    if (note) nameEl.append(Object.assign(document.createElement('small'), { className: 'service-note', textContent: `ⓘ ${note}` }));
    label.append(input, dot, nameEl,
      Object.assign(document.createElement('span'), { className: 'service-price', textContent: `${s.price} €` }));
    box.append(label);
  }
  // „Remote Start dazu“: nur sichtbar, wenn es zur gewählten Store-Leistung eine Kombi gibt (Preis = Aufpreis, setzt updateFormState)
  const add = Object.assign(document.createElement('label'), { className: 'service service-addon', hidden: true });
  const cb = Object.assign(document.createElement('input'), { type: 'checkbox', id: `rs-${i}`, checked: Boolean(keepSvc?.base) });
  cb.addEventListener('change', updateFormState);
  const tick = Object.assign(document.createElement('span'), { className: 'box' });
  tick.setAttribute('aria-hidden', 'true');
  const nm = Object.assign(document.createElement('span'), { className: 'service-name' });
  nm.append(Object.assign(document.createElement('strong'), { textContent: `＋ ${t('addonRs')}` }),
    Object.assign(document.createElement('small'), { className: 'service-note', textContent: `ⓘ ${t('addonRsNote')}` }));
  add.append(cb, tick, nm, Object.assign(document.createElement('span'), { className: 'service-price' }));
  box.append(add);
}
// Fahrzeug 1 nutzt #services/#vin; bei mehreren Fahrzeugen je weiteres Fahrzeug ein eigener Block (Leistung + VIN)
function renderServices() {
  const box = $('#services');
  serviceOptions(box, 'service', effSvc(0)?.id || state.preService, 0);
  const vehLegend = (i) => (multi() && state.picks[i] ? `${t('vehN', { n: i + 1 })} · ${shortWhen(state.picks[i])} – ${t('chooseService')}` : t('chooseService'));
  const fold = Boolean(state.preService) && !state.svcOpen && !multi();
  box.classList.toggle('folded', fold);
  const more = !state.svcOpen && (fold || state.gen !== 'alt'), other = $('#otherSvc');
  other.hidden = !more; other.dataset.t = fold ? 'otherSvc' : 'moreSvc'; other.textContent = t(other.dataset.t);
  box.querySelector('legend').textContent = fold ? t('preSel') : vehLegend(0);
  const extra = $('#vehExtra');
  const keep = {}; // Auswahl und VIN beim Neuaufbau (z. B. Sprachwechsel) behalten
  extra.querySelectorAll('.veh-block').forEach((blk) => { const i = Number(blk.dataset.i); keep[i] = { svc: effSvc(i)?.id || '', vin: vinEl(i)?.value || '' }; });
  const n = multi() ? state.count : 1;
  extra.replaceChildren(...Array.from({ length: n - 1 }, (_, k) => {
    const i = k + 1;
    const blk = Object.assign(document.createElement('div'), { className: 'veh-block' });
    blk.dataset.i = i;
    const fs = Object.assign(document.createElement('fieldset'), { className: 'services', id: `services-${i}` });
    fs.append(Object.assign(document.createElement('legend'), { textContent: vehLegend(i) }));
    serviceOptions(fs, svcName(i), keep[i]?.svc || '', i);
    const field = Object.assign(document.createElement('div'), { className: 'field', id: `vinField-${i}`, hidden: true });
    const inp = Object.assign(document.createElement('input'), { id: `vin-${i}`, name: `vin-${i}`, maxLength: 20, autocomplete: 'off', spellcheck: false, placeholder: ' ', value: keep[i]?.vin || '' });
    inp.addEventListener('input', () => upper(inp));
    field.append(inp, Object.assign(document.createElement('label'), { htmlFor: `vin-${i}`, textContent: t('vin') }),
      Object.assign(document.createElement('small'), { className: 'hint', textContent: t('vinHint') }));
    blk.append(fs);
    if (more) { // auch bei weiteren Fahrzeugen: erst die Hauptleistungen
      const btn = Object.assign(document.createElement('button'), { type: 'button', className: 'ghost small other-svc', textContent: t('moreSvc') });
      btn.addEventListener('click', () => openServices(i));
      blk.append(btn);
    }
    blk.append(field);
    return blk;
  }));
}

// Zeigt/versteckt VIN, Zahlweise und Voraussetzungen passend zur Auswahl
function prepayChosen() {
  return state.config?.payEnabled && (checked('location') === 'remote' || (checked('location') === 'vorort' && ['online', 'anzahlung'].includes(checked('payMethod'))));
}
// Vor Ort mit Anzahlung: jetzt depositEur (30 €) online, Rest beim Termin mit Karte
const depositChosen = () => checked('location') === 'vorort' && checked('payMethod') === 'anzahlung';
const depositEur = (price) => Math.min(state.config?.depositEur || 30, price || 0);
// Welcher Zahlungsdienst kassiert? (gleiche Regel wie im Worker: EU → Stripe, USA/Kanada/Australien → SumUp)
function payProviderFor(country, price) {
  const r = state.config?.payRouting;
  if (!r) return '';
  const cheaper = !r.nonEu.includes(String(country || 'DE').toUpperCase()) && price >= r.stripeMin;
  if (r.stripe && (cheaper || !r.sumup)) return 'stripe';
  return r.sumup ? 'sumup' : '';
}
const BRAND = { stripe: 'stripe', sumup: 'SumUp' };
function setBrand(el, provider) {
  el.hidden = !BRAND[provider];
  el.className = 'pay-brand' + (provider ? ' pay-brand--' + provider : '');
  el.textContent = BRAND[provider] || '';
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', provider ? t('payWith', { p: provider === 'stripe' ? 'Stripe' : 'SumUp' }) : '');
}
function updateFormState() {
  const vs = vehicles();
  vs.forEach(({ i, svc }) => {
    const f = vinFieldEl(i);
    if (f) { f.hidden = !svc?.needsVin; const h = f.querySelector('.hint'); if (h) h.textContent = t(svc?.request && isRs(svc) ? 'vinHintRs' : 'vinHint'); }
    // Häkchen „Remote Start dazu“ direkt unter die gewählte Store-Leistung setzen (nur wenn es dazu eine Kombi gibt)
    const cb = document.getElementById(`rs-${i}`), add = cb?.closest('.service-addon');
    if (!add) return;
    const base = svcById(checked(svcName(i))), combo = base && comboOf(base.id);
    add.hidden = !combo;
    if (!combo) return;
    add.querySelector('.service-price').textContent = `+${combo.price - base.price} €`;
    const sel = svcBoxEl(i)?.querySelector(`input[name="${svcName(i)}"]:checked`)?.closest('.service');
    if (sel && sel.nextElementSibling !== add) sel.after(add);
  });
  const request = isRequest();
  const loc = checked('location');
  $('#payMethods').hidden = loc !== 'vorort' || !state.config.payEnabled;
  $('#requirements').hidden = loc !== 'remote';
  $('#reqUsb').hidden = !vs.some((v) => v.svc?.id === 'carplay_id3_6');
  $('#siteInfo').hidden = loc !== 'vorort';
  const pi = priceInfo(), price = pi.total;
  $('#bindingPrice').textContent = vs.length > 1
    ? `${pi.all ? ` · ${price} €${pi.disc ? ' ' + t('priceWas', { old: pi.list }) : ''}` : ''} · ${t('vehCountN', { n: vs.length })}`
    : pi.any ? ` · ${price} €${pi.disc ? ' ' + t('priceWas', { old: pi.list }) : ''}` : '';
  // Direkt über dem Kaufknopf: was gebucht wird und wann (§ 312j Abs. 2 BGB)
  $('#bindingSvc').textContent = vs.filter((v) => v.svc).map((v) => [svcLabel(v.svc), state.picks[v.i] ? shortWhen(state.picks[v.i]) : ''].filter(Boolean).join(' · ')).join('\n');
  couponMessage();
  const nothing = pi.all && price === 0; // Gutschein deckt alles
  const prepay = !nothing && (prepayChosen() || (!loc && state.config.payEnabled));
  const dep = depositChosen();
  // Anzahlung je Fahrzeug (30 €, höchstens der Preis); ohne gewählte Leistung zunächst 30 €
  const depSum = pi.items.reduce((s, x) => s + depositEur(x.svc ? x.price : 99), 0);
  const depVars = { dep: depSum, rest: Math.max(0, price - depSum) };
  $('#bindingTitle').textContent = t(request ? 'bindingTitleReq' : 'bindingTitle');
  $('#bindingText').textContent = request ? t((state.config.payEnabled ? 'bindingRequest' : 'bindingRequestSite') + (vs.some((v) => isRs(v.svc)) ? '' : 'Cp')) : t(dep ? 'bindingDeposit' : prepay ? 'bindingPrepay' : 'bindingOnSite',
    { min: state.config.paymentHoldMinutes || 30, h: state.config.rescheduleCutoffHours, ...depVars });
  if (nothing && !request) $('#bindingText').textContent = '';
  // mehrere Fahrzeuge: die Anzahlung gilt je Fahrzeug
  document.querySelector('[data-t="paySite"]').textContent = t('paySite').replace('30', depSum || 30);
  $('#submitLabel').textContent = request ? t('submitRequest') : t(dep && !nothing ? 'submitDeposit' : prepay ? 'submitPay' : 'submitSite', depVars);
  setBrand($('#submitBrand'), !request && prepay && loc ? payProviderFor($('#country').value, dep ? depVars.dep : price) : '');
}
function couponMessage() {
  const msg = $('#couponMsg'), c = state.coupon;
  if (!c) return;
  const pi = priceInfo();
  const applies = !pi.any || pi.items.some((x) => x.svc && couponFits(c, x.svc));
  const few = applies && couponTooFew();
  msg.textContent = t(few ? 'couponMinVeh' : applies ? 'couponOk' : 'couponNotForSvc', { code: c.code, amount: c.amount, n: c.minVehicles });
  msg.classList.toggle('bad', !applies || few);
}
async function applyCoupon() {
  const inp = $('#coupon'), msg = $('#couponMsg'), code = inp.value.trim().toUpperCase().replace(/\s/g, '');
  inp.value = code; inp.removeAttribute('aria-invalid'); msg.classList.remove('bad'); msg.textContent = '';
  state.coupon = null;
  if (code) {
    const { ok, data } = await api(`/api/coupon?code=${encodeURIComponent(code)}&lang=${lang}`);
    if (ok && data.code) state.coupon = data;
    else { inp.setAttribute('aria-invalid', 'true'); msg.classList.add('bad'); msg.textContent = data.error && data.error !== t('errServer') ? t('couponInvalid') : data.error || t('couponInvalid'); }
  }
  updateFormState();
}

function shake(el) { el.classList.remove('invalid'); void el.offsetWidth; el.classList.add('invalid'); }

function validate() {
  // Barrierefreiheit: fehlerhafte Felder per aria-invalid markieren und das erste davon fokussieren.
  document.querySelectorAll('#form [aria-invalid]').forEach((el) => el.removeAttribute('aria-invalid'));
  const focusFirst = (el) => {
    const target = el && (el.matches('input, select, textarea') ? el : el.querySelector('input:not([type=hidden]), select, textarea'));
    if (!target) return;
    scrollJob++; // eine noch laufende Korrektur vom Seitenwechsel beenden
    target.focus();
    const box = target.closest('.services, .requirements, .field, .consent') || target, r = box.getBoundingClientRect();
    if (r.top < 0 || r.bottom > innerHeight) box.scrollIntoView({ block: r.height > innerHeight ? 'start' : 'center' });
  };
  const err = (key, el, fields = [], vars) => {
    if (el) shake(el);
    fields.forEach((f) => f.setAttribute('aria-invalid', 'true'));
    $('#formError').textContent = t(key, vars);
    toast(t(key, vars), true); // die Meldung unten am Knopf ist nach dem Sprung zum Feld nicht mehr zu sehen
    focusFirst(fields[0] || el);
    return false;
  };
  // mehrere Fahrzeuge: für jedes Fahrzeug muss ein Termin gewählt sein (sonst zurück zur Terminauswahl)
  if (multi() && state.picks.length < state.count) { toast(t('vehPickNext', { i: state.picks.length + 1, n: state.count }), true); goBack(); return false; }
  // je Fahrzeug: Leistung gewählt, VIN gültig (falls nötig); keine VIN doppelt
  const vs = vehicles();
  for (const v of vs) if (!v.svc) return err('errService', svcBoxEl(v.i));
  const seen = new Map();
  for (const v of vs) {
    const field = vinFieldEl(v.i), vin = normVin(v.vin.value);
    field.classList.remove('invalid');
    if (!v.svc.needsVin) continue;
    if (!VIN_RE.test(vin)) { field.classList.add('invalid'); return err('errVin', null, [v.vin]); }
    if (seen.has(vin)) { field.classList.add('invalid'); return err('errVinDup', null, [v.vin]); }
    seen.set(vin, v.i);
  }
  if (couponTooFew() && vs.some((v) => couponFits(state.coupon, v.svc))) return err('couponMinVeh', null, [$('#coupon')], { code: state.coupon.code, n: state.coupon.minVehicles });
  const loc = checked('location');
  if (!loc) return err('errLocation', $('#locations'));
  if (loc === 'vorort' && state.config.payEnabled && !checked('payMethod')) return err('errPay', $('#payMethods'));
  if (loc === 'remote' && !$('#reqOk').checked) return err('errReq', $('#requirements'), [$('#reqOk')]);
  const first = $('#firstName'), last = $('#lastName'), email = $('#email');
  [first, last, email].forEach((el) => el.parentElement.classList.remove('invalid'));
  const badNM = [];
  for (const el of [first, last]) if (!/\p{L}/u.test(el.value)) { el.parentElement.classList.add('invalid'); badNM.push(el); }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.value.trim())) { email.parentElement.classList.add('invalid'); badNM.push(email); }
  if (badNM.length) return err('errNameMail', null, badNM);
  const ph = $('#phone'), cc = $('#phoneCc');
  [ph, cc].forEach((el) => el.parentElement.classList.remove('invalid'));
  const digits = phoneValue().replace(/\D/g, '');
  if (!/^(\+|00)/.test(ph.value.trim()) && !cc.value) { cc.parentElement.classList.add('invalid'); return err('errPhone', null, [cc]); }
  if (digits.length < 8 || digits.length > 15) { ph.parentElement.classList.add('invalid'); return err('errPhone', null, [ph]); }
  const noZip = (state.config?.noZip || []).includes($('#country').value);
  const addr = [['street', 3], ...(noZip && !$('#zip').value.trim() ? [] : [['zip', 3]]), ['city', 2], ['country', 2], ...(!$('#stateField').hidden ? [['state', 2]] : [])];
  addr.forEach(([id]) => $('#' + id).parentElement.classList.remove('invalid'));
  const bad = addr.filter(([id, min]) => $('#' + id).value.trim().length < min);
  if (bad.length) { bad.forEach(([id]) => $('#' + id).parentElement.classList.add('invalid')); return err('errAddress', null, bad.map(([id]) => $('#' + id))); }
  if (!$('#earlyStart').checked) return err('errEarlyStart', null, [$('#earlyStart')]);
  if (!$('#terms').checked) return err('errTerms', null, [$('#terms')]);
  return true;
}

function resetSubmit() { const btn = $('#submitBtn'); btn.disabled = false; btn.classList.remove('loading'); if (state.config) updateFormState(); }
async function submit(e) {
  e.preventDefault();
  $('#formError').textContent = '';
  if (!validate()) return;

  const btn = $('#submitBtn');
  btn.disabled = true; btn.classList.add('loading');
  const loc = checked('location');
  const vs = vehicles();
  const payload = {
    date: state.picks[0]?.date || state.selectedDate,
    hour: state.picks[0]?.hour ?? state.selectedSlot?.hour,
    service: vs[0].svc.id, // ggf. Kombi mit Remote Start
    vin: $('#vin').value,
    // mehrere Fahrzeuge: je Fahrzeug Termin, Leistung und VIN (Fahrzeug 1 = frühester Termin)
    ...(vs.length > 1 ? { items: state.picks.map((p, i) => ({ date: p.date, hour: p.hour, service: vs[i].svc.id, vin: vs[i].vin.value })) } : {}),
    location: loc,
    payMethod: loc === 'vorort' ? checked('payMethod') || 'anzahlung' : 'online',
    requirements: loc === 'remote' ? $('#reqOk').checked : undefined,
    firstName: $('#firstName').value.trim(),
    lastName: $('#lastName').value.trim(),
    name: `${$('#firstName').value.trim()} ${$('#lastName').value.trim()}`.trim(),
    email: $('#email').value,
    phone: phoneValue(),
    street: $('#street').value,
    zip: $('#zip').value,
    city: $('#city').value,
    country: $('#country').value,
    state: $('#state').value,
    tz: USER_TZ,
    note: $('#note').value,
    consent: true, // kein Häkchen mehr: Datenschutzhinweis steht als Link im Formular (Art. 6 Abs. 1 lit. b DSGVO, keine Einwilligung nötig)
    coupon: state.coupon ? (vs.some((v) => couponFits(state.coupon, v.svc)) ? state.coupon.code : '') : $('#coupon').value.trim(),
    terms: $('#terms').checked,
    softwareNote: $('#terms').checked, // Software-Hinweis steht jetzt im AGB-Häkchen (eigenes Häkchen entfernt)
    lang,
  };
  const { ok, status, data } = await api('/api/bookings', { method: 'POST', body: JSON.stringify(payload) });

  if (ok && data.pending && data.payUrl) { // Erst bezahlen, dann ist der Termin bestätigt
    $('#submitLabel').textContent = t('payRedirect'); $('#submitBrand').hidden = true;
    try { sessionStorage.setItem('vt-pending', data.code); } catch { /* egal */ }
    location.href = data.payUrl;
    return;
  }
  btn.disabled = false; btn.classList.remove('loading');
  if (ok) {
    state.coupon = null; $('#couponMsg').textContent = ''; $('#form').reset(); $('#country').value = t('countryDefault'); phoneCcTouched = false;
    state.picks = []; state.count = 1; renderVehBar(); renderServices();
    renderPhoneCc(); updateStateField(); updateFormState(); return success(data);
  }
  if (status === 409) { toast(t('errTaken'), true); if (multi()) await prunePicks(); refreshAvail(); goBack(); return; }
  $('#formError').textContent = data.error || t('errBooking');
}

function success(b, { moved = false } = {}) {
  state.done = [b, moved];
  renderDone(b, moved);
  setStep(4);
  document.querySelectorAll('.steps li').forEach((li) => li.classList.add('done'));
  showPanel('panel-done');
  document.dispatchEvent(new CustomEvent('vt:done', { detail: { name: b.name, moved } }));
  if (!reduceMotion && !moved && !(b.request)) setTimeout(confetti, 450);
}
function renderDone(b, moved) {
  const date = fromYMD(b.date);
  const svc = svcById(b.service);
  const grp = !moved && Array.isArray(b.group) && b.group.length > 1 ? b.group : null;
  const req = !moved && Boolean(b.request); // Remote-Start-Anfrage: noch nicht bestätigt, bezahlt wird nach unserer Freigabe
  $('#doneTitle').textContent = t(moved ? 'movedTitle' : req ? 'reqDoneTitle' : 'doneTitle');
  const list = $('#doneList');
  list.hidden = !grp;
  list.replaceChildren();
  if (moved) {
    $('#doneText').textContent = t('movedText', { date: fmtLong(date), time: timeText(b.hour), service: svc ? svcLabel(svc) : b.serviceLabel });
  } else if (grp) { // mehrere Fahrzeuge: alle Termine mit Leistung, Preis und Code
    const dep = b.depositTotal;
    $('#doneText').textContent = req ? t('reqDoneTextMulti', { name: b.name, n: grp.length }) : t('doneTextMulti', { name: b.name, n: grp.length })
      + (b.paid ? t('donePaid') : dep?.paid ? t('doneDeposit', { dep: dep.amount, rest: dep.rest }) : b.payMethod === 'vorort' ? t('doneSite') : '');
    grp.forEach((g, i) => {
      const s = svcById(g.service);
      const li = document.createElement('li');
      li.append(Object.assign(document.createElement('b'), { textContent: t('vehN', { n: i + 1 }) }),
        Object.assign(document.createElement('span'), { textContent: `${fmtLong(fromYMD(g.date))} · ${timeText(g.hour)} ${t('oclock')}`.trim() }),
        Object.assign(document.createElement('span'), { className: 'muted', textContent: `${s ? svcLabel(s) : g.serviceLabel} · ${g.price} €${g.vin ? ` · ${t('vinLabel')} ${g.vin}` : ''}` }),
        Object.assign(document.createElement('code'), { textContent: g.code }));
      const lf = localFull(g.date, g.hour);
      if (lf) li.append(Object.assign(document.createElement('span'), { className: 'muted local-full', textContent: lf }));
      list.append(li);
    });
  } else {
    $('#doneText').textContent = req ? t('reqDoneText', { name: b.name, date: fmtLong(date), time: `${pad(b.hour)}:00`, service: svc ? svcLabel(svc) : b.serviceLabel, price: `${b.price} €` })
      + (localFull(b.date, b.hour) ? ` ${localFull(b.date, b.hour)}.` : '')
      : t('doneText', { name: b.name, date: fmtLong(date), time: timeText(b.hour), service: svc ? svcLabel(svc) : b.serviceLabel, price: `${b.price} €` })
      + (localFull(b.date, b.hour) ? ` ${localFull(b.date, b.hour)}.` : '')
      + (b.paid ? t('donePaid') : b.deposit?.paid ? t('doneDeposit', { dep: b.deposit.amount, rest: b.deposit.rest }) : b.payMethod === 'vorort' ? t('doneSite') : '');
  }
  $('#yourCodeLabel').textContent = t(grp ? 'yourCodes' : 'yourCode');
  // Deutlicher Hinweis, ins Postfach zu schauen (Remote: dort steht auch der AnyDesk-Download)
  const mailOn = state.config.mailEnabled !== false;
  $('#doneMailBox').hidden = !mailOn;
  if (mailOn) {
    $('#doneMailTitle').textContent = t('doneMailTitle');
    $('#doneMailText').textContent = req ? t('reqDoneMail') : t('doneMailText') + (b.location === 'vorort' ? '' : t('doneMailRemote'));
  }
  $('#doneHint').textContent = req ? t('reqDoneHint') : t('doneHint', { h: state.config.rescheduleCutoffHours });
  $('#icsLink').hidden = req; // Kalendereintrag erst, wenn der Termin fest gebucht ist
  $('#doneCode').textContent = grp ? grp.map((g) => g.code).join(' · ') : b.code;
  $('#doneCode').classList.toggle('multi', Boolean(grp));
  $('#icsLink').href = `${API}/api/bookings/${b.code}.ics`; // bei mehreren Fahrzeugen: alle Termine in einer Datei
}

// ───────── Zahlung ausstehend / Rücksprung von SumUp ─────────
// Zahlungsfrist: heute nur Uhrzeit, sonst mit Tag (freigegebene Remote-Start-Anfrage: bis zu 48 h)
function holdText(iso) {
  const hu = iso ? new Date(iso) : null;
  if (!hu) return '–';
  return hu.toDateString() === new Date().toDateString() ? hu.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
    : hu.toLocaleString(locale(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
// Während wir beim Zahlungsdienst nachfragen
function showChecking() {
  $('#panel-pay').classList.add('checking');
  setStep(3);
  showPanel('panel-pay');
}
function showPending(b) {
  const waiting = $('#panel-pay').classList.contains('checking') && $('#panel-pay').classList.contains('active');
  state.pending = b;
  $('#panel-pay').classList.remove('checking');
  renderPending();
  setStep(3);
  showPanel('panel-pay');
  if (waiting) focusPanel($('#panel-pay'));
}
function renderPending() {
  const b = state.pending;
  const svc = svcById(b.service);
  const until = holdText(b.holdUntil);
  $('#payPendingText').textContent = Array.isArray(b.group) && b.group.length > 1
    ? t('payPendingMulti', { n: b.group.length, price: `${b.due} €`, until })
    : t('payPendingText', { date: fmtLong(fromYMD(b.date)), time: `${pad(b.hour)}:00`, price: `${b.price ?? svc?.price} €`, until });
  $('#payPendingLink').href = b.payUrl || '#';
  $('#payPendingLink').hidden = !b.payUrl;
  setBrand($('#payPendingBrand'), b.payUrl ? b.payProvider : '');
}

const forgetPending = () => { state.pending = null; try { sessionStorage.removeItem('vt-pending'); } catch { /* egal */ } };
async function checkPayment(code, { tries = 1, manage = false } = {}) {
  for (let i = 1; ; i++) {
    const { ok, status, data } = await api(`/api/bookings/${code}`);
    const noAnswer = !ok && (!status || status === 429 || status >= 500); // Netz oder Server kurz weg: sagt nichts über die Buchung
    if (!ok && !noAnswer) { forgetPending(); toast(data.expired ? t('payExpired') : data.error || t('notFound'), true); showPanel('panel-pick'); setStep(1); return; }
    if (ok && !data.pending) { forgetPending(); success(data); return; }
    if (i < tries) { await new Promise((r) => setTimeout(r, 2000)); continue; }
    if (ok) { showPending(data); return data; }
    toast(data.error || t('errServer'), true);
    if (manage) { showPanel('panel-pick'); setStep(1); $('#codeInput').value = code; if (!$('#manage').open) $('#manage').showModal(); $('#lookupResult').textContent = data.error || t('errServer'); } // Code bleibt stehen, „Suchen“ prüft erneut
    return;
  }
}

function goBack() {
  setStep(state.selectedDate ? 2 : 1);
  renderPre();
  showPanel('panel-pick');
  if (state.selectedDate) selectDate(state.selectedDate);
}

function restart() {
  state.selectedSlot = null;
  state.picks = [];
  renderVehBar();
  refreshAvail();
  goBack();
}
// Nach einer Buchung oder einem vergebenen Termin: Kalenderfarben und Schnellwahl neu laden
function refreshAvail() { state.avail = {}; renderCalendar(); loadQuick(); }

// ───────── Verwalten ─────────
async function lookup() {
  const code = $('#codeInput').value.trim().toUpperCase();
  const out = $('#lookupResult');
  out.replaceChildren();
  if (!/^[A-F0-9]{8}$/.test(code)) { out.textContent = t('codeFormat'); return; }
  const run = (state.lookup = (state.lookup || 0) + 1);
  const { ok, data } = await api(`/api/bookings/${code}`);
  if (run !== state.lookup) return;
  out.replaceChildren();
  if (!ok) { out.textContent = data.error || t('notFound'); return; }
  const svc = svcById(data.service);

  const p = document.createElement('p');
  p.textContent = `${data.name} · ${fmtLong(fromYMD(data.date))}, ${timeText(data.hour)} ${t('oclock')}`.trim()
    + (svc ? ` · ${svcLabel(svc)} (${data.price} €)` : '')
    + (data.vin ? ` · ${t('vinLabel')}: ${data.vin}` : '');
  const status = document.createElement('p');
  status.className = 'pay-state' + (data.paid ? ' paid' : '');
  status.textContent = data.request ? t('requestState') : data.pending ? t('pendingState') + (data.holdUntil ? ` · ${t('payUntilShort', { t: holdText(data.holdUntil) })}` : '') : data.paid ? t('paid') : data.deposit?.paid ? t('depositState', { dep: data.deposit.amount, rest: data.deposit.rest }) : data.payMethod === 'vorort' ? t('paySiteState') : t('notPaid');
  if (data.deposit?.paid) status.classList.add('paid');
  out.append(p, status);
  if (Array.isArray(data.group) && data.group.length > 1) // Teil einer Buchung mit mehreren Fahrzeugen (gemeinsam bezahlt)
    out.append(Object.assign(document.createElement('p'), { className: 'muted small-text', textContent: t('groupNote', { n: data.group.length }) }));
  if (data.request) return; // Anfrage: noch nichts zu bezahlen, kein Kalender, kein Verschieben

  if (data.payUrl && (data.pending || data.payMethod !== 'vorort')) {
    const pay = Object.assign(document.createElement('a'), { className: 'primary pay-btn', href: data.payUrl });
    const lbl = Object.assign(document.createElement('span'), { className: 'label' });
    const brand = document.createElement('span');
    const grpDue = Array.isArray(data.group) && data.group.length > 1 && data.due ? ` · ${data.due} €` : ''; // Gruppe: Knopf bezahlt alle offenen Fahrzeuge zusammen
    lbl.append(t('payOnlineNow') + grpDue, brand);
    setBrand(brand, data.payProvider);
    pay.append(lbl);
    out.append(pay);
  }
  if (data.pending) return;
  const cal = Object.assign(document.createElement('a'), { className: 'ghost cal-btn', href: `${API}/api/bookings/${code}.ics`, textContent: t('calSave') });
  cal.download = '';
  out.append(cal);
  if (data.canReschedule) {
    const mv = Object.assign(document.createElement('button'), { type: 'button', className: 'ghost move-btn', textContent: t('moveBtn') });
    mv.addEventListener('click', () => startMove(data));
    out.append(mv);
  } else {
    out.append(Object.assign(document.createElement('p'), { className: 'muted small-text', textContent: t('moveTooLate', { h: state.config.rescheduleCutoffHours }) }));
  }
}

// ───────── Verschieben ─────────
function startMove(b) {
  state.move = b;
  renderVehBar();
  $('#manage').close();
  renderMove();
  $('#moveBanner').hidden = false;
  state.selectedSlot = null;
  setStep(1);
  showPanel('panel-pick');
  if (state.selectedDate) selectDate(state.selectedDate);
  scrollToEl($('.steps'));
}
function renderMove() {
  const b = state.move, svc = svcById(b.service);
  const vars = { service: svc ? svcLabel(svc) : b.serviceLabel, date: fmtLong(fromYMD(b.date)), time: `${pad(b.hour)}:00` };
  $('#moveBannerText').textContent = t('moveBanner', vars);
  $('#moveFrom').textContent = t('moveFrom', { ...vars, time: timeText(b.hour) });
}

function endMove() {
  state.move = null;
  renderVehBar();
  $('#moveBanner').hidden = true;
  goBack();
}

async function confirmMove() {
  const btn = $('#moveBtn');
  btn.disabled = true; btn.classList.add('loading');
  const { ok, status, data } = await api(`/api/bookings/${state.move.code}`, {
    method: 'PATCH', body: JSON.stringify({ date: state.selectedDate, hour: state.selectedSlot.hour, lang }),
  });
  btn.disabled = false; btn.classList.remove('loading');
  if (!ok) {
    if (status === 409) { toast(data.error || t('moveTaken'), true); refreshAvail(); goBack(); return; }
    $('#moveError').textContent = data.error || t('moveFail');
    return;
  }
  state.move = null;
  renderVehBar();
  $('#moveBanner').hidden = true;
  success(data, { moved: true });
  toast(t('movedToast'));
}

// ───────── Konfetti ─────────
function confetti() {
  const c = $('#confetti');
  const ctx = c.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  c.width = innerWidth * dpr; c.height = innerHeight * dpr;
  ctx.scale(dpr, dpr);
  const colors = ['#E9A15B', '#F2B57A', '#C9783A', '#A8652A', '#EEF0F3', '#ffffff'];
  const parts = Array.from({ length: 160 }, () => ({
    x: innerWidth / 2 + (Math.random() - 0.5) * 120,
    y: innerHeight * 0.45,
    vx: (Math.random() - 0.5) * 16,
    vy: -Math.random() * 16 - 6,
    w: 6 + Math.random() * 6, h: 8 + Math.random() * 8,
    r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.3,
    color: colors[(Math.random() * colors.length) | 0],
  }));
  const start = performance.now();
  (function frame(now) {
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    const life = (now - start) / 3000;
    parts.forEach((p) => {
      p.vy += 0.38; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.r += p.vr;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - life);
      ctx.translate(p.x, p.y); ctx.rotate(p.r);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.r * 2)));
      ctx.restore();
    });
    if (life < 1) requestAnimationFrame(frame);
    else ctx.clearRect(0, 0, innerWidth, innerHeight);
  })(start);
}

function setToday() {
  state.today = fromYMD(state.config.today);
  state.maxDate = new Date(state.today); state.maxDate.setDate(state.maxDate.getDate() + state.config.bookingHorizonDays);
}
// Tab war länger im Hintergrund (Handy über Nacht): „Heute/Morgen“ und freie Termine auffrischen
let freshAt = Date.now();
async function refreshIfOld() {
  if (document.visibilityState !== 'visible' || !state.config || state.config.maintenance || Date.now() - freshAt < 5 * 60_000) return;
  freshAt = Date.now();
  const { ok, data } = await api('/api/config');
  if (!ok || data.maintenance) return;
  state.config = data;
  setToday();
  refreshAvail();
  if (state.selectedDate && $('#panel-pick').classList.contains('active')) { if (fromYMD(state.selectedDate) >= state.today) selectDate(state.selectedDate); }
}
document.addEventListener('visibilitychange', refreshIfOld);

// ───────── Init ─────────
async function init() {
  const qs = new URLSearchParams(location.search);
  const code = (qs.get('code') || '').toUpperCase(), z = qs.get('zahlung');
  applyLang(qs.get('lang') || AUTO_LANG, { persist: false });
  $('#langSelect').addEventListener('change', (e) => applyLang(e.target.value));
  if (/^[A-F0-9]{8}$/.test(code) && ['zurueck', 'abbruch'].includes(z)) showChecking(); // von der Bezahlseite zurück: nicht erst den leeren Kalender zeigen
  if (qs.get('leistung')) $('#preSvc').hidden = false; // Platz gleich reservieren, Text folgt mit der Konfiguration
  $('#year').textContent = new Date().getFullYear();

  let cfg = await api('/api/config');
  for (let i = 1; !cfg.ok; i++) { if (i > 2) $('#bootError').hidden = false; await new Promise((r) => setTimeout(r, Math.min(1200 * i, 8000))); cfg = await api('/api/config'); }
  $('#bootError').hidden = true;
  const { data } = cfg;
  state.config = data;
  // Wartung: komplette Terminseite gesperrt (nur Hinweis + Sprachwahl), nichts weiter initialisieren
  if (data.maintenance) {
    setMaintenance(true);
    return;
  }
  const pre = qs.get('leistung');
  if (pre && data.services.some((s) => s.id === pre)) state.preService = pre;
  else $('#preSvc').hidden = true;
  state.gen = state.preService ? (pre === OLD_SVC ? 'alt' : 'neu') : qs.get('idrive') === '7-8' ? 'neu' : '';
  setToday();
  state.viewMonth = new Date(state.today.getFullYear(), state.today.getMonth(), 1);
  $('#brandName').textContent = data.businessName;
  applyLang(lang, { persist: false });
  loadQuick();
  $('#otherSvc').addEventListener('click', () => openServices());

  $('#prevMonth').addEventListener('click', () => changeMonth(-1));
  $('#nextMonth').addEventListener('click', () => changeMonth(1));
  $('#form').addEventListener('submit', submit);
  $('#form').addEventListener('change', updateFormState);
  for (const ev of ['input', 'change']) $('#form').addEventListener(ev, (e) => {
    e.target.removeAttribute('aria-invalid');
    for (let el = e.target.closest('.invalid'); el; el = el.parentElement?.closest('.invalid')) el.classList.remove('invalid');
  });
  $('#country').addEventListener('change', () => { updateStateField(); followCountryCc(); updateFormState(); });
  $('#phoneCc').addEventListener('change', () => { phoneCcTouched = true; ccFace(); });
  $('#couponBtn').addEventListener('click', applyCoupon);
  $('#coupon').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); applyCoupon(); } });
  $('#coupon').addEventListener('input', () => { if (state.coupon) { state.coupon = null; $('#couponMsg').textContent = ''; updateFormState(); } });
  $('#vin').addEventListener('input', () => upper($('#vin')));
  $('#backBtn').addEventListener('click', goBack);
  $('#againBtn').addEventListener('click', restart);
  $('#copyBtn').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('#doneCode').textContent); toast(t('copied')); }
    catch { toast(t('copyFail'), true); }
  });
  $('#manageBtn').addEventListener('click', () => {
    $('#lookupResult').replaceChildren(); $('#codeInput').value = ''; $('#manageMsg').textContent = '';
    $('#manage').showModal();
  });
  $('#lookupBtn').addEventListener('click', lookup);
  $('#codeInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') lookup(); });
  $('#moveBtn').addEventListener('click', confirmMove);
  $('#moveBackBtn').addEventListener('click', goBack);
  $('#payBackBtn').addEventListener('click', async (e) => {
    const btn = e.currentTarget, code = state.pending?.code;
    btn.disabled = true;
    const { data } = code ? await api(`/api/bookings/${code}/release`, { method: 'POST' }) : { data: {} };
    btn.disabled = false;
    if (data.paid) { checkPayment(code); return; } // war doch schon bezahlt
    forgetPending(); resetSubmit(); restart();
  });
  $('#moveCancel').addEventListener('click', endMove);
  $('#payRecheck').addEventListener('click', async () => {
    if (!state.pending) return;
    toast(t('payChecking'));
    const still = await checkPayment(state.pending.code, { tries: 2 });
    if (still) toast(t('payNotYet'), true);
  });

  // Links aus der Mail bzw. Rücksprung von SumUp: ?code=XXXXXXXX[&zahlung=zurueck|fehler|aus|abgelaufen]
  const note = { fehler: 'payFail', aus: 'payOff', abgelaufen: 'payExpired', anfrage: 'payRequest' }[z] || ''; // anfrage: Zahlungslink vor unserer Freigabe geöffnet
  if (note) toast(t(note), true);
  // Zurück-Taste von der SumUp-Seite: offene Reservierung erkennen und Status zeigen
  let open = '';
  try { open = sessionStorage.getItem('vt-pending') || ''; } catch { /* egal */ }
  if (!code && /^[A-F0-9]{8}$/.test(open)) { await checkPayment(open, { tries: 1 }); }
  addEventListener('pageshow', (e) => { if (e.persisted) { resetSubmit(); let c = ''; try { c = sessionStorage.getItem('vt-pending') || ''; } catch { /* egal */ } if (c) checkPayment(c, { tries: 1 }); } });
  if (/^[A-F0-9]{8}$/.test(code)) {
    history.replaceState(null, '', location.pathname + langQuery());
    if (z === 'zurueck' || z === 'abbruch') { // nach der Zahlung: bestätigen, sobald Stripe/SumUp die Zahlung meldet (abgebrochen: nicht warten)
      await checkPayment(code, { tries: z === 'abbruch' ? 1 : 4, manage: true });
      return;
    }
    if (z !== 'abgelaufen') {
      $('#codeInput').value = code;
      $('#manage').showModal();
      $('#manageMsg').textContent = note ? t(note) : ''; // der Toast läge hinter dem Fenster
      lookup();
    }
  }
}

init();
