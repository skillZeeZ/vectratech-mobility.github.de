'use strict';

const $ = (s) => document.querySelector(s);
const pad = (n) => String(n).padStart(2, '0');
const fromYMD = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const toYMD = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fmtDay = (ymd) => fromYMD(ymd).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

const state = { scope: 'upcoming', bookings: [], cancellations: [], cancelReason: 'storniert', info: null, mailEnabled: false };

// Login-Token liegt nur in diesem Browser-Tab (sessionStorage) und läuft nach 12 h ab.
const API = window.TERMIN_API;
const TOKEN_KEY = 'vt_admin_token';
// „Angemeldet bleiben“ speichert die Sitzung dauerhaft (localStorage), sonst nur bis zum Schließen (sessionStorage)
const getToken = () => {
  try {
    const t = localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY) || '';
    if (t && Number(t.split('.')[0]) < Date.now()) { setToken(''); return ''; } // abgelaufen
    return t;
  } catch { return ''; }
};
const setToken = (t, remember = false) => {
  try {
    localStorage.removeItem(TOKEN_KEY); sessionStorage.removeItem(TOKEN_KEY);
    if (t) (remember ? localStorage : sessionStorage).setItem(TOKEN_KEY, t);
  } catch { /* egal */ }
};

async function rawFetch(path, opts = {}) {
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  const t = getToken();
  if (t) headers.Authorization = `Bearer ${t}`;
  return fetch(API + path, { ...opts, headers });
}

async function api(path, opts = {}) {
  let res;
  try { res = await rawFetch(path, opts); }
  catch { return { ok: false, status: 0, data: { error: 'Server nicht erreichbar.' } }; }
  let data = {};
  try { data = await res.json(); } catch { /* leer */ }
  if (res.status === 401 && !path.endsWith('/login')) { setToken(''); showLogin(); }
  return { ok: res.ok, status: res.status, data };
}

// ───────── CSV-Export: Einnahmen (Buchhaltung, nach Zahlungsdatum) oder Buchungsübersicht (nach Termindatum), mit Zeitraum ─────────
const csvState = { type: 'einnahmen' };
const deDay = (ymd) => (ymd ? ymd.split('-').reverse().join('.') : '');
function csvSpan(range = $('#csvRange').value) {
  const now = new Date(), y = now.getFullYear(), mo = now.getMonth(), q = Math.floor(mo / 3) * 3;
  const span = (a, b) => [toYMD(a), toYMD(b)];
  switch (range) {
    case 'month': return span(new Date(y, mo, 1), new Date(y, mo + 1, 0));
    case 'prevMonth': return span(new Date(y, mo - 1, 1), new Date(y, mo, 0));
    case 'quarter': return span(new Date(y, q, 1), new Date(y, q + 3, 0));
    case 'prevQuarter': return span(new Date(y, q - 3, 1), new Date(y, q, 0));
    case 'year': return span(new Date(y, 0, 1), new Date(y, 11, 31));
    case 'prevYear': return span(new Date(y - 1, 0, 1), new Date(y - 1, 11, 31));
    case 'custom': return [$('#csvFrom').value, $('#csvTo').value];
    default: return ['', ''];
  }
}
function renderCsvDlg() {
  document.querySelectorAll('#csvType .seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.type === csvState.type));
  $('#csvHint').textContent = csvState.type === 'einnahmen'
    ? 'Für die Buchhaltung: jede eingegangene Zahlung eine Zeile, nach Zahlungsdatum – online (Stripe/SumUp), vor Ort kassiert und Zahlungslinks, auch von später stornierten Buchungen (markiert). Beträge brutto, vor Gebühren der Zahlungsanbieter; Erstattungen sind nicht erfasst. Zum Abgleich: Auszahlungen bei Stripe/SumUp.'
    : 'Alle Termine im Zeitraum (nach Termindatum) mit Status, Leistung, Preis, Zahlungen und Kundendaten – ohne blockierte Zeiten.';
  const custom = $('#csvRange').value === 'custom';
  if (custom && !$('#csvFrom').value && !$('#csvTo').value) [$('#csvFrom').value, $('#csvTo').value] = csvSpan('month');
  $('#csvCustom').hidden = !custom;
  const [from, to] = csvSpan();
  $('#csvSpanTxt').textContent = $('#csvRange').value === 'all' ? 'Alle Daten' : from && to && to >= from ? `${deDay(from)} – ${deDay(to)}` : 'Bitte Von und Bis wählen.';
}
async function downloadCsv() {
  const [from, to] = csvSpan();
  if ($('#csvRange').value === 'custom' && (!from || !to || to < from)) return toast('Bitte einen gültigen Zeitraum wählen.', true);
  const q = new URLSearchParams({ type: csvState.type });
  if (from) q.set('from', from);
  if (to) q.set('to', to);
  const btn = $('#csvGo');
  btn.disabled = true;
  let res;
  try { res = await rawFetch('/api/admin/export.csv?' + q); } catch { btn.disabled = false; return toast('Server nicht erreichbar.', true); }
  btn.disabled = false;
  if (res.status === 401) { setToken(''); return showLogin(); }
  if (!res.ok) { let msg = 'Export fehlgeschlagen.'; try { msg = (await res.json()).error || msg; } catch { /* leer */ } return toast(msg, true); }
  const name = (res.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/)?.[1] || `vectratech-${csvState.type}.csv`;
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  const [n, sum] = (res.headers.get('X-Export-Info') || '').split(';');
  toast(!n ? 'Export heruntergeladen.' : csvState.type === 'einnahmen' ? `${n} Zahlungen · ${eur(Number(sum))}` : `${n} Termine exportiert.`);
  $('#csvDlg').close();
}

let toastTimer;
function toast(msg, bad = false) {
  const t = $('#toast');
  t.textContent = msg; t.classList.toggle('bad', bad); t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 3000);
}

// ───────── Login ─────────
function showLogin() {
  $('#dashView').hidden = true; $('#logoutBtn').hidden = true; $('#pushBtn').hidden = true; $('#loginView').hidden = false;
  setTimeout(() => $('#pw').focus(), 50);
}

async function login(e) {
  e.preventDefault();
  const btn = e.submitter || $('#loginForm button');
  btn.classList.add('loading'); btn.disabled = true;
  const { ok, data } = await api('/api/admin/login', { method: 'POST', body: JSON.stringify({ password: $('#pw').value, remember: $('#remember').checked }) });
  btn.classList.remove('loading'); btn.disabled = false;
  if (!ok) {
    $('#loginError').textContent = data.error || 'Anmeldung fehlgeschlagen.';
    const f = $('#pw').parentElement; f.classList.remove('invalid'); void f.offsetWidth; f.classList.add('invalid');
    return;
  }
  setToken(data.token, $('#remember').checked);
  $('#pw').value = ''; $('#loginError').textContent = '';
  start();
}

async function logout() {
  setToken('');
  showLogin();
}

// ───────── Dashboard ─────────
async function start() {
  const info = await api('/api/admin/info');
  if (!info.ok) {
    if (info.status === 503) { $('#loginView').hidden = false; $('#loginError').textContent = info.data.error; }
    return;
  }
  state.info = info.data;
  state.mailEnabled = info.data.mailEnabled;
  setRevBadge(info.data.reviewsNew);
  $('#loginView').hidden = true; $('#dashView').hidden = false; $('#logoutBtn').hidden = false; pushState();
  await load();
  handleTapReturn();
}

async function load() {
  if (state.scope === 'calendar' && cal.mode === 'kunde') { calInit(); return calLoadKunde(); }
  if (state.scope === 'cancelled') {
    const { ok, data } = await api(`/api/admin/cancellations?reason=${state.cancelReason || 'storniert'}`);
    if (!ok) return;
    state.cancellations = data.cancellations || [];
    render();
    return;
  }
  const { ok, data } = await api(state.scope === 'calendar' ? `/api/admin/bookings?scope=range&${calRange()}` : `/api/admin/bookings?scope=${state.scope}`);
  if (!ok) return;
  state.bookings = data.bookings;
  if (state.scope === 'upcoming') renderStats();
  render();
}

function renderStats() {
  const real = state.bookings.filter((b) => b.status !== 'blockiert');
  const today = state.info.today;
  const week = new Date(fromYMD(today)); week.setDate(week.getDate() + 7);
  const weekYmd = toYMD(week);
  const now = new Date();
  const next = real.find((b) => { const d = fromYMD(b.date); d.setHours(b.hour + 1); return d > now && b.status !== 'erledigt' && b.status !== 'nicht_erschienen'; });
  const todays = real.filter((b) => b.date === today);
  countUp($('#stTodayAll'), todays.length);
  countUp($('#stTodayOpen'), todays.filter((b) => b.status !== 'erledigt' && b.status !== 'nicht_erschienen').length);
  // Bereits bearbeitete Termine (abgeschlossen / nicht erschienen) zählen bei den nächsten 7 Tagen nicht mehr mit
  const done = (b) => b.status === 'erledigt' || b.status === 'nicht_erschienen';
  countUp($('#stWeek'), real.filter((b) => b.date < weekYmd && !done(b)).length);
  countUp($('#stOpen'), real.filter((b) => b.status === 'offen').length);
  $('#stNext').textContent = next
    ? `${fromYMD(next.date).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' })}, ${pad(next.hour)}:00 · ${next.name}`
    : 'keiner';
}

function countUp(node, target) {
  if (!node) return;
  const dur = 700, t0 = performance.now();
  (function step(t) {
    const k = Math.min(1, (t - t0) / dur);
    node.textContent = Math.round(target * (1 - Math.pow(1 - k, 3)));
    if (k < 1) requestAnimationFrame(step);
  })(t0);
}

// ───────────────────────── Stornierte Termine ─────────────────────────
const CANCEL_REASON = { storniert: 'Storniert', abgelehnt: 'Anfrage abgesagt', abgelaufen: 'Reservierung verfallen' };

function renderCancellations() {
  const list = $('#list');
  list.replaceChildren();
  const toggle = el('div', { className: 'seg cx-toggle' },
    el('button', { className: 'seg-btn' + (state.cancelReason === 'storniert' ? ' active' : ''), type: 'button', textContent: 'Nur Stornos', onclick: () => setCancelReason('storniert') }),
    el('button', { className: 'seg-btn' + (state.cancelReason === 'all' ? ' active' : ''), type: 'button', textContent: 'Alle (inkl. abgesagt/verfallen)', onclick: () => setCancelReason('all') }));
  list.append(toggle);
  const term = $('#search').value.trim().toLowerCase();
  const rows = (state.cancellations || []).filter((c) =>
    !term || [c.name, c.email, c.code, c.phone, c.service, c.vin].some((v) => v && String(v).toLowerCase().includes(term)));
  if (!rows.length) {
    list.append(el('div', { className: 'empty' }, el('div', { className: 'pulse-ring' }),
      el('p', { textContent: term ? 'Keine Treffer.' : state.cancelReason === 'storniert' ? 'Keine stornierten Termine.' : 'Keine stornierten oder abgesagten Termine.' })));
    return;
  }
  for (const c of rows) list.append(cancelCard(c));
}

function setCancelReason(r) { if (state.cancelReason === r) return; state.cancelReason = r; load(); }

function cancelCard(c) {
  const card = el('div', { className: 'card cx-card' });
  const tags = el('div', { className: 'cx-tags' }, el('span', { className: 'pay-tag', textContent: CANCEL_REASON[c.reason] || 'Storniert' }));
  if (c.refunded > 0) tags.append(el('span', { className: 'pay-tag refund-tag', textContent: `erstattet ${eur(c.refunded)}` }));
  if (c.refundPending > 0) tags.append(el('span', { className: 'pay-tag refund-pending', textContent: `⏳ ${eur(c.refundPending)} in Klärung` }));
  const bits = [el('span', { className: 'mono', textContent: c.code }), el('span', { textContent: `${fmtD(c.date)} ${pad(c.hour)}:00` })];
  if (c.service) bits.push(el('span', { textContent: c.service }));
  if (c.price) bits.push(el('span', { textContent: eur(c.price) }));
  if (c.paid) bits.push(el('span', { textContent: `bezahlt ${eur(c.paid)}${c.online ? ` (online ${eur(c.online)})` : ''}` }));
  if (c.cancelledAt) bits.push(el('span', { textContent: `storniert ${new Date(c.cancelledAt).toLocaleDateString('de-DE')}` }));
  const contactParts = [c.email, c.phone].filter(Boolean);
  const actions = el('div', { className: 'cx-actions' });
  if ((c.paid || 0) > 0 || (c.online || 0) > 0) {
    const rb = el('button', { className: 'del refund', type: 'button', textContent: '💸' });
    rb.title = 'Rückerstattung'; rb.setAttribute('aria-label', rb.title);
    rb.addEventListener('click', () => openRefund(c.code, `${c.name} · ${fmtD(c.date)} ${pad(c.hour)}:00`));
    actions.append(rb);
  }
  card.append(
    el('div', { className: 'who' }, el('strong', { textContent: c.name || '—' }), tags),
    el('div', { className: 'cx-meta' }, ...bits),
    ...(contactParts.length ? [el('div', { className: 'cx-contact', textContent: contactParts.join(' · ') })] : []),
    ...(c.adminNote ? [el('div', { className: 'cx-note', textContent: c.adminNote })] : []),
    actions);
  return card;
}

// ───────────────────────── Rückerstattung ─────────────────────────
let refTarget = null, refData = null;
async function openRefund(code, label) {
  refTarget = code; refData = null;
  $('#refInfo').textContent = label || code;
  $('#refSources').querySelectorAll('label, .src-empty').forEach((n) => n.remove());
  $('#refAmount').value = ''; $('#refReason').value = '';
  $('#refHint').textContent = 'Zahlungen werden geladen …';
  $('#refSave').disabled = true;
  $('#refundDlg').showModal();
  const { ok, data } = await api(`/api/admin/bookings/${code}/refund-info`);
  if (code !== refTarget) return; // Dialog wurde inzwischen für etwas anderes geöffnet
  if (!ok) { toast(data.error || 'Zahlungen konnten nicht geladen werden.', true); $('#refundDlg').close(); return; }
  refData = data;
  renderRefundSources();
}
function renderRefundSources() {
  const wrap = $('#refSources');
  wrap.querySelectorAll('label, .src-empty').forEach((n) => n.remove());
  const srcs = refData.sources || [];
  const ready = (s) => s.refundable > 0 && (s.hasRef || s.manual);
  if (!srcs.length) {
    wrap.append(el('p', { className: 'muted src-empty small-text', textContent: 'Für diese Buchung ist keine Zahlung hinterlegt.' }));
    $('#refHint').textContent = ''; $('#refSave').disabled = true; return;
  }
  srcs.forEach((s) => {
    const disabled = !ready(s);
    const method = s.source === 'sumup-tap' ? 'SumUp · vor Ort (Karte)' : s.source === 'manuell' ? 'Bar / Überweisung' : s.source === 'extra' ? `${s.provider} · Zahlungslink` : `${s.provider} · online`;
    const detail = disabled
      ? (s.error ? s.error : s.refunded > 0 ? `bereits erstattet (${eur(s.refunded)} von ${eur(s.captured)})` : 'beim Anbieter bereits erstattet')
      : `erstattbar ${eur(s.refundable)}${s.refunded > 0 ? ` · schon ${eur(s.refunded)} von ${eur(s.captured)}` : ''}${s.manual ? ' · wird nur vermerkt' : ''}`;
    const radio = el('input', { type: 'radio', name: 'refSrc', value: s.key, disabled });
    radio.addEventListener('change', () => selectRefundSource(s));
    wrap.append(el('label', { className: 'consent' + (disabled ? ' disabled' : '') }, radio,
      el('span', { className: 'box', 'aria-hidden': 'true' }),
      el('span', {}, el('strong', { textContent: method }), el('br'), el('span', { className: 'muted small-text', textContent: detail }))));
  });
  const first = srcs.find(ready);
  if (first) { const r = wrap.querySelector(`input[value="${first.key}"]`); if (r) { r.checked = true; selectRefundSource(first); } }
  else { $('#refHint').textContent = 'Für diese Buchung ist nichts (mehr) erstattbar.'; $('#refSave').disabled = true; }
}
function selectRefundSource(s) {
  $('#refAmount').value = String(s.refundable).replace('.', ',');
  $('#refHint').textContent = s.manual
    ? 'Bar/Überweisung: Die Rückzahlung erfolgt außerhalb des Systems und wird hier nur vermerkt.'
    : `Wird direkt bei ${s.provider} erstattet. Höchstens ${eur(s.refundable)}.`;
  $('#refSave').disabled = false;
}
async function saveRefund() {
  const btn = $('#refSave'), code = refTarget; if (!code || btn.disabled) return;
  const sel = document.querySelector('#refSources input[name="refSrc"]:checked');
  if (!sel) return toast('Bitte eine Zahlungsquelle wählen.', true);
  const amount = $('#refAmount').value.trim();
  if (!amount) { $('#refAmount').focus(); return toast('Bitte einen Betrag eingeben.', true); }
  btn.disabled = true; btn.classList.add('loading');
  const r = await api(`/api/admin/bookings/${code}/refund`, { method: 'POST', body: JSON.stringify({ source: sel.value, amount, reason: $('#refReason').value.trim() }) });
  const d = r.data || {};
  // Unbestimmt (Netzwerk weg ODER Anbieter-Antwort unklar): NICHT zum sofortigen Neuversuch einladen – der vorgemerkte
  // Betrag hält den Deckel. Dialog schließen, zur Prüfung auffordern. Eine klare Server-Ablehnung (Betrag zu hoch, schon
  // ausgeschöpft) hat nichts bewegt → Dialog offen lassen, Betrag korrigierbar.
  const indeterminate = r.status === 0 || d.pending;
  if (!indeterminate && !r.ok) { btn.disabled = false; btn.classList.remove('loading'); return toast(d.error || 'Erstattung fehlgeschlagen.', true); }
  if (refTarget === code) $('#refundDlg').close();
  toast(indeterminate
    ? (d.pending ? (d.error || 'Erstattung ausgelöst, aber unklar – bitte im Anbieter-Dashboard prüfen, bevor du es erneut versuchst.') : 'Unklar, ob die Erstattung angekommen ist – bitte neu laden und im Anbieter-Dashboard prüfen, bevor du es erneut versuchst.')
    : (d.status === 'vermerkt' ? 'Rückerstattung vermerkt ✓' : 'Rückerstattung ausgelöst ✓'), indeterminate);
  await load();
  renderLive();
}

function render() {
  if (state.scope === 'calendar') return renderCal();
  if (state.scope === 'cancelled') return renderCancellations();
  const list = $('#list');
  list.replaceChildren();
  const term = $('#search').value.trim().toLowerCase();
  const rows = state.bookings.filter((b) =>
    !term || [b.name, b.email, b.code, b.phone, b.note, b.admin_note, b.serviceLabel, b.vin, b.street, b.zip, b.city, b.country].some((v) => v && String(v).toLowerCase().includes(term)));

  if (!rows.length) {
    list.append(el('div', { className: 'empty' }, el('div', { className: 'pulse-ring' }),
      el('p', { textContent: term ? 'Keine Treffer.' : state.scope === 'upcoming' ? 'Keine anstehenden Termine.' : state.scope === 'parked' ? 'Keine Termine zum Verschieben.' : 'Keine vergangenen Termine.' })));
    return;
  }

  // Aufeinanderfolgende blockierte Stunden (gleicher Tag, gleicher Grund) zu einer Zeile zusammenfassen
  const merged = [];
  for (const b of rows) {
    const prev = merged[merged.length - 1];
    if (b.status === 'blockiert' && prev && prev.status === 'blockiert' && prev.date === b.date
        && (prev.endHour ?? prev.hour + 1) === b.hour && (prev.note || '') === (b.note || '')) {
      prev.endHour = b.hour + 1; prev.codes.push(b.code);
    } else merged.push(b.status === 'blockiert' ? { ...b, endHour: b.hour + 1, codes: [b.code] } : b);
  }

  let group = null, lastDate = null, i = 0;
  for (const b of merged) {
    if (b.date !== lastDate) {
      lastDate = b.date;
      group = el('div', { className: 'day-group' }, el('h3', { textContent: fmtDay(b.date) }));
      list.append(group);
    }
    group.append(renderRow(b, i++));
  }
}

function renderRow(b, i) {
  const blocked = b.status === 'blockiert';
  const row = el('div', { className: 'row' + (blocked ? ' blocked' : '') + (b.status === 'erledigt' ? ' completed' : '') });
  row.style.setProperty('--i', Math.min(i, 20));

  const time = el('div', { className: 'time', textContent: `${pad(b.hour)}:00` }, el('small', { textContent: `bis ${pad(b.endHour || b.hour + 1)}:00` }));
  if (blocked && b.codes && b.codes.length > 1) time.append(el('small', { className: 'span-n', textContent: `${b.codes.length} Std.` }));

  const who = el('div', { className: 'who' }, el('strong', { textContent: blocked ? '⛔ Blockiert' : b.name }));
  if (!blocked && b.serviceLabel) {
    who.append(el('span', { className: 'service-tag', textContent: `${b.serviceLabel} · ${b.price} €` }));
    const paid = b.payment_status === 'bezahlt';
    const pending = b.status === 'reserviert';
    if (b.status === 'anfrage') who.append(el('span', { className: 'pay-tag req-tag', textContent: '🔎 Anfrage – VIN prüfen, dann freigeben oder absagen' }));
    who.append(el('span', { className: 'pay-tag' + (paid ? ' paid' : ''), textContent: b.status === 'anfrage' ? 'noch nicht bezahlt' : pending && b.approved_at ? `⏳ freigegeben – Zahlung ausstehend${b.holdUntil ? ' bis ' + new Date(b.holdUntil).toLocaleString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''}` : pending ? '⏳ reserviert – Zahlung ausstehend' : paid ? '✓ bezahlt' : b.payment_status === 'angezahlt' ? `◐ ${depositText(b)}` : b.pay_method === 'vorort' ? 'zahlt vor Ort mit Karte' : 'unbezahlt' }));
    const pd = payDetail(b);
    if (pd) who.append(el('span', { className: 'pay-tag', textContent: pd }));
    if (b.location) who.append(el('span', { className: 'pay-tag', textContent: b.location === 'vorort' ? '📍 vor Ort' : '💻 remote' }));
    if (b.lang === 'en') who.append(el('span', { className: 'pay-tag', textContent: 'EN' }));
    if (b.vin) who.append(vinLink(b, 'pay-tag vin-link', `VIN ${b.vin} 🔍`));
    if (b.lcCode) who.append(lcBox(b));
    // Teil einer Buchung mit mehreren Fahrzeugen (gemeinsam bezahlt): Fahrzeug x von y
    if (b.groupSize > 1) who.append(el('span', { className: 'pay-tag', textContent: `🚗 Fahrzeug ${b.groupIndex}/${b.groupSize}`, title: `Mehrfachbuchung, gemeinsam bezahlt (Gruppe ${b.group_code})` }));
    if (b.reschedules) who.append(el('span', { className: 'pay-tag', textContent: `${b.reschedules}× verschoben` }));
    if (b.parked) who.append(el('span', { className: 'pay-tag park-tag', textContent: `⏸ zu verschieben · ${b.parkedFree ? 'Slot freigegeben' : 'Slot reserviert'}` }));
    if (b.refunded > 0) who.append(el('span', { className: 'pay-tag refund-tag', textContent: `erstattet ${eur(b.refunded)}` }));
    if (b.refundPending > 0) who.append(el('span', { className: 'pay-tag refund-pending', textContent: `⏳ Erstattung ${eur(b.refundPending)} in Klärung` }));
    if (paid && MP_VIA[b.manual_via]) who.append(el('span', { className: 'pay-tag', textContent: `💶 ${MP_VIA[b.manual_via]}` }));
    if (b.coupon && b.coupon_service === b.service) who.append(el('span', { className: 'pay-tag', textContent: `🎟 ${b.coupon} −${eur(Number(b.coupon_discount) || 0)}` }));
    if (canTapPay(b)) who.append(tapPayBtn(b));
    if (b.status === 'anfrage') who.append(reqBtns(b));
  }
  if (!blocked) {
    who.append(el('a', { href: `mailto:${b.email}`, textContent: b.email }));
    if (b.phone) who.append(phoneLinks(b.phone));
    const addr = [b.street, [b.zip, b.city].filter(Boolean).join(' '), b.country].filter(Boolean).join(', ');
    if (addr) {
      // Antippen öffnet die Adresse in Google Maps (App auf dem Handy, sonst Browser)
      const q = [b.street, [b.zip, b.city].filter(Boolean).join(' '), b.state, b.country].filter(Boolean).join(', ');
      who.append(el('a', { className: 'note map-link', href: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`,
        target: '_blank', rel: 'noopener noreferrer', title: 'In Google Maps öffnen', textContent: `🏠 ${addr} ↗` }));
    }
    if (b.tz && b.tz !== 'Europe/Berlin') who.append(el('span', { className: 'pay-tag', textContent: `🕐 ${b.tz}` }));
  }
  if (b.note) who.append(el('div', { className: 'note', textContent: (blocked ? 'Grund: ' : '„') + b.note + (blocked ? '' : '“') }));
  who.append(el('div', { className: 'code', textContent: b.code }));

  const noteWrap = el('div', { className: 'ctl' });
  if (!blocked) {
    const ta = el('textarea', { className: 'inote', placeholder: 'Interne Notiz …', value: b.admin_note || '', rows: 1, maxLength: 1000 });
    ta.setAttribute('aria-label', 'Interne Notiz');
    ta.addEventListener('change', async () => {
      const r = await api(`/api/admin/bookings/${b.code}`, { method: 'PATCH', body: JSON.stringify({ adminNote: ta.value }) });
      if (r.ok) { b.admin_note = ta.value; toast('Notiz gespeichert ✓'); } else toast(r.data.error || 'Fehler', true);
    });
    noteWrap.append(ta);
  }

  const statusWrap = el('div', { className: 'ctl' });
  if (blocked) statusWrap.append(el('span', { className: 'pill-blocked', textContent: 'nicht buchbar' }));
  else {
    const sel = el('select', { className: 'status' });
    sel.setAttribute('aria-label', 'Status');
    if (b.status === 'anfrage' || b.parked) sel.disabled = true; // Anfrage bzw. geparkt: Status nur über die passenden Aktionen
    [...(b.status === 'anfrage' ? [['anfrage', '🔎 Anfrage']] : []), ...(b.status === 'reserviert' ? [['reserviert', '⏳ Reserviert']] : []), ['offen', '● Offen'], ...(b.parked ? [] : [['erledigt', '✓ Erledigt'], ['nicht_erschienen', '✕ Nicht erschienen']])].forEach(([v, t]) =>
      sel.append(el('option', { value: v, textContent: t, selected: b.status === v })));
    sel.dataset.s = b.status;
    sel.addEventListener('change', async () => {
      const r = await api(`/api/admin/bookings/${b.code}`, { method: 'PATCH', body: JSON.stringify({ status: sel.value }) });
      if (r.ok) { b.status = sel.value; sel.dataset.s = sel.value; row.classList.toggle('completed', sel.value === 'erledigt'); toast('Status aktualisiert ✓'); if (state.scope === 'upcoming') renderStats(); liveSetStatus(b.code, sel.value); }
      else { sel.value = b.status; toast(r.data.error || 'Fehler', true); }
    });
    statusWrap.append(sel);
  }

  const del = el('button', { className: 'del', type: 'button', textContent: '🗑' });
  del.title = blocked ? 'Blockierung aufheben' : 'Termin stornieren';
  del.setAttribute('aria-label', del.title);
  let armed = false, timer;
  del.addEventListener('click', async () => {
    if (!armed) {
      armed = true; del.classList.add('armed'); del.textContent = blocked ? (b.codes && b.codes.length > 1 ? 'Alle freigeben?' : 'Freigeben?') : 'Stornieren?';
      timer = setTimeout(() => { armed = false; del.classList.remove('armed'); del.textContent = '🗑'; }, 3500);
      return;
    }
    clearTimeout(timer);
    const notify = !blocked && state.mailEnabled ? '?notify=1' : '';
    const codes = b.codes || [b.code];
    const done = [];
    for (const c of codes) {
      const r = await api(`/api/admin/bookings/${c}${notify}`, { method: 'DELETE' });
      if (!r.ok) { toast(r.data.error || 'Fehler', true); break; }
      done.push(c);
    }
    if (!done.length) return;
    toast(blocked ? (done.length > 1 ? `${done.length} Stunden wieder freigegeben ✓` : 'Slot wieder freigegeben ✓') : notify ? 'Storniert – Kunde wurde benachrichtigt ✓' : 'Termin storniert ✓');
    row.classList.add('removing');
    setTimeout(() => { state.bookings = state.bookings.filter((x) => !done.includes(x.code)); if (state.scope === 'upcoming') renderStats(); render(); }, 340);
  });

  const delWrap = el('div', { className: 'del-wrap' });
  if (!blocked) {
    if (!b.parked && b.status !== 'erledigt' && b.status !== 'reserviert' && b.status !== 'anfrage') {
      const db = el('button', { className: 'del done', type: 'button', textContent: '✓' });
      db.title = 'Auftrag abschließen'; db.setAttribute('aria-label', db.title);
      db.addEventListener('click', () => openDone(b));
      delWrap.append(db);
    }
    const vb = el('button', { className: 'del move', type: 'button', textContent: '⇄' });
    vb.title = b.parked ? 'Neues Datum geben' : 'Termin verschieben'; vb.setAttribute('aria-label', vb.title);
    vb.addEventListener('click', () => openMove(b));
    delWrap.append(vb);
    if (b.parked) {
      const ub = el('button', { className: 'del move', type: 'button', textContent: '↩' });
      ub.title = 'Reaktivieren (zurück auf den Original-Slot)'; ub.setAttribute('aria-label', ub.title);
      ub.addEventListener('click', () => unpark(b));
      delWrap.append(ub);
    } else if (b.status === 'offen') {
      const kb = el('button', { className: 'del move', type: 'button', textContent: '⏸' });
      kb.title = 'Zu verschieben (aus der Übersicht nehmen, neues Datum später)'; kb.setAttribute('aria-label', kb.title);
      kb.addEventListener('click', () => openPark(b));
      delWrap.append(kb);
    }
    if (b.status !== 'erledigt') {
      const lb = el('button', { className: 'del move', type: 'button', textContent: b.location === 'vorort' ? '💻' : '📍' });
      lb.title = b.location === 'vorort' ? 'Auf Remote umstellen' : 'Auf vor Ort umstellen'; lb.setAttribute('aria-label', lb.title);
      lb.addEventListener('click', () => openLoc(b));
      delWrap.append(lb);
    }
    if (b.payment_status !== 'bezahlt' && b.status !== 'anfrage') {
      const pb2 = el('button', { className: 'del done', type: 'button', textContent: '💶' });
      pb2.title = 'Als bezahlt markieren (Überweisung, bar …)'; pb2.setAttribute('aria-label', pb2.title);
      pb2.addEventListener('click', () => openMarkPaid(b));
      delWrap.append(pb2);
    }
    if (b.canRefund) {
      const rb = el('button', { className: 'del move', type: 'button', textContent: '💸' });
      rb.title = 'Rückerstattung'; rb.setAttribute('aria-label', rb.title);
      rb.addEventListener('click', () => openRefund(b.code, `${b.name} · ${fmtD(b.date)} ${pad(b.hour)}:00`));
      delWrap.append(rb);
    }
    if (b.payment_status !== 'bezahlt' && b.payment_status !== 'angezahlt') {
      const cb = el('button', { className: 'del move', type: 'button', textContent: '🎟' });
      cb.title = b.coupon ? `Gutschein ${b.coupon} ändern/entfernen` : 'Gutschein anwenden'; cb.setAttribute('aria-label', cb.title);
      cb.addEventListener('click', () => openCoupon(b));
      delWrap.append(cb);
    }
  }
  if (!blocked && b.status !== 'reserviert' && b.status !== 'anfrage' && state.info?.payEnabled !== false) {
    const pb = el('button', { className: 'del msg', type: 'button', textContent: '€' });
    pb.title = 'Zahlungslink mit eigenem Betrag'; pb.setAttribute('aria-label', pb.title);
    pb.addEventListener('click', () => openPay(b));
    delWrap.append(pb);
  }
  if (!blocked) {
    const eb = el('button', { className: 'del move', type: 'button', textContent: '✎' });
    eb.title = 'Kundendaten bearbeiten'; eb.setAttribute('aria-label', eb.title);
    eb.addEventListener('click', () => openEdit(b));
    delWrap.append(eb);
  }
  if (!blocked && b.email && state.mailEnabled) {
    const mb = el('button', { className: 'del msg', type: 'button', textContent: '✉' });
    mb.title = 'Nachricht an Kunden'; mb.setAttribute('aria-label', mb.title);
    if (b.unread) { mb.classList.add('unread'); mb.dataset.n = b.unread; mb.title = `${b.unread} neue Antwort(en)`; }
    mb.addEventListener('click', () => openMsg(b, row));
    delWrap.append(mb);
  }
  delWrap.append(del);
  row.append(time, who, noteWrap, statusWrap, delWrap);
  return row;
}

// ───────── Vor Ort kassieren: SumUp-App per URL-Schema öffnen (Tap to Pay / Kartenleser) ─────────
// Die SumUp-App ruft danach diese Seite mit smp-status/smp-tx-code auf; der Worker prüft die Transaktion bei SumUp.
// Doku: github.com/sumup/sumup-ios-url-scheme. Der Affiliate-Schlüssel muss für com.apple.mobilesafari freigegeben sein.
const TAP_KEY = 'vt_tap_pending';
// Woher das Geld kam: „30 € Stripe online + 59 € vor Ort · TX …“
const payDetail = (b) => [
  b.onlinePaid ? `${b.onlinePaid} € ${b.onlineProvider || ''} online`.replace('  ', ' ') : '',
  b.onsite_amount ? `${b.onsite_amount} € vor Ort${b.onsite_tx ? ` · TX ${b.onsite_tx}` : ''}` : '',
  b.extraPaid ? `${String(b.extraPaid).replace('.', ',')} € Zahlungslink ✓` : '',
].filter(Boolean).join(' + ') + (b.extraOpen ? `${b.onlinePaid || b.onsite_amount || b.extraPaid ? ' · ' : ''}${String(b.extraOpen).replace('.', ',')} € Link offen` : '');
const canTapPay = (b) => b.openDue > 0 && !b.parked && !['anfrage', 'reserviert', 'nicht_erschienen', 'blockiert'].includes(b.status) && (b.location === 'vorort' || b.pay_method === 'vorort' || b.payment_status === 'angezahlt');
// Telefonnummer → WhatsApp-Chat (wa.me braucht die Nummer mit Ländervorwahl, nur Ziffern)
function waNumber(p) {
  const raw = String(p || '').trim();
  const intl = /^(\+|00)/.test(raw);
  let d = raw.replace(/^00/, '').replace(/\D/g, '');
  if (!intl && d.startsWith('0')) d = '49' + d.replace(/^0+/, ''); // nationale Nummer ohne Vorwahl → Deutschland
  return d.length >= 8 ? d : '';
}
// Nummer antippen öffnet WhatsApp (App auf dem Handy), 📞 daneben ruft an
function phoneLinks(phone) {
  const wa = waNumber(phone);
  const tel = el('a', { className: 'tel-link', href: `tel:${String(phone).replace(/[^\d+]/g, '')}`, title: 'Anrufen', textContent: '📞' });
  if (!wa) return el('span', { className: 'phone-line' }, el('a', { href: tel.href, textContent: phone }));
  return el('span', { className: 'phone-line' },
    el('a', { className: 'wa-link', href: `https://wa.me/${wa}`, target: '_blank', rel: 'noopener', title: 'WhatsApp-Chat öffnen', textContent: `💬 ${phone}` }), tel);
}

// ───────── Remote-Start-Anfrage: freigeben (Kunde bekommt den Zahlungslink), Remote Start herausnehmen oder absagen ─────────
// Freigeben/Absagen gilt für die ganze Anfrage (alle Fahrzeuge, eine Zahlung). „Ohne Remote Start“ nur bei der Kombi (Store bleibt).
const reqGroup = (b) => state.bookings.filter((x) => x.status === 'anfrage' && (b.group_code ? x.group_code === b.group_code : x.code === b.code));
function reqBtns(b) {
  const wrap = el('div', { className: 'req-acts' });
  const svc = (state.info?.services || []).find((s) => s.id === b.service);
  const ok = el('button', { type: 'button', className: 'lc-btn primary', textContent: '✅ Freigeben' });
  ok.addEventListener('click', () => openReq(b, 'approve'));
  wrap.append(ok);
  if (svc?.base) {
    const base = (state.info.services || []).find((s) => s.id === svc.base);
    const nr = el('button', { type: 'button', className: 'lc-btn', textContent: '➖ Ohne Remote Start', title: `Nur noch: ${base ? base.label + ' · ' + base.price + ' €' : svc.base} – danach freigeben` });
    nr.addEventListener('click', async () => {
      if (nr.disabled) return;
      nr.disabled = true;
      const r = await api(`/api/admin/bookings/${b.code}/no-remote-start`, { method: 'POST', body: '{}' });
      nr.disabled = false;
      if (!r.ok) { toast(r.data.error || 'Fehler', true); return; }
      toast('Remote Start herausgenommen ✓ – jetzt freigeben');
      await load();
    });
    wrap.append(nr);
  }
  const no = el('button', { type: 'button', className: 'lc-btn', textContent: '✕ Absagen' });
  no.addEventListener('click', () => openReq(b, 'decline'));
  wrap.append(no);
  return wrap;
}
let reqTarget = null;
function openReq(b, kind) {
  reqTarget = { b, kind };
  const n = reqGroup(b).length;
  const who = `${b.name}${n > 1 ? ` (${n} Fahrzeuge – gilt für die ganze Anfrage)` : ''}`;
  const pay = state.info?.payEnabled !== false && b.pay_method !== 'vorort';
  $('#reqTitle').textContent = kind === 'approve' ? 'Anfrage freigeben' : 'Anfrage absagen';
  $('#reqInfo').textContent = kind === 'approve'
    ? `${who}: ${pay ? 'Der Kunde bekommt jetzt per Mail den Zahlungslink (48 Std. Zeit, höchstens bis zum Termin). Fest gebucht ist der Termin mit der Zahlung, dann kommt die normale Bestätigung.' : 'Der Termin wird direkt bestätigt (normale Bestätigungsmail).'}`
    : `${who}: Der Termin wird gelöscht, der Kunde bekommt eine Absage – es wurde nichts berechnet.${reqGroup(b).some((x) => (state.info?.services || []).find((s) => s.id === x.service)?.base) ? ' Soll nur Remote Start wegfallen? Dann „Ohne Remote Start“ und danach freigeben.' : ''}`;
  // Remote Start vorher herausgenommen → der Worker schreibt automatisch „eine gute, eine schlechte Nachricht“ in der Sprache des Kunden
  const dropped = kind === 'approve' && reqGroup(b).some((x) => /Remote Start herausgenommen/.test(x.admin_note || ''));
  const lang = (state.info?.langs || []).find((l) => l.code === (b.lang || 'de'))?.name || String(b.lang || 'de').toUpperCase();
  $('#reqInfo').textContent += (dropped ? ' Weil Remote Start herausgenommen wurde, beginnt die Mail automatisch mit „eine gute und eine schlechte Nachricht“: Remote Start geht leider nicht, die Store-Installation klappt, der Preis ist ohne Remote Start.' : '')
    + ` Mail-Sprache des Kunden: ${lang} (darunter ${b.lang && b.lang !== 'de' ? 'Deutsch' : 'Englisch'}). Deine Nachricht unten wird genau so verschickt, wie du sie schreibst.`;
  $('#reqMsg').value = '';
  $('#reqMsgLabel').textContent = kind === 'approve' ? 'Zusätzliche Nachricht an den Kunden (optional)' : 'Grund für den Kunden (optional, z. B. „Dein iDrive wird leider nicht unterstützt“)';
  $('#reqSaveLabel').textContent = kind === 'approve' ? '✅ Freigeben' : '✕ Absagen';
  $('#reqDlg').showModal();
}
$('#reqSave').addEventListener('click', async () => {
  const btn = $('#reqSave');
  if (!reqTarget || btn.disabled) return;
  const { b, kind } = reqTarget;
  btn.disabled = true; btn.classList.add('loading');
  const r = await api(`/api/admin/bookings/${b.code}/${kind}`, { method: 'POST', body: JSON.stringify({ message: $('#reqMsg').value }) });
  btn.disabled = false; btn.classList.remove('loading');
  if (!r.ok) { toast(r.data.error || 'Fehler', true); return; }
  $('#reqDlg').close();
  toast(kind === 'decline' ? `Abgesagt ✓${r.data.mailed ? ' – Kunde wurde informiert' : ''}`
    : r.data.payUntil ? `Freigegeben ✓ – ${r.data.mailed ? 'Zahlungslink verschickt' : 'ohne Mail (Zahlungslink selbst schicken)'}` : 'Freigegeben – Termin bestätigt ✓');
  await load();
});

function tapPayBtn(b, className = 'lc-btn primary tap-pay') {
  const amount = Number(b.openDue).toFixed(2);
  const btn = el('button', { type: 'button', className, textContent: `💳 ${b.payment_status === 'angezahlt' ? 'Rest ' : ''}${b.openDue} € kassieren` });
  const key = state.info && state.info.sumupAffiliateKey;
  if (!key) { btn.disabled = true; btn.title = 'SUMUP_AFFILIATE_KEY ist im Worker noch nicht gesetzt'; return btn; }
  btn.title = 'Öffnet die SumUp-App mit dem Betrag – dort Tap to Pay wählen';
  btn.addEventListener('click', () => {
    const back = `${location.origin}${location.pathname}?tap=${b.code}`;
    const q = new URLSearchParams({
      amount, currency: 'EUR', 'affiliate-key': key,
      title: `${b.serviceLabel || 'Auftrag'} · ${b.code}`.slice(0, 120),
      'foreign-tx-id': `${b.code}-${Date.now().toString(36)}`,
      callbacksuccess: back, callbackfail: back,
      ...(b.email ? { 'receipt-email': b.email } : {}),
    });
    try { sessionStorage.setItem(TAP_KEY, b.code); } catch { /* egal */ }
    location.href = `sumupmerchant://pay/1.0?${q.toString().replace(/\+/g, '%20')}`;
  });
  return btn;
}
// Rückkehr aus der SumUp-App auswerten (nach dem Login aufrufen)
async function handleTapReturn() {
  const href = location.href;
  const get = (k) => { const m = href.match(new RegExp(`[?&]${k}=([^&#]*)`)); return m ? decodeURIComponent(m[1]) : ''; };
  const status = get('smp-status');
  if (!status) return;
  let code = (get('tap').match(/^[A-F0-9]{8}/) || [])[0] || (get('foreign-tx-id').match(/^[A-F0-9]{8}/) || [])[0] || '';
  try { if (!code) code = sessionStorage.getItem(TAP_KEY) || ''; sessionStorage.removeItem(TAP_KEY); } catch { /* egal */ }
  history.replaceState(null, '', location.pathname);
  if (status === 'invalidstate') return toast('SumUp-App war nicht bereit – App öffnen, anmelden und nochmal versuchen', true);
  if (status !== 'success') return toast('Zahlung abgebrochen oder fehlgeschlagen', true);
  const tx = get('smp-tx-code');
  if (!code || !tx) return toast(`Zahlung erfolgreich, aber Auftrag/Transaktion unbekannt – bitte manuell als bezahlt abschließen${tx ? ` (TX ${tx})` : ''}`, true);
  const r = await api(`/api/admin/bookings/${code}/tap-paid`, { method: 'POST', body: JSON.stringify({ txCode: tx }) });
  if (!r.ok) return toast(r.data.error || 'Zahlung konnte nicht verbucht werden', true);
  const paidMsg = r.data.checked ? 'Zahlung bei SumUp bestätigt' : 'Zahlung verbucht (nicht bei SumUp geprüft)';
  // Bezahlt → Auftrag automatisch abschließen (wie „✓ Abschließen“, Bestätigungsmail wie dort voreingestellt)
  const bk = r.data.booking || {};
  if (bk.status && bk.status !== 'erledigt') {
    const notify = Boolean(bk.email && state.mailEnabled);
    const c = await api(`/api/admin/bookings/${code}/complete`, { method: 'POST', body: JSON.stringify({ notify, paidOnSite: false }) });
    if (!c.ok) toast(`${paidMsg} ✓ – Abschließen fehlgeschlagen: ${c.data.error || 'Fehler'}`, true);
    else toast(`${paidMsg} ✓ – Auftrag abgeschlossen${c.data.mailed ? ', Bestätigung gesendet' : notify ? ', Mail fehlgeschlagen' : ''}`, notify && !c.data.mailed);
  } else toast(`${paidMsg} ✓`);
  await load();
  liveKey = ''; renderLive();
}

// ───────── Auftrag abschließen ─────────
const fmtD = (ymd) => ymd.split('-').reverse().join('.');
let doneBooking = null;
// Anzahlung (vor Ort): 30 € online angezahlt, Rest beim Termin
const depositText = (b) => `30 € angezahlt · Rest ${Math.max(0, (b.price || 0) - 30)} € vor Ort`;
function openDone(b) {
  doneBooking = b;
  $('#doneInfo').textContent = `${b.name} · ${fmtD(b.date)} ${pad(b.hour)}:00 · ${b.serviceLabel || ''}${b.price ? ` · ${b.price} €` : ''}`;
  const unpaid = b.payment_status !== 'bezahlt' && !(b.payment_status === 'angezahlt' && (b.openDue || 0) <= 0); // Rest evtl. schon per Zahlungslink
  $('#donePaidWrap').hidden = !unpaid;
  $('#donePaid').checked = unpaid && (b.pay_method === 'vorort' || b.payment_status === 'angezahlt');
  $('#donePaidLabel').textContent = b.payment_status === 'angezahlt' ? `Restzahlung ${b.openDue ?? Math.max(0, (b.price || 0) - 30)} € vor Ort erhalten (Karte)` : 'Kartenzahlung vor Ort erhalten';
  $('#doneNotify').checked = Boolean(b.email && state.mailEnabled);
  $('#doneNotify').disabled = !(b.email && state.mailEnabled);
  $('#doneDlg').showModal();
}
// LiveCockpit: Freigabecode + persönliche MGU-Store-Adresse
// Befehl für PowerShell am Laptop (per ENET-Kabel am Auto): lädt das Install-Skript aus dem livecockpit-Repo,
// installiert LiveCockpit mit allen Paketen, trägt die Quelle im MGU Store ein und fragt am Ende, ob die Headunit neu starten soll.
// Die MGU-IP sucht das Skript selbst; der SSH-Schlüssel liegt unter C:\MGU\ssh\data\enrollments\<FIN>\id_rsa.
const LC_INSTALL_JS = 'https://raw.githubusercontent.com/skillZeeZ/livecockpit/mask-cutouts/tools/gate/add-source.js';
// Startet immer in C:\MGU\ssh (dort liegen Schlüssel und lc-install.js), egal wo PowerShell gerade steht.
const lcSshLine = (url, vin) => `cd C:\\MGU\\ssh; if ($?) { irm ${LC_INSTALL_JS} -OutFile lc-install.js; if ($?) { node lc-install.js install ${url} --identity "C:\\MGU\\ssh\\data\\enrollments\\${vin}\\id_rsa" } }`;
function lcSshBtn(url, vinRaw) {
  const vin = vinClean(vinRaw);
  const b = el('button', { type: 'button', className: 'lc-btn', textContent: 'SSH-Befehl kopieren',
    title: vin ? 'In PowerShell am Laptop einfügen (ENET-Kabel am Auto): installiert LiveCockpit, trägt die Quelle ein, fragt am Ende nach Neustart' : 'Keine FIN hinterlegt' });
  if (vin.length !== 17) { b.disabled = true; b.title = 'Keine vollständige FIN hinterlegt'; return b; }
  b.addEventListener('click', async () => { try { await navigator.clipboard.writeText(lcSshLine(url, vin)); toast('SSH-Befehl kopiert ✓ – in PowerShell am Laptop einfügen (ENET-Kabel am Auto)'); } catch { toast('Kopieren nicht möglich', true); } });
  return b;
}
function lcBox(b) {
  const box = el('div', { className: 'lc-box' + (b.lcApproved ? ' ok' : '') });
  box.append(el('span', { className: 'lc-title', textContent: b.lcApproved ? '🔓 LiveCockpit freigeschaltet' : '🔒 LiveCockpit noch nicht freigeschaltet' }));
  box.append(el('span', { className: 'lc-code', textContent: b.lcCode }));
  if (b.lcUrl) {
    const link = el('code', { className: 'lc-url', textContent: b.lcUrl });
    const copy = el('button', { type: 'button', className: 'lc-btn', textContent: 'Link kopieren' });
    copy.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(b.lcUrl); toast('Link kopiert ✓'); } catch { toast('Kopieren nicht möglich – bitte markieren', true); }
    });
    box.append(link, copy, lcSshBtn(b.lcUrl, b.vin));
  } else box.append(el('span', { className: 'lc-hint', textContent: 'Link erscheint, sobald CATALOG_PEPPER im Worker gesetzt ist.' }));
  if (!b.lcApproved) {
    const go = el('button', { type: 'button', className: 'lc-btn primary', textContent: 'Jetzt freischalten' });
    if (!b.lcReady) { go.disabled = true; go.title = 'GH_GATE_TOKEN ist im Worker noch nicht gesetzt'; }
    go.addEventListener('click', async () => {
      go.disabled = true; go.textContent = 'Wird freigeschaltet …';
      const r = await api(`/api/admin/bookings/${b.code}/livecockpit`, { method: 'POST', body: '{}' });
      if (!r.ok) { go.disabled = false; go.textContent = 'Jetzt freischalten'; return toast(r.data.error || 'Fehler', true); }
      Object.assign(b, { lcApproved: r.data.lcApproved, lcUrl: r.data.lcUrl, admin_note: r.data.adminNote ?? b.admin_note });
      toast('Freigeschaltet ✓ – Link ist in ca. 2–3 Minuten aktiv');
      render();
    });
    box.append(go);
  }
  return box;
}

async function saveDone() {
  const btn = $('#doneSave'); if (!doneBooking || btn.disabled) return;
  btn.disabled = true; btn.classList.add('loading');
  const r = await api(`/api/admin/bookings/${doneBooking.code}/complete`, { method: 'POST',
    body: JSON.stringify({ notify: $('#doneNotify').checked, paidOnSite: !$('#donePaidWrap').hidden && $('#donePaid').checked }) });
  btn.disabled = false; btn.classList.remove('loading');
  if (!r.ok) return toast(r.data.error || 'Fehler', true);
  Object.assign(doneBooking, r.data.booking);
  $('#doneDlg').close();
  toast(r.data.mailed ? 'Abgeschlossen ✓ – Bestätigung gesendet' : $('#doneNotify').checked ? 'Abgeschlossen, aber Mail fehlgeschlagen' : 'Auftrag abgeschlossen ✓', !r.data.mailed && $('#doneNotify').checked);
  if (state.scope === 'upcoming') renderStats();
  render();
  liveSetStatus(doneBooking.code, doneBooking.status);
}
$('#doneSave').addEventListener('click', saveDone);

// ───────── Kundendaten bearbeiten ─────────
let editBooking = null, editLoc = 'remote';
const EDIT_FIELDS = ['name', 'email', 'phone', 'vin', 'street', 'zip', 'city', 'state', 'note'];
const byName = (a, b) => a[1].localeCompare(b[1], 'de');
function setEditLoc(loc) {
  editLoc = loc;
  $('#editLocLine').textContent = loc === 'vorort' ? '📍 Vor Ort' : '💻 Remote';
}
function openEdit(b) {
  editBooking = b;
  const i = state.info;
  $('#editInfo').textContent = `${b.code} · ${fmtD(b.date)} ${pad(b.hour)}:00`;
  fillSelect($('#editService'), [...(b.service === 'custom' ? [['custom', `${b.serviceLabel} · ${b.price} € (sonstige Leistung)`]] : []), ...(i.services || []).map((s) => [s.id, `${s.label} · ${s.price} €`])], b.service);
  const countries = (i.countries || []).map((c) => [c.code, c.name]).sort(byName);
  const cc = (countries.find(([code, name]) => name === b.country || code === b.country) || [''])[0];
  fillSelect($('#editCountry'), [['', '–'], ...countries], cc);
  fillSelect($('#editLang'), (i.langs || [{ code: 'de', name: 'Deutsch' }]).map((l) => [l.code, l.name]), b.lang || 'de');
  EDIT_FIELDS.forEach((f) => { $('#edit' + f[0].toUpperCase() + f.slice(1)).value = b[f] || ''; });
  setEditLoc(b.location === 'vorort' ? 'vorort' : 'remote');
  // Preis von Hand anpassen – nur bei noch unbezahlten Terminen (listPrice = Basis vor Gutschein)
  const unpaid = !['bezahlt', 'angezahlt'].includes(b.payment_status) && b.listPrice != null;
  $('#editPriceWrap').hidden = !unpaid;
  const base = unpaid ? Number(b.listPrice) : 0;
  $('#editPrice').value = unpaid ? String(base).replace('.', ',') : '';
  $('#editPrice').dataset.orig = unpaid ? String(base) : '';
  const disc = unpaid && b.coupon && b.coupon_service === b.service ? Number(b.coupon_discount) || 0 : 0;
  const hint = $('#editPriceHint');
  hint.hidden = !(unpaid && disc > 0);
  if (unpaid && disc > 0) hint.textContent = `Gutschein ${b.coupon}: −${disc} € → Kunde zahlt aktuell ${Math.max(0, base - disc)} €.`;
  $('#editDlg').showModal();
}
async function saveEdit() {
  const btn = $('#editSave'); if (!editBooking || btn.disabled) return;
  const customer = Object.fromEntries(EDIT_FIELDS.map((f) => [f, $('#edit' + f[0].toUpperCase() + f.slice(1)).value]));
  Object.assign(customer, { service: $('#editService').value, country: $('#editCountry').value, lang: $('#editLang').value });
  if (!$('#editPriceWrap').hidden) {
    const v = $('#editPrice').value.trim();
    if (v === '') { $('#editPrice').focus(); return toast('Bitte einen Preis angeben.', true); }
    if (v.replace(',', '.') !== String($('#editPrice').dataset.orig)) customer.listPrice = v; // nur senden, wenn geändert
  }
  btn.disabled = true; btn.classList.add('loading');
  const r = await api(`/api/admin/bookings/${editBooking.code}`, { method: 'PATCH', body: JSON.stringify({ customer }) });
  btn.disabled = false; btn.classList.remove('loading');
  if (!r.ok) return toast(r.data.error || 'Fehler', true);
  $('#editDlg').close();
  toast('Gespeichert ✓');
  load();
}
$('#editLocBtn').addEventListener('click', () => { const b = editBooking; $('#editDlg').close(); if (b) openLoc(b); });
// Leistungswechsel: Preisfeld auf den Katalogpreis der neuen Leistung nachziehen, damit Anzeige = berechneter Betrag
$('#editService').addEventListener('change', () => {
  if ($('#editPriceWrap').hidden) return;
  const svc = (state.info.services || []).find((s) => s.id === $('#editService').value);
  if (!svc) return; // sonstige Leistung o. Ä.: Preisfeld unverändert lassen
  $('#editPrice').value = String(svc.price).replace('.', ',');
  $('#editPrice').dataset.orig = String(svc.price);
});
$('#editSave').addEventListener('click', saveEdit);

// ───────── Remote ⇄ vor Ort umstellen (inkl. Bezahlung) ─────────
let locBooking = null;
function openLoc(b) {
  locBooking = b;
  const to = b.location === 'vorort' ? 'remote' : 'vorort';
  const payOn = state.info?.payEnabled !== false, price = b.price || 0;
  $('#locTitle').textContent = to === 'remote' ? 'Auf Remote umstellen' : 'Auf vor Ort umstellen';
  $('#locInfo').textContent = `${b.name} · ${fmtD(b.date)} ${pad(b.hour)}:00 · ${b.location === 'vorort' ? '📍 vor Ort' : '💻 remote'} → ${to === 'remote' ? '💻 remote' : '📍 vor Ort'}`;
  let txt, choice = false;
  if (b.payment_status === 'bezahlt') txt = 'Schon voll bezahlt – an der Bezahlung ändert sich nichts.';
  else if (b.payment_status === 'angezahlt') {
    if (to === 'remote') txt = b.openDue >= 1
      ? `Angezahlt. Remote kann nicht vor Ort mit Karte bezahlt werden: Für den Rest von ${eur(b.openDue)} wird ein Zahlungslink erstellt (Anzahlung bleibt angerechnet).`
      : 'Angezahlt, der Rest ist schon über einen Zahlungslink abgedeckt.';
    else txt = `Angezahlt. Der Rest wird beim Termin mit Karte bezahlt${b.extraOpen ? ', der offene Rest-Link wird storniert' : ''}.`;
  } else if (to === 'remote') txt = payOn ? `Noch nicht bezahlt. Remote wird vorab bezahlt: Der Kunde zahlt ${eur(price)} online über seinen Bezahllink (steht in der Mail).` : `Noch nicht bezahlt (${eur(price)}). Online-Zahlung ist aus – bitte selbst klären.`;
  else if (payOn) { txt = `Noch nicht bezahlt (${eur(price)}). Wie soll vor Ort bezahlt werden?`; choice = true; }
  else txt = `Noch nicht bezahlt – ${eur(price)} werden beim Termin mit Karte bezahlt.`;
  if (b.status === 'reserviert') txt += ' Die Reservierung wird dabei fest übernommen (Status „offen“), sie verfällt also nicht mehr.';
  if (b.status === 'anfrage') txt = `Noch eine Anfrage: Es ändern sich nur Ort und Zahlart, bezahlt wird erst nach der Freigabe.${choice ? ' Wie soll vor Ort bezahlt werden?' : ''}`;
  $('#locPay').textContent = txt;
  $('#locPayWrap').hidden = !choice;
  $('#locDepLabel').textContent = `Anzahlung ${eur(Math.min(30, price))} online, Rest ${eur(Math.max(0, price - 30))} beim Termin mit Karte`;
  document.querySelector('#locDlg input[value="anzahlung"]').checked = true;
  const locMail = Boolean(b.email && state.mailEnabled) && b.status !== 'anfrage';
  $('#locNotify').checked = locMail; $('#locNotify').disabled = !locMail;
  $('#locDlg').showModal();
}
async function saveLoc() {
  const btn = $('#locSave'), b = locBooking; if (!b || btn.disabled) return;
  const to = b.location === 'vorort' ? 'remote' : 'vorort';
  const onsitePay = $('#locPayWrap').hidden ? undefined : document.querySelector('#locDlg input[name="locOnsite"]:checked').value;
  btn.disabled = true; btn.classList.add('loading');
  const r = await api(`/api/admin/bookings/${b.code}/location`, { method: 'POST', body: JSON.stringify({ to, onsitePay, notify: $('#locNotify').checked && !$('#locNotify').disabled }) });
  btn.disabled = false; btn.classList.remove('loading');
  if (!r.ok) return toast(r.data.error || 'Fehler', true);
  $('#locDlg').close();
  let msg = `Umgestellt auf ${to === 'remote' ? 'remote' : 'vor Ort'} ✓${r.data.mailed ? ' · Mail gesendet' : ''}`;
  if (r.data.restUrl && !r.data.mailed) { try { await navigator.clipboard.writeText(r.data.restUrl); msg += ' · Rest-Zahlungslink kopiert'; } catch { msg += ' · Rest-Link: ' + r.data.restUrl; } }
  toast(msg);
  // sofort anzeigen, dann frisch vom Server nachladen
  const nb = r.data.booking;
  if (nb) { const i = state.bookings.findIndex((x) => x.code === nb.code); if (i >= 0) state.bookings[i] = { ...state.bookings[i], ...nb }; render(); renderLive(); }
  await load();
  renderLive();
}
$('#locSave').addEventListener('click', saveLoc);

// ───────── Von Hand als bezahlt markieren (ohne Abschließen) ─────────
const MP_VIA = { ueberweisung: 'Überweisung', bar: 'Bar', sonstiges: 'Sonstiges' };
let mpBooking = null;
function openMarkPaid(b) {
  mpBooking = b;
  const amount = b.payment_status === 'angezahlt' ? (b.openDue ?? Math.max(0, (b.price || 0) - 30)) : (b.price || 0);
  $('#mpInfo').textContent = `${b.name} · ${fmtD(b.date)} ${pad(b.hour)}:00 · ${b.serviceLabel || ''} · ${b.payment_status === 'angezahlt' ? `Rest ${eur(amount)} (Anzahlung schon da)` : eur(amount)}`;
  document.querySelector('#mpDlg input[value="ueberweisung"]').checked = true;
  $('#mpNote').value = '';
  const canMail = Boolean(b.email && state.mailEnabled);
  $('#mpNotify').checked = canMail && b.status === 'reserviert'; // Reservierung: Kunde hat noch keine Bestätigung
  $('#mpNotify').disabled = !canMail;
  $('#mpDlg').showModal();
}
async function saveMarkPaid() {
  const btn = $('#mpSave'), b = mpBooking; if (!b || btn.disabled) return;
  const via = document.querySelector('#mpDlg input[name="mpVia"]:checked').value;
  btn.disabled = true; btn.classList.add('loading');
  const r = await api(`/api/admin/bookings/${b.code}/mark-paid`, { method: 'POST', body: JSON.stringify({ via, note: $('#mpNote').value.trim(), notify: $('#mpNotify').checked && !$('#mpNotify').disabled }) });
  btn.disabled = false; btn.classList.remove('loading');
  if (!r.ok) return toast(r.data.error || 'Fehler', true);
  $('#mpDlg').close();
  toast(`Als bezahlt markiert (${MP_VIA[via]}) ✓${r.data.mailed ? ' · Mail gesendet' : ''}${r.data.lc?.ok ? ' · LiveCockpit freigeschaltet' : r.data.lc?.error ? ' · LiveCockpit: ' + r.data.lc.error : ''}`, Boolean(r.data.lc?.error));
  await load();
  renderLive();
}
$('#mpSave').addEventListener('click', saveMarkPaid);
$('#refSave').addEventListener('click', saveRefund);

// ───────── Gutschein nachträglich (nur unbezahlt) ─────────
let cpnBooking = null;
function openCoupon(b) {
  cpnBooking = b;
  const has = b.coupon && b.coupon_service === b.service;
  $('#cpnInfo').textContent = `${b.name} · ${b.serviceLabel || ''} · jetzt ${eur(b.price || 0)}${has ? ` (mit ${b.coupon} −${eur(Number(b.coupon_discount) || 0)})` : ''}`;
  $('#cpnCode').value = '';
  $('#cpnRemove').hidden = !b.coupon;
  $('#cpnDlg').showModal();
  setTimeout(() => $('#cpnCode').focus(), 50);
}
async function saveBookingCoupon(remove) {
  const btn = remove ? $('#cpnRemove') : $('#cpnSave'), b = cpnBooking; if (!b || btn.disabled) return;
  const code = remove ? '' : $('#cpnCode').value.trim().toUpperCase();
  if (!remove && !code) { $('#cpnCode').focus(); return toast('Bitte einen Gutscheincode eingeben.', true); }
  btn.disabled = true; btn.classList.add('loading');
  const r = await api(`/api/admin/bookings/${b.code}/coupon`, { method: 'POST', body: JSON.stringify({ code }) });
  btn.disabled = false; btn.classList.remove('loading');
  if (!r.ok) return toast(r.data.error || 'Fehler', true);
  $('#cpnDlg').close();
  toast(remove ? `Gutschein entfernt – jetzt ${eur(r.data.booking.price)} ✓` : `Gutschein ${code} angewendet – jetzt ${eur(r.data.booking.price)} ✓`);
  await load();
  renderLive();
}
$('#cpnSave').addEventListener('click', () => saveBookingCoupon(false));
$('#cpnRemove').addEventListener('click', () => saveBookingCoupon(true));
$('#cpnCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); saveBookingCoupon(false); } });

// ───────── Zahlungslink mit eigenem Betrag ─────────
let payBooking = null, payMeta = { providers: [], stripeFrom: null }, payProvPick = null; // payProvPick: manuell gewählt, sonst günstigster
const payCheaper = (amount) => {
  const has = (n) => payMeta.providers.includes(n);
  if (has('Stripe') && (!has('SumUp') || (payMeta.stripeFrom != null && Number(amount) >= payMeta.stripeFrom))) return 'Stripe';
  return has('SumUp') ? 'SumUp' : '';
};
function renderPayProv() {
  const amount = Number($('#payAmount').value.trim().replace(',', '.')) || 0, cheap = payCheaper(amount);
  const pick = payProvPick && payMeta.providers.includes(payProvPick) ? payProvPick : cheap;
  document.querySelectorAll('#payProv .seg-btn').forEach((x) => {
    const n = x.dataset.prov;
    x.hidden = !payMeta.providers.includes(n);
    x.classList.toggle('active', n === pick);
    x.textContent = n + (n === cheap && payMeta.providers.length > 1 ? ' · günstiger' : '');
  });
  $('#payProv').hidden = payMeta.providers.length < 2;
  $('#payHint').textContent = 'Der Link bleibt gültig, bis er bezahlt oder zurückgezogen ist. Vorausgewählt ist immer der günstigere Anbieter'
    + (payMeta.stripeFrom != null ? ` (hier: Stripe ab ${payMeta.stripeFrom} €, darunter SumUp).` : ' (hier: SumUp, Kunde außerhalb des EWR).')
    + (pick !== cheap ? ' Achtung: gewählter Anbieter ist teurer.' : '');
}
document.querySelectorAll('#payProv .seg-btn').forEach((x) => x.addEventListener('click', () => { payProvPick = x.dataset.prov; renderPayProv(); }));
$('#payAmount').addEventListener('input', renderPayProv);
const fmtEur = (n) => `${Number(n).toLocaleString('de-DE', { minimumFractionDigits: Number.isInteger(Number(n)) ? 0 : 2, maximumFractionDigits: 2 })} €`;
function openPay(b) {
  payBooking = b;
  $('#payInfo').textContent = `${b.name} · ${b.code} · ${fmtD(b.date)} ${pad(b.hour)}:00${b.country ? ' · ' + b.country : ''}`;
  $('#payAmount').value = ''; $('#payTitle').value = ''; payProvPick = null;
  payMeta = { providers: [], stripeFrom: null }; renderPayProv();
  $('#payDlg').showModal();
  loadPayList();
  $('#payDlg').addEventListener('close', () => load(), { once: true }); // bezahlt-Status am Auftrag aktualisieren
}
async function loadPayList() {
  const box = $('#payList'); box.replaceChildren();
  const { ok, data } = await api(`/api/admin/bookings/${payBooking.code}/extra`);
  if (!ok) return box.append(el('p', { className: 'muted', textContent: data.error || 'Fehler' }));
  payMeta = { providers: data.providers || [], stripeFrom: data.stripeFrom ?? null }; renderPayProv();
  if (!data.extras.length) return;
  box.append(el('h3', { textContent: 'Links zu diesem Auftrag' }));
  data.extras.forEach((x) => {
    const row = el('div', { className: 'pay-row ' + x.status });
    const st = x.status === 'bezahlt' ? `✓ bezahlt${x.paidAt ? ' am ' + new Date(x.paidAt).toLocaleDateString('de-DE') : ''}` : x.status === 'storniert' ? 'zurückgezogen' : 'offen';
    row.append(el('div', { className: 'pay-main', textContent: `${fmtEur(x.amount)}${x.title ? ' · ' + x.title : ''}` }),
      el('div', { className: 'muted small-text', textContent: `${st} · ${x.provider}${x.status === 'offen' && x.provider !== x.cheaper ? ` (${x.cheaper} wäre günstiger)` : ''}` }));
    if (x.status === 'storniert') {
      const acts = el('div', { className: 'pay-acts' });
      const rs = el('button', { className: 'ghost small', type: 'button', textContent: '↺ Wiederherstellen' });
      rs.addEventListener('click', async () => {
        const r = await api(`/api/admin/extra/${x.id}`, { method: 'PATCH', body: JSON.stringify({ restore: true }) });
        if (!r.ok) return toast(r.data.error || 'Fehler', true);
        toast('Link wieder aktiv ✓'); loadPayList(); load();
      });
      acts.append(rs); row.append(acts);
    }
    if (x.status === 'offen' && x.url) {
      const acts = el('div', { className: 'pay-acts' });
      const cp = el('button', { className: 'ghost small', type: 'button', textContent: '📋 Kopieren' });
      cp.addEventListener('click', async () => { try { await navigator.clipboard.writeText(x.url); toast('Link kopiert ✓'); } catch { prompt('Link:', x.url); } });
      acts.append(cp);
      const other = payMeta.providers.find((n) => n !== x.provider);
      if (other) {
        const sw = el('button', { className: 'ghost small', type: 'button', textContent: `⇄ Zu ${other}${other === x.cheaper ? ' (günstiger)' : ''}` });
        sw.addEventListener('click', async () => {
          const r = await api(`/api/admin/extra/${x.id}`, { method: 'PATCH', body: JSON.stringify({ provider: other }) });
          if (!r.ok) { toast(r.data.error || 'Fehler', true); return loadPayList(); }
          toast(`Läuft jetzt über ${other} ✓ – gleicher Link`); loadPayList();
        });
        acts.append(sw);
      }
      if (navigator.share) {
        const sh = el('button', { className: 'ghost small', type: 'button', textContent: '↗ Teilen' });
        sh.addEventListener('click', () => navigator.share({ title: 'Zahlungslink', text: `${x.title || 'Zahlung'} – ${fmtEur(x.amount)}`, url: x.url }).catch(() => {}));
        acts.append(sh);
      }
      if (payBooking.email && state.mailEnabled) {
        const ml = el('button', { className: 'ghost small', type: 'button', textContent: '✉ Per Mail' });
        ml.addEventListener('click', () => {
          const b = payBooking, de = (b.lang || 'de') === 'de';
          $('#payDlg').close(); openMsg(b, null);
          $('#msgSubject').value = de ? `Zahlungslink: ${x.title || 'Zahlung'} (${fmtEur(x.amount)})` : `Payment link: ${x.title || 'Payment'} (${fmtEur(x.amount)})`;
          const first = String(b.name || '').trim().split(/\s+/)[0] || '';
          $('#msgText').value = de
            ? `Hallo ${first},\n\nhier ist dein Zahlungslink über ${fmtEur(x.amount)}${x.title ? ' für ' + x.title : ''}:\n${x.url}\n\nViele Grüße\nVectraTech Mobility\nBuchungscode: ${b.code}`
            : `Hi ${first},\n\nhere is your payment link for ${fmtEur(x.amount)}${x.title ? ' (' + x.title + ')' : ''}:\n${x.url}\n\nBest regards\nVectraTech Mobility\nBooking code: ${b.code}`;
        });
        acts.append(ml);
      }
      const del = el('button', { className: 'ghost small', type: 'button', textContent: 'Zurückziehen' });
      del.addEventListener('click', async () => {
        if (del.dataset.sure !== '1') { del.dataset.sure = '1'; del.textContent = 'Wirklich zurückziehen?'; return; }
        const r = await api(`/api/admin/extra/${x.id}`, { method: 'DELETE' });
        if (!r.ok) return toast(r.data.error || 'Fehler', true);
        toast('Link zurückgezogen'); loadPayList(); load();
      });
      acts.append(del);
      row.append(acts);
    }
    box.append(row);
  });
}
async function savePay() {
  const btn = $('#paySave'); if (!payBooking || btn.disabled) return;
  const amount = $('#payAmount').value.trim().replace(',', '.');
  if (!(Number(amount) >= 1)) return toast('Bitte einen Betrag angeben.', true);
  btn.disabled = true; btn.classList.add('loading');
  const provider = document.querySelector('#payProv .seg-btn.active')?.dataset.prov || '';
  const r = await api(`/api/admin/bookings/${payBooking.code}/extra`, { method: 'POST', body: JSON.stringify({ amount, title: $('#payTitle').value, provider }) });
  btn.disabled = false; btn.classList.remove('loading');
  if (!r.ok) return toast(r.data.error || 'Fehler', true);
  $('#payAmount').value = ''; $('#payTitle').value = ''; payProvPick = null; renderPayProv();
  try { await navigator.clipboard.writeText(r.data.url); toast(`Link über ${fmtEur(r.data.amount)} erstellt und kopiert ✓ (${r.data.provider})`); } catch { toast(`Link erstellt ✓ (${r.data.provider})`); }
  loadPayList(); load();
}
$('#paySave').addEventListener('click', savePay);

// ───────── Verschieben ─────────
let moveBooking = null, moveHour = null;
function openMove(b) {
  moveBooking = b; moveHour = null;
  $('#moveInfo').textContent = `${b.name} · bisher ${fmtD(b.date)} ${pad(b.hour)}:00`;
  $('#moveDate').value = b.date;
  $('#moveReason').value = '';
  $('#moveNotify').checked = Boolean(b.email && state.mailEnabled) && b.status !== 'reserviert' && b.status !== 'anfrage';
  $('#moveNotify').disabled = !(b.email && state.mailEnabled);
  $('#moveDlg').showModal();
  loadMoveDay();
}
async function loadMoveDay() {
  const box = $('#moveSlots'); box.replaceChildren(); moveHour = null;
  const date = $('#moveDate').value; if (!date) return;
  const { ok, data } = await api(`/api/admin/day?date=${date}&all=1`);
  if (!ok) return box.append(el('p', { className: 'muted', textContent: data.error }));
  // Admin: jede Stunde wählbar – auch außerhalb der Öffnungszeiten, im Vorlauf, an geschlossenen Tagen oder auf eine eigene Sperre
  if (data.closed) box.append(el('p', { className: 'muted', textContent: 'Für Kunden geschlossen – du kannst trotzdem verschieben.' }));
  const TITLES = { free: 'frei', extra: 'außerhalb der buchbaren Zeiten – nur für dich', blocked: 'gesperrt – die Sperre wird für diese Stunde aufgehoben', booked: 'bereits belegt', past: 'vorbei' };
  data.slots.forEach((s) => {
    const current = date === moveBooking.date && s.hour === moveBooking.hour;
    const b = el('button', { type: 'button', className: s.status === 'extra' || s.status === 'blocked' ? 'extra' : '', textContent: `${pad(s.hour)}:00` + (s.status === 'blocked' ? ' 🔒' : ''),
      disabled: current || s.status === 'booked' || s.status === 'past' });
    b.title = current ? 'aktueller Termin' : TITLES[s.status] || '';
    b.addEventListener('click', () => { box.querySelectorAll('button.on').forEach((x) => x.classList.remove('on')); b.classList.add('on'); moveHour = s.hour; });
    box.append(b);
  });
  box.append(el('p', { className: 'muted', textContent: 'Gestrichelt = für Kunden nicht buchbar, du kannst trotzdem dorthin verschieben.' }));
}
async function saveMove() {
  const btn = $('#moveSave'); if (!moveBooking || btn.disabled) return;
  if (moveHour === null) return toast('Bitte eine Uhrzeit wählen.', true);
  btn.disabled = true; btn.classList.add('loading');
  const r = await api(`/api/admin/bookings/${moveBooking.code}/move`, { method: 'POST',
    body: JSON.stringify({ date: $('#moveDate').value, hour: moveHour, notify: $('#moveNotify').checked, reason: $('#moveReason').value }) });
  btn.disabled = false; btn.classList.remove('loading');
  if (!r.ok) { toast(r.data.error || 'Fehler', true); return loadMoveDay(); }
  $('#moveDlg').close();
  toast(r.data.mailed ? 'Verschoben ✓ – Kunde informiert' : $('#moveNotify').checked ? 'Verschoben, aber Mail fehlgeschlagen' : 'Verschoben ✓', !r.data.mailed && $('#moveNotify').checked);
  load();
}
$('#moveDate').addEventListener('change', loadMoveDay);
$('#moveSave').addEventListener('click', saveMove);

// ───── Zu verschieben (parken) ─────
let parkBooking = null, parkBusy = false;
function openPark(b) {
  parkBooking = b;
  $('#parkInfo').textContent = `${b.name} · ${fmtD(b.date)} ${pad(b.hour)}:00`;
  $('#parkDlg').showModal();
}
async function doPark(free) {
  if (!parkBooking || parkBusy) return;
  parkBusy = true; $('#parkHold').disabled = true; $('#parkFree').disabled = true;
  const code = parkBooking.code;
  const r = await api(`/api/admin/bookings/${code}/park`, { method: 'POST', body: JSON.stringify({ free }) });
  parkBusy = false; $('#parkHold').disabled = false; $('#parkFree').disabled = false;
  if (!r.ok) return toast(r.data.error || 'Fehler', true);
  $('#parkDlg').close();
  toast(free ? 'Zu verschieben – Slot freigegeben ✓' : 'Zu verschieben – Slot bleibt reserviert ✓');
  liveUpcoming = liveUpcoming.filter((x) => x.code !== code); liveKey = '';
  // Neu laden statt lokal entfernen: hält den Kalender korrekt (reservierter Slot bleibt belegt) + Stats auf „Anstehend“
  await load(); renderLive();
}
async function unpark(b) {
  if (parkBusy) return;
  parkBusy = true;
  const r = await api(`/api/admin/bookings/${b.code}/unpark`, { method: 'POST' });
  parkBusy = false;
  if (!r.ok) return toast(r.data.error || 'Fehler', true);
  toast('Reaktiviert ✓');
  liveKey = ''; await load(); renderLive();
}
$('#parkHold').addEventListener('click', () => doPark(false));
$('#parkFree').addEventListener('click', () => doPark(true));

// ───────── Nachricht an Kunden ─────────
let msgBooking = null, msgRow = null;
function openMsg(b, row) {
  msgBooking = b; msgRow = row;
  const first = String(b.name || '').trim().split(/\s+/)[0] || '';
  const de = (b.lang || 'de') === 'de';
  $('#msgTo').textContent = `An: ${b.name} <${b.email}> · Termin ${b.date.split('-').reverse().join('.')} ${pad(b.hour)}:00`;
  $('#msgSubject').value = de ? `Dein Termin am ${b.date.split('-').reverse().join('.')} um ${pad(b.hour)}:00` : `Your appointment on ${b.date.split('-').reverse().join('.')} at ${pad(b.hour)}:00`;
  $('#msgText').value = (de ? `Hallo ${first},\n\n\n\nViele Grüße\nVectraTech Mobility\nBuchungscode: ` : `Hi ${first},\n\n\n\nBest regards\nVectraTech Mobility\nBooking code: `) + b.code;
  $('#msgDlg').showModal();
  loadThread(b);
  const ta = $('#msgText'); const pos = ta.value.indexOf('\n\n') + 2; ta.focus(); ta.setSelectionRange(pos, pos);
}
// Anhänge: Bilder als Vorschau (mit Token per fetch geladen), sonst als Datei-Knopf
function attachmentList(m) {
  const wrap = el('div', { className: 'atts' });
  m.attachments.forEach((a) => {
    const url = `/api/admin/messages/${m.id}/attachments/${a.id}`;
    const chip = el('button', { type: 'button', className: 'att-chip', textContent: `📎 ${a.filename}` });
    const open = async () => {
      const blob = await fetchAttachment(url);
      if (!blob) return;
      const link = el('a', { href: URL.createObjectURL(blob), download: a.filename });
      link.target = '_blank'; document.body.append(link); link.click(); link.remove();
    };
    chip.addEventListener('click', open);
    if (/^image\//.test(a.content_type)) {
      const img = el('img', { className: 'att-img', alt: a.filename });
      img.addEventListener('click', open);
      img.addEventListener('error', () => img.remove()); // z. B. HEIC in Chrome: nur der Datei-Knopf bleibt
      fetchAttachment(url).then((blob) => { if (blob) img.src = URL.createObjectURL(blob); else img.remove(); });
      wrap.append(img);
    }
    wrap.append(chip);
  });
  return wrap;
}
async function fetchAttachment(url) {
  try {
    const r = await fetch(API + url, { headers: { Authorization: `Bearer ${getToken()}` } });
    if (!r.ok) { toast('Anhang nicht abrufbar', true); return null; }
    return await r.blob();
  } catch { toast('Anhang nicht abrufbar', true); return null; }
}

// Verlauf als Chat: rechts unsere Mails, links die Antworten des Kunden
async function loadThread(b) {
  const box = $('#msgThread');
  box.replaceChildren(el('p', { className: 'muted small-text', textContent: 'Verlauf wird geladen …' }));
  const r = await api(`/api/admin/bookings/${b.code}/messages`);
  box.replaceChildren();
  if (!r.ok) return box.append(el('p', { className: 'muted small-text', textContent: r.data.error || 'Verlauf nicht verfügbar.' }));
  const msgs = r.data.messages || [];
  if (!msgs.length) box.append(el('p', { className: 'muted small-text', textContent: 'Noch kein Mailverlauf gespeichert.' }));
  msgs.forEach((m) => {
    const t = new Date(m.created_at).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    const bubble = el('div', { className: 'bubble ' + (m.direction === 'in' ? 'in' : 'out') },
      el('div', { className: 'bubble-meta', textContent: `${m.direction === 'in' ? '↩ ' + (b.name || m.from_addr) : 'Du'} · ${t}` }),
      el('div', { className: 'bubble-subj', textContent: m.subject || '' }),
      el('div', { className: 'bubble-body', textContent: m.body || '' }));
    if (m.attachments && m.attachments.length) bubble.append(attachmentList(m));
    if (m.direction === 'out' && (m.body || '').length > 600) {
      bubble.classList.add('long');
      bubble.addEventListener('click', () => bubble.classList.toggle('open'));
    }
    box.append(bubble);
  });
  const lastIn = [...msgs].reverse().find((m) => m.direction === 'in');
  if (lastIn && lastIn.subject) $('#msgSubject').value = /^(re|aw|odp|ответ|sv):/i.test(lastIn.subject) ? lastIn.subject : 'Re: ' + lastIn.subject;
  box.scrollTop = box.scrollHeight;
  if (b.unread) { b.unread = 0; render(); }
}

async function sendMsg() {
  const btn = $('#msgSend'); if (!msgBooking || btn.disabled) return;
  btn.disabled = true; btn.classList.add('loading');
  const r = await api(`/api/admin/bookings/${msgBooking.code}/message`, { method: 'POST', body: JSON.stringify({ subject: $('#msgSubject').value, text: $('#msgText').value }) });
  btn.disabled = false; btn.classList.remove('loading');
  if (!r.ok) return toast(r.data.error || 'Fehler', true);
  msgBooking.admin_note = r.data.adminNote;
  const ta = msgRow && msgRow.querySelector('.inote'); if (ta) ta.value = r.data.adminNote;
  toast('Mail gesendet ✓');
  $('#msgText').value = '';
  loadThread(msgBooking);
}
$('#msgSend').addEventListener('click', sendMsg);

// ───────── Blockieren ─────────
const blockSel = new Set();
async function loadBlockDay() {
  const box = $('#blockSlots');
  blockSel.clear();
  box.replaceChildren();
  const date = $('#blockDate').value;
  if (!date) return;
  const { ok, data } = await api(`/api/admin/day?date=${date}`);
  if (!ok) { box.append(el('p', { className: 'muted', textContent: data.error })); return; }
  if (data.closed) { box.append(el('p', { className: 'muted', textContent: 'An diesem Tag ist geschlossen.' })); return; }
  data.slots.forEach((s) => {
    const b = el('button', { type: 'button', textContent: `${pad(s.hour)}:00`, disabled: s.status !== 'free' });
    b.title = s.status === 'free' ? 'frei' : s.status === 'booked' ? 'bereits belegt' : 'vorbei';
    b.addEventListener('click', () => {
      if (blockSel.has(s.hour)) { blockSel.delete(s.hour); b.classList.remove('on'); }
      else { blockSel.add(s.hour); b.classList.add('on'); }
    });
    box.append(b);
  });
}

let blockMode = 'slots';
function setBlockMode(mode) {
  blockMode = mode;
  document.querySelectorAll('#blockDlg .seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
  $('#blockSlotsMode').hidden = mode !== 'slots';
  $('#blockDaysMode').hidden = mode !== 'days';
  $('#blockSave .label').textContent = mode === 'days' ? 'Tage blockieren' : 'Ausgewählte blockieren';
  if (mode === 'days') { $('#blockFrom').min = $('#blockTo').min = state.info.today; if (!$('#blockFrom').value) $('#blockFrom').value = $('#blockDate').value || state.info.today; }
}
document.querySelectorAll('#blockDlg .seg-btn').forEach((b) => b.addEventListener('click', () => setBlockMode(b.dataset.mode)));
$('#blockFrom').addEventListener('change', () => { $('#blockTo').min = $('#blockFrom').value; if ($('#blockTo').value && $('#blockTo').value < $('#blockFrom').value) $('#blockTo').value = ''; });

async function saveBlock() {
  if (blockMode === 'days') {
    const from = $('#blockFrom').value, to = $('#blockTo').value || from;
    if (!from) return toast('Bitte ein Datum wählen.', true);
    const btn = $('#blockSave'); btn.disabled = true; btn.classList.add('loading');
    const r = await api('/api/admin/block', { method: 'POST', body: JSON.stringify({ allDay: true, from, to, reason: $('#blockReason').value }) });
    btn.disabled = false; btn.classList.remove('loading');
    if (!r.ok) return toast(r.data.error || 'Fehler', true);
    toast(`${r.data.days} Tag(e) blockiert – ${r.data.blocked} Slot(s) ✓`);
    $('#blockDlg').close();
    return load();
  }
  if (!blockSel.size) return toast('Bitte mindestens einen Slot auswählen.', true);
  const r = await api('/api/admin/block', {
    method: 'POST',
    body: JSON.stringify({ date: $('#blockDate').value, hours: [...blockSel], reason: $('#blockReason').value }),
  });
  if (!r.ok) return toast(r.data.error || 'Fehler', true);
  toast(`${r.data.blocked} Slot(s) blockiert ✓`);
  $('#blockDlg').close();
  load();
}

// ───────── Termin manuell anlegen (auch rückwirkend) ─────────
let newLoc = 'remote', newReplaceBlocked = false;
// Jetzt in deutscher Zeit als "YYYY-MM-DD HH" – der Server rechnet ebenfalls in Europe/Berlin
const berlinNowKey = () => {
  const o = {};
  for (const p of new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date())) o[p.type] = p.value;
  return `${o.year}-${o.month}-${o.day} ${o.hour}`;
};
const newIsPast = () => `${$('#newDate').value} ${pad(Number($('#newHour').value))}` <= berlinNowKey();
function fillSelect(sel, items, value) {
  sel.replaceChildren(...items.map(([v, t]) => el('option', { value: v, textContent: t, selected: v === value })));
}
function newUpdate() {
  const isCustom = $('#newService').value === 'custom';
  if ($('#newCustomWrap').hidden === isCustom) { $('#newCustomWrap').hidden = !isCustom; if (isCustom) setTimeout(() => $('#newCustomTitle').focus(), 30); }
  const svc = (state.info.services || []).find((s) => s.id === $('#newService').value);
  $('#newVin').nextElementSibling.textContent = svc && svc.lc ? 'FIN / VIN (für LiveCockpit, optional)' : svc && svc.needsVin ? 'FIN / VIN (für die Prüfung, optional)' : 'FIN / VIN (optional)';
  const hint = $('#newWhenHint');
  const past = Boolean($('#newDate').value) && newIsPast();
  const h = Number($('#newHour').value);
  const day = $('#newDate').value ? fromYMD($('#newDate').value).getDay() : null;
  const open = day === null ? null : (day === 0 || day === 6 ? h >= 10 && h < 22 : h >= 9 && h < 22);
  const notes = [];
  if (past) notes.push('🕘 Liegt in der Vergangenheit – wird nachgetragen, keine Mails.');
  if (open === false) notes.push('Außerhalb der Öffnungszeiten (geht trotzdem).');
  hint.textContent = notes.join(' '); hint.hidden = !notes.length;
  const canMail = state.mailEnabled && !past && /\S+@\S+\.\S+/.test($('#newEmail').value.trim());
  $('#newNotify').disabled = !canMail;
  if (!canMail) $('#newNotify').checked = false;
  $('#newNotifyText').textContent = !state.mailEnabled ? 'Kunden per Mail benachrichtigen (Mailversand ist nicht eingerichtet)'
    : past ? 'Kunden per Mail benachrichtigen (nicht bei vergangenen Terminen)'
    : !canMail ? 'Kunden per Mail benachrichtigen (erst E-Mail eintragen)'
    : 'Kunden per Mail benachrichtigen (Bestätigung + Erinnerung 1 h vorher)';
  newReplaceBlocked = false; $('#newSave .label').textContent = 'Termin anlegen';
}
function setNewLoc(loc) {
  newLoc = loc;
  document.querySelectorAll('#newDlg .seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.loc === loc));
}
function openNew() {
  const i = state.info;
  fillSelect($('#newService'), [...(i.services || []).map((s) => [s.id, `${s.label} · ${s.price} €`]), ['custom', '＋ Sonstige Leistung (eigene Beschreibung und Preis) …']], (i.services || [])[0]?.id);
  $('#newCustomTitle').value = ''; $('#newCustomPrice').value = '';
  fillSelect($('#newHour'), Array.from({ length: 24 }, (_, h) => [String(h), `${pad(h)}:00 – ${pad((h + 1) % 24)}:00`]), '10');
  fillSelect($('#newCountry'), [['', '–'], ...(i.countries || []).map((c) => [c.code, c.name]).sort((a, b) => a[1].localeCompare(b[1], 'de'))], '');
  fillSelect($('#newLang'), (i.langs || [{ code: 'de', name: 'Deutsch' }]).map((l) => [l.code, l.name]), 'de');
  ['#newName', '#newEmail', '#newPhone', '#newVin', '#newCoupon', '#newStreet', '#newZip', '#newCity', '#newNote', '#newAdminNote'].forEach((s) => { $(s).value = ''; });
  $('#newDate').value = i.today; $('#newDate').removeAttribute('min');
  $('#newStatus').value = 'offen'; $('#newPay').value = ''; $('#newNotify').checked = false;
  document.querySelector('#newDlg .new-more').open = false;
  setNewLoc('remote');
  newUpdate();
  $('#newDlg').showModal();
  setTimeout(() => $('#newName').focus(), 50);
}
async function saveNew() {
  const btn = $('#newSave'); if (btn.disabled) return;
  if (!$('#newDate').value) return toast('Bitte ein Datum wählen.', true);
  if ($('#newName').value.trim().length < 2) { $('#newName').focus(); return toast('Bitte einen Namen eingeben.', true); }
  const isCustom = $('#newService').value === 'custom';
  const customPrice = Number(String($('#newCustomPrice').value).replace(',', '.').trim());
  if (isCustom && $('#newCustomTitle').value.trim().length < 2) { $('#newCustomTitle').focus(); return toast('Bitte die Leistung beschreiben.', true); }
  if (isCustom && ($('#newCustomPrice').value.trim() === '' || !Number.isFinite(customPrice) || customPrice < 0)) { $('#newCustomPrice').focus(); return toast('Bitte einen Preis eingeben.', true); }
  const pay = $('#newPay').value;
  const body = {
    service: $('#newService').value, customTitle: isCustom ? $('#newCustomTitle').value.trim() : undefined, customPrice: isCustom ? customPrice : undefined, date: $('#newDate').value, hour: Number($('#newHour').value), location: newLoc,
    name: $('#newName').value, email: $('#newEmail').value, phone: $('#newPhone').value, vin: $('#newVin').value,
    street: $('#newStreet').value, zip: $('#newZip').value, city: $('#newCity').value, country: $('#newCountry').value, lang: $('#newLang').value,
    status: $('#newStatus').value, paid: Boolean(pay), payMethod: pay === 'vorort' || pay === 'online' ? pay : null,
    coupon: $('#newCoupon').value.trim(), note: $('#newNote').value, adminNote: $('#newAdminNote').value, notify: $('#newNotify').checked, replaceBlocked: newReplaceBlocked,
  };
  btn.disabled = true; btn.classList.add('loading');
  const r = await api('/api/admin/bookings', { method: 'POST', body: JSON.stringify(body) });
  btn.disabled = false; btn.classList.remove('loading');
  if (!r.ok) {
    if (r.status === 409 && r.data.blocked) { // blockierter Slot: zweiter Klick ersetzt die Blockierung
      newReplaceBlocked = true; $('#newSave .label').textContent = 'Blockierung ersetzen und anlegen';
      return toast('Dieser Slot ist blockiert – nochmal klicken, um die Blockierung zu ersetzen.', true);
    }
    return toast(r.data.error || 'Fehler', true);
  }
  $('#newDlg').close();
  const w = r.data.warnings && r.data.warnings.length ? ` (Hinweis: ${r.data.warnings.join(', ')})` : '';
  toast((r.data.mailed ? 'Termin angelegt ✓ – Kunde informiert' : body.notify ? 'Termin angelegt, aber Mail fehlgeschlagen' : 'Termin angelegt ✓') + w, body.notify && !r.data.mailed);
  // In die passende Liste wechseln, damit der neue Termin sichtbar ist
  const scope = body.date < state.info.today ? 'past' : 'upcoming';
  if (scope !== state.scope) document.querySelector(`.tab[data-scope="${scope}"]`).click(); else load();
}
$('#newBtn').addEventListener('click', openNew);
$('#newSave').addEventListener('click', saveNew);
document.querySelectorAll('#newDlg .seg-btn').forEach((b) => b.addEventListener('click', () => setNewLoc(b.dataset.loc)));
['#newDate', '#newHour', '#newService'].forEach((s) => $(s).addEventListener('change', newUpdate));
$('#newEmail').addEventListener('input', newUpdate);
$('#newVin').addEventListener('input', () => { $('#newVin').value = $('#newVin').value.toUpperCase(); });

// ───────── Web-App ─────────
const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
if (standalone) { document.documentElement.classList.add('standalone'); $('#remember').checked = true; }
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('admin-sw.js', { scope: './admin' }).catch(() => { /* ohne Offline-Modus weiter */ });
}

// ───────── LiveCockpit-Generator ─────────
function showLc(d, approved) {
  const out = $('#lcOut');
  out.replaceChildren(
    el('div', { className: 'lc-row' }, el('span', { className: 'muted', textContent: 'Freigabecode' }), el('strong', { className: 'lc-code', textContent: d.lcCode })),
    d.lcUrl ? el('code', { className: 'lc-url', textContent: d.lcUrl }) : el('span', { className: 'lc-hint', textContent: 'Link fehlt: CATALOG_PEPPER ist im Worker nicht gesetzt.' }));
  if (d.lcUrl) {
    const copy = el('button', { type: 'button', className: 'lc-btn', textContent: 'Link kopieren' });
    copy.addEventListener('click', async () => { try { await navigator.clipboard.writeText(d.lcUrl); toast('Link kopiert ✓'); } catch { toast('Kopieren nicht möglich – bitte markieren', true); } });
    out.append(copy, lcSshBtn(d.lcUrl, $('#lcVin').value));
  }
  if (approved) out.append(el('p', { className: 'lc-ok', textContent: '🔓 Freigeschaltet – der Link funktioniert in ca. 2–3 Minuten.' }));
  out.hidden = false;
}
async function lcRequest(approve) {
  const vin = $('#lcVin').value.trim();
  if (!vin) return toast('Bitte die FIN eingeben.', true);
  const btn = approve ? $('#lcGo') : $('#lcGen');
  btn.disabled = true; btn.classList.add('loading');
  const r = await api('/api/admin/livecockpit/generate', { method: 'POST', body: JSON.stringify({ vin, approve, label: $('#lcLabel').value.trim() }) });
  btn.disabled = false; btn.classList.remove('loading');
  if (!r.ok) return toast(r.data.error || 'Fehler', true);
  showLc(r.data, r.data.approved);
  if (r.data.approved) toast('Fahrzeug freigeschaltet ✓');
}
$('#lcBtn').addEventListener('click', () => { $('#lcVin').value = ''; $('#lcLabel').value = ''; $('#lcOut').hidden = true; $('#lcDlg').showModal(); setTimeout(() => $('#lcVin').focus(), 50); });
$('#lcVin').addEventListener('input', () => { $('#lcVin').value = $('#lcVin').value.toUpperCase(); $('#lcOut').hidden = true; });
$('#lcVin').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); lcRequest(false); } });
$('#lcGen').addEventListener('click', () => lcRequest(false));
$('#lcGo').addEventListener('click', () => lcRequest(true));

// ───────── Push-Benachrichtigungen ─────────
const pushSupported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
async function pushState() {
  const btn = $('#pushBtn');
  if (!getToken()) { btn.hidden = true; return; }
  btn.hidden = false;
  if (!pushSupported) { btn.textContent = '🔕'; btn.dataset.state = isIOS && !standalone ? 'install' : 'unsupported'; return; }
  const reg = await navigator.serviceWorker.ready.catch(() => null);
  const sub = reg && await reg.pushManager.getSubscription().catch(() => null);
  btn.textContent = sub ? '🔔' : '🔕';
  btn.dataset.state = sub ? 'on' : 'off';
  btn.title = sub ? 'Benachrichtigungen sind an – tippen zum Ausschalten' : 'Benachrichtigungen einschalten';
}
const b64ToBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
async function togglePush() {
  const btn = $('#pushBtn');
  if (btn.dataset.state === 'install') return toast('Auf dem iPhone: erst über Teilen → „Zum Home-Bildschirm“ als App installieren, dann dort 🔔 tippen.', true);
  if (btn.dataset.state === 'unsupported') return toast('Dieser Browser unterstützt keine Benachrichtigungen.', true);
  const reg = await navigator.serviceWorker.ready;
  const existing = await reg.pushManager.getSubscription();
  if (existing) {
    await api('/api/admin/push/unsubscribe', { method: 'POST', body: JSON.stringify({ endpoint: existing.endpoint }) });
    await existing.unsubscribe();
    toast('Benachrichtigungen ausgeschaltet');
    return pushState();
  }
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return toast('Benachrichtigungen wurden nicht erlaubt (Einstellungen → Mitteilungen).', true);
  const k = await api('/api/admin/push/key');
  if (!k.ok || !k.data.key) return toast('Push ist auf dem Server noch nicht eingerichtet.', true);
  try {
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(k.data.key) });
    const label = (isIOS ? 'iPhone' : navigator.userAgentData?.platform || navigator.platform || 'Gerät') + (standalone ? ' (App)' : '');
    const r = await api('/api/admin/push/subscribe', { method: 'POST', body: JSON.stringify({ ...sub.toJSON(), label }) });
    if (!r.ok) { await sub.unsubscribe(); return toast(r.data.error || 'Anmeldung fehlgeschlagen', true); }
    toast('Benachrichtigungen an ✓ – eine Testnachricht ist unterwegs');
  } catch (e) { toast('Anmeldung fehlgeschlagen: ' + (e.message || e), true); }
  pushState();
}
$('#pushBtn').addEventListener('click', togglePush);

// ───────── Kalender (Monatsansicht wie beim Kunden, rechts die Stunden des gewählten Tags) ─────────
const cal = { month: null, day: null, mode: 'ops' }; // month: 1. des angezeigten Monats (Date), day: YMD; mode: 'ops' (Betrieb) | 'kunde' (Kundensicht)
const calData = { config: null, avail: {}, slots: {} }; // Cache der Kundensicht (öffentliche Endpunkte /api/config, /api/availability, /api/slots)
const CAL_DOT = { offen: 'c-open', erledigt: 'c-done', reserviert: 'c-hold', anfrage: 'c-req', nicht_erschienen: 'c-miss', blockiert: 'c-block' };
const CAL_STATUS = { offen: 'offen', erledigt: 'erledigt', reserviert: 'reserviert', anfrage: 'Anfrage', nicht_erschienen: 'nicht erschienen', blockiert: 'blockiert' };
function calInit() {
  if (cal.month) return;
  const t = fromYMD(state.info.today);
  cal.month = new Date(t.getFullYear(), t.getMonth(), 1); cal.day = state.info.today;
}
function calRange() {
  calInit();
  const m = cal.month, last = new Date(m.getFullYear(), m.getMonth() + 1, 0);
  return `from=${toYMD(m)}&to=${toYMD(last)}`;
}
function calMove(delta) {
  cal.month = new Date(cal.month.getFullYear(), cal.month.getMonth() + delta, 1);
  const t = state.info.today, inMonth = t.slice(0, 7) === toYMD(cal.month).slice(0, 7);
  cal.day = inMonth ? t : toYMD(cal.month);
  load();
}
function renderCal() {
  calInit();
  $('#list').replaceChildren(calModeToggle(), cal.mode === 'kunde' ? renderCalKunde() : renderCalOps());
}

// Betriebssicht: Monat mit Buchungs-Punkten, rechts der gewählte Tag Stunde für Stunde (gibt .ac-wrap zurück)
function renderCalOps() {
  const term = $('#search').value.trim().toLowerCase();
  const match = (b) => !term || [b.name, b.email, b.code, b.phone, b.note, b.admin_note, b.serviceLabel, b.vin, b.city, b.country].some((v) => v && String(v).toLowerCase().includes(term));
  const byDay = {};
  for (const b of state.bookings) if (b.status === 'blockiert' || match(b)) (byDay[b.date] ||= []).push(b);

  const m = cal.month, today = state.info.today;
  const head = el('div', { className: 'ac-head' },
    el('button', { className: 'icon', type: 'button', textContent: '‹', title: 'Vorheriger Monat', onclick: () => calMove(-1) }),
    el('h2', { textContent: m.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' }) }),
    el('button', { className: 'icon', type: 'button', textContent: '›', title: 'Nächster Monat', onclick: () => calMove(1) }));
  const todayBtn = el('button', { className: 'ghost small ac-today', type: 'button', textContent: 'Heute', onclick: () => {
    const t = fromYMD(today); cal.month = new Date(t.getFullYear(), t.getMonth(), 1); cal.day = today; load(); } });
  const wd = el('div', { className: 'ac-weekdays' }, ...['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((d) => el('span', { textContent: d })));
  const grid = el('div', { className: 'ac-days' });
  for (let k = 0; k < (m.getDay() + 6) % 7; k++) grid.append(el('span', { className: 'ac-day blank' }));
  const count = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
  for (let d = 1; d <= count; d++) {
    const ymd = toYMD(new Date(m.getFullYear(), m.getMonth(), d));
    const items = byDay[ymd] || [], real = items.filter((b) => b.status !== 'blockiert');
    const btn = el('button', { type: 'button', className: 'ac-day' + (ymd === today ? ' today' : '') + (ymd === cal.day ? ' selected' : '') + (ymd < today ? ' past' : '') });
    btn.append(el('span', { className: 'ac-num', textContent: String(d) }));
    if (items.length) {
      const dots = el('span', { className: 'ac-dots' });
      real.slice(0, 6).forEach((b) => dots.append(el('i', { className: CAL_DOT[b.status] || 'c-open' })));
      if (real.length > 6) dots.append(el('b', { textContent: `+${real.length - 6}` }));
      if (items.length > real.length) dots.append(el('i', { className: 'c-block' }));
      btn.append(dots);
    }
    btn.title = real.length ? `${real.length} Termin(e)` : items.length ? 'nur Sperren' : 'keine Termine';
    btn.addEventListener('click', () => { cal.day = ymd; renderCal(); });
    grid.append(btn);
  }
  const legend = el('div', { className: 'ac-legend' }, ...[['c-open', 'offen'], ['c-hold', 'reserviert'], ['c-req', 'Anfrage'], ['c-done', 'erledigt'], ['c-miss', 'nicht erschienen'], ['c-block', 'gesperrt']]
    .map(([c, t]) => el('span', {}, el('i', { className: c }), document.createTextNode(t))));
  const left = el('div', { className: 'ac-cal' }, el('div', { className: 'ac-top' }, head, todayBtn), wd, grid, legend);

  // Rechts: der gewählte Tag, Stunde für Stunde (6–23)
  const sel = cal.day, items = (byDay[sel] || []).slice().sort((a, b) => a.hour - b.hour);
  const real = items.filter((b) => b.status !== 'blockiert');
  const dayHead = el('div', { className: 'ac-dayhead' },
    el('h3', { textContent: fromYMD(sel).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) }),
    el('span', { className: 'muted', textContent: real.length ? `${real.length} Termin${real.length > 1 ? 'e' : ''}` : 'keine Termine' }));
  const hours = el('div', { className: 'ac-hours' });
  const byHour = new Map(items.map((b) => [b.hour, b]));
  const now = new Date();
  const first = Math.min(6, ...items.map((b) => b.hour)), lastH = Math.max(23, ...items.map((b) => b.hour));
  let i = 0;
  for (let h = first; h <= lastH; h++) {
    const b = byHour.get(h);
    if (b) { hours.append(renderRow(b, i++)); continue; }
    const at = fromYMD(sel); at.setHours(h);
    const gone = at < now;
    const free = el('button', { type: 'button', className: 'ac-free' + (gone ? ' past' : ''), disabled: gone },
      el('span', { className: 'ac-free-time', textContent: `${pad(h)}:00` }), el('span', { textContent: gone ? 'frei · vorbei' : 'frei – ＋ Termin anlegen' }));
    if (!gone) free.addEventListener('click', () => { openNew(); $('#newDate').value = sel; $('#newHour').value = String(h); newUpdate(); });
    hours.append(free);
  }
  const right = el('div', { className: 'ac-day-panel' }, dayHead, hours);
  return el('div', { className: 'ac-wrap' }, left, right);
}

// Umschalter Betrieb/Kundensicht oben im Kalender
function calModeToggle() {
  const btn = (mode, label) => el('button', { type: 'button', className: 'seg-btn' + (cal.mode === mode ? ' active' : ''), textContent: label,
    onclick: () => { if (cal.mode === mode) return; cal.mode = mode; if (mode === 'ops') state.bookings = []; renderCal(); load(); } });
  return el('div', { className: 'seg cal-modes' }, btn('ops', 'Betrieb'), btn('kunde', 'Kundensicht'));
}

// Kundensicht: lädt Verfügbarkeit (Monat) und Slots (gewählter Tag) über die öffentlichen Endpunkte – genau wie die Buchungsseite
async function calLoadKunde() {
  if (!calData.config) {
    const c = await api('/api/config');
    calData.config = c.ok ? c.data : { openingHours: {}, bookingHorizonDays: 60, today: state.info.today };
  }
  const key = toYMD(cal.month);
  const count = new Date(cal.month.getFullYear(), cal.month.getMonth() + 1, 0).getDate();
  const [av, sl] = await Promise.all([
    api(`/api/availability?from=${key}&days=${count}`),
    cal.day ? api(`/api/slots?date=${cal.day}`) : Promise.resolve({ ok: false }),
  ]);
  calData.avail[key] = av.ok ? (av.data.days || {}) : {};
  if (cal.day) calData.slots[cal.day] = sl.ok ? sl.data : { date: cal.day, closed: true, slots: [] };
  if (cal.mode === 'kunde' && state.scope === 'calendar') renderCal();
}

// Kundensicht rendern (gibt .ac-wrap zurück): Monat nach Verfügbarkeit gefärbt, rechts die Slots wie der Kunde sie sieht
function renderCalKunde() {
  const cfg = calData.config;
  if (!cfg) return el('div', { className: 'ac-wrap' }, el('div', { className: 'ac-cal' }, el('p', { className: 'muted ac-hint', textContent: 'lädt …' })));
  const oh = cfg.openingHours || {}, today = state.info.today;
  const maxD = fromYMD(today); maxD.setDate(maxD.getDate() + (cfg.bookingHorizonDays || 60));
  const maxYmd = toYMD(maxD);
  const m = cal.month, key = toYMD(m), avail = calData.avail[key] || {};
  const firstThis = new Date(fromYMD(today).getFullYear(), fromYMD(today).getMonth(), 1);
  const firstMax = new Date(maxD.getFullYear(), maxD.getMonth(), 1);
  const head = el('div', { className: 'ac-head' },
    el('button', { className: 'icon', type: 'button', textContent: '‹', title: 'Vorheriger Monat', disabled: m <= firstThis, onclick: () => calMove(-1) }),
    el('h2', { textContent: m.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' }) }),
    el('button', { className: 'icon', type: 'button', textContent: '›', title: 'Nächster Monat', disabled: m >= firstMax, onclick: () => calMove(1) }));
  const todayBtn = el('button', { className: 'ghost small ac-today', type: 'button', textContent: 'Heute', onclick: () => {
    const t = fromYMD(today); cal.month = new Date(t.getFullYear(), t.getMonth(), 1); cal.day = today; load(); } });
  const wd = el('div', { className: 'ac-weekdays' }, ...['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((d) => el('span', { textContent: d })));
  const grid = el('div', { className: 'ac-days' });
  for (let k = 0; k < (m.getDay() + 6) % 7; k++) grid.append(el('span', { className: 'ac-day blank' }));
  const count = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
  for (let d = 1; d <= count; d++) {
    const dObj = new Date(m.getFullYear(), m.getMonth(), d), ymd = toYMD(dObj);
    const past = ymd < today, beyond = ymd > maxYmd, closed = !oh[dObj.getDay()], a = avail[ymd], full = Boolean(a && a.free === 0);
    const disabled = past || beyond || closed || full;
    const btn = el('button', { type: 'button', disabled, className: 'ac-day' + (ymd === today ? ' today' : '') + (ymd === cal.day ? ' selected' : '') });
    btn.append(el('span', { className: 'ac-num', textContent: String(d) }));
    if (!closed && !beyond && a) {
      btn.append(el('span', { className: 'ac-dots' }, el('i', { className: a.free === 0 ? 'none' : a.booked > 2 ? 'few' : 'many' })));
      btn.title = a.free === 0 ? 'ausgebucht' : `${a.free} frei`;
    } else btn.title = closed ? 'geschlossen' : beyond ? 'außerhalb des Buchungszeitraums' : past ? 'vorbei' : '';
    if (!disabled) btn.addEventListener('click', () => { cal.day = ymd; renderCal(); load(); });
    grid.append(btn);
  }
  const legend = el('div', { className: 'ac-legend' },
    el('span', {}, el('i', { className: 'many' }), document.createTextNode('viele frei')),
    el('span', {}, el('i', { className: 'few' }), document.createTextNode('wird knapp')),
    el('span', {}, el('i', { className: 'none' }), document.createTextNode('ausgebucht')),
    el('span', { className: 'ac-dim-leg' }, document.createTextNode('ausgegraut: geschlossen / vorbei')));
  const left = el('div', { className: 'ac-cal' }, el('div', { className: 'ac-top' }, head, todayBtn), wd, grid, legend);

  const sel = cal.day, sd = calData.slots[sel];
  const freeN = sd && !sd.closed ? sd.slots.filter((s) => s.status === 'free').length : 0;
  const dayHead = el('div', { className: 'ac-dayhead' },
    el('h3', { textContent: fromYMD(sel).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) }),
    el('span', { className: 'muted', textContent: !sd ? 'lädt …' : sd.closed ? 'geschlossen' : `${freeN} von ${sd.slots.length} frei` }));
  const hours = el('div', { className: 'ac-hours' });
  if (!sd) hours.append(el('p', { className: 'muted ac-hint', textContent: 'lädt …' }));
  else if (sd.closed || !sd.slots.length) hours.append(el('p', { className: 'muted ac-hint', textContent: 'An diesem Tag ist keine Buchung möglich.' }));
  else for (const s of sd.slots) {
    const row = el('button', { type: 'button', disabled: s.status !== 'free', className: 'ac-free' + (s.status === 'booked' ? ' taken' : '') + (s.status === 'past' ? ' past' : '') },
      el('span', { className: 'ac-free-time', textContent: `${pad(s.hour)}:00` }),
      el('span', { textContent: s.status === 'free' ? 'frei – ＋ Termin anlegen' : s.status === 'booked' ? 'belegt' : 'vorbei' }));
    if (s.status === 'free') row.addEventListener('click', () => { openNew(); $('#newDate').value = sel; $('#newHour').value = String(s.hour); newUpdate(); });
    hours.append(row);
  }
  const right = el('div', { className: 'ac-day-panel' }, dayHead, hours);
  return el('div', { className: 'ac-wrap' }, left, right);
}

// ───────── Init ─────────
$('#loginForm').addEventListener('submit', login);
$('#logoutBtn').addEventListener('click', logout);
$('#csvBtn').addEventListener('click', () => { renderCsvDlg(); $('#csvDlg').showModal(); });
document.querySelectorAll('#csvType .seg-btn').forEach((b) => b.addEventListener('click', () => { csvState.type = b.dataset.type; renderCsvDlg(); }));
['#csvRange', '#csvFrom', '#csvTo'].forEach((s) => $(s).addEventListener('change', renderCsvDlg));
$('#csvGo').addEventListener('click', downloadCsv);
$('#search').addEventListener('input', render);
document.querySelectorAll('.toolbar .tab[data-scope]').forEach((t) => t.addEventListener('click', () => {
  document.querySelectorAll('.toolbar .tab[data-scope]').forEach((x) => x.classList.toggle('active', x === t));
  state.scope = t.dataset.scope;
  load();
}));
$('#blockBtn').addEventListener('click', () => {
  $('#blockDate').min = state.info.today;
  if (!$('#blockDate').value) $('#blockDate').value = state.info.today;
  $('#blockReason').value = '';
  loadBlockDay();
  $('#blockDlg').showModal();
});
$('#blockDate').addEventListener('change', loadBlockDay);
$('#blockSave').addEventListener('click', saveBlock);
// ───────── Statistik ─────────
// Aufträge zählen am Kauftag, Umsatz am Tag der Zahlung (nicht am Termin). Zwei getrennte Diagramme (Euro / Anzahl), keine Doppelachse.
const stState = { range: 'month', anchor: null };
const eur = (n) => `${Number(n || 0).toLocaleString('de-DE', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} €`;
const ymdLocal = (d) => toYMD(d);
function stPeriod() {
  const a = stState.anchor ? fromYMD(stState.anchor) : fromYMD((state.info && state.info.today) || toYMD(new Date()));
  let from, to, group, label;
  if (stState.range === 'day') { from = to = a; group = 'day'; label = a.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' }); }
  else if (stState.range === 'week') {
    from = new Date(a); from.setDate(a.getDate() - ((a.getDay() + 6) % 7)); to = new Date(from); to.setDate(from.getDate() + 6); group = 'day';
    label = `${from.toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })} – ${to.toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' })}`;
  } else if (stState.range === 'month') { from = new Date(a.getFullYear(), a.getMonth(), 1); to = new Date(a.getFullYear(), a.getMonth() + 1, 0); group = 'day'; label = a.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' }); }
  else if (stState.range === 'year') { from = new Date(a.getFullYear(), 0, 1); to = new Date(a.getFullYear(), 11, 31); group = 'month'; label = String(a.getFullYear()); }
  else { const t0 = fromYMD((state.info && state.info.today) || toYMD(new Date())); return { from: 'auto', to: 'auto', group: 'month', label: 'Gesamt (alle Aufträge)', a: t0 }; }
  return { from: ymdLocal(from), to: ymdLocal(to), group, label, a };
}
function stShift(dir) {
  const a = stPeriod().a;
  if (stState.range === 'day') a.setDate(a.getDate() + dir);
  else if (stState.range === 'week') a.setDate(a.getDate() + 7 * dir);
  else if (stState.range === 'month') a.setMonth(a.getMonth() + dir, 1);
  else a.setFullYear(a.getFullYear() + dir, 0, 1);
  stState.anchor = ymdLocal(a);
  loadStats();
}
const stKeyLabel = (k, group, long) => {
  if (group === 'month') { const [y, m] = k.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('de-DE', long ? { month: 'long', year: 'numeric' } : { month: 'short' }); }
  const d = fromYMD(k);
  return long ? d.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' }) : String(d.getDate());
};
// Säulendiagramm (SVG): dünne Säulen, oben 4px gerundet, unten an der Nulllinie; Hover-Tooltip pro Säule
function stBars(card, series, valueOf, fmt, group, tipOf, int = false) {
  const W = 440, H = 170, L = 44, B = 22, T = 8, n = series.length;
  const max = Math.max(1, ...series.map(valueOf));
  const step = (() => { const raw = max / 4, p = 10 ** Math.floor(Math.log10(raw)); const s = [1, 2, 2.5, 5, 10].map((m) => m * p).find((x) => x >= raw); return int ? Math.max(1, Math.ceil(s)) : s; })();
  const top = Math.ceil(max / step) * step, y = (v) => T + (H - T - B) * (1 - v / top);
  const slot = (W - L) / n, bw = Math.max(2, Math.min(28, slot - 2));
  const ns = 'http://www.w3.org/2000/svg', mk = (t, a) => { const e = document.createElementNS(ns, t); for (const k in a) e.setAttribute(k, a[k]); return e; };
  const svg = mk('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img' });
  const grid = mk('g', { class: 'grid' }), axis = mk('g', { class: 'axis' });
  for (let v = 0; v <= top + 1e-9; v += step) {
    grid.append(mk('line', { x1: L, x2: W, y1: y(v), y2: y(v) }));
    const t = mk('text', { x: L - 6, y: y(v) + 4, 'text-anchor': 'end' }); t.textContent = fmt(v); axis.append(t);
  }
  const every = Math.ceil(n / 12);
  series.forEach((s, i) => {
    if (i % every) return;
    const t = mk('text', { x: L + slot * i + slot / 2, y: H - 6, 'text-anchor': 'middle' }); t.textContent = stKeyLabel(s.key, group, false); axis.append(t);
  });
  svg.append(grid, axis);
  const tip = el('div', { className: 'st-tip', hidden: true });
  series.forEach((s, i) => {
    const v = valueOf(s), x = L + slot * i + (slot - bw) / 2, yt = y(v), h = H - B - yt, r = Math.min(4, bw / 2, h);
    const hit = mk('rect', { class: 'hit', x: L + slot * i, y: T, width: slot, height: H - T - B });
    const bar = v > 0 ? mk('path', { class: 'bar', d: `M${x},${H - B}V${yt + r}Q${x},${yt} ${x + r},${yt}H${x + bw - r}Q${x + bw},${yt} ${x + bw},${yt + r}V${H - B}Z` }) : mk('g', {});
    hit.addEventListener('mouseenter', () => {
      tip.replaceChildren(el('b', { textContent: stKeyLabel(s.key, group, true) }), ...tipOf(s).map((l) => el('div', { textContent: l })));
      tip.hidden = false;
      const box = svg.getBoundingClientRect(), cb = card.getBoundingClientRect(), k = box.width / W;
      tip.style.left = `${Math.min(box.left - cb.left + (L + slot * i + slot / 2) * k, cb.width - 150)}px`;
      tip.style.top = `${box.top - cb.top + yt * k - 8}px`;
      tip.style.transform = 'translate(-50%, -100%)';
      if (bar.classList) bar.classList.add('on');
    });
    hit.addEventListener('mouseleave', () => { tip.hidden = true; if (bar.classList) bar.classList.remove('on'); });
    svg.append(hit, bar);
  });
  card.append(svg, tip);
}
function renderStats2(d) {
  const t = d.totals;
  const tile = (label, value, sub, cls = '') => el('div', { className: `st-tile ${cls}` }, el('span', { textContent: label }), el('strong', { textContent: value }), ...(sub ? [el('small', { textContent: sub })] : []));
  const tiles = el('div', { className: 'st-tiles' },
    tile('Umsatz eingegangen', eur(t.revenue), t.total && t.order_value != null ? `Ø Auftragswert ${eur(t.order_value / t.total)}` : '', 'hero'),
    tile('Aufträge', String(t.total), `${t.vorort} vor Ort · ${t.remote} remote`),
    tile('Abgeschlossen', String(t.erledigt), t.total ? `${Math.round((t.erledigt / t.total) * 100)} %` : ''),
    tile('Noch offen', String(t.offen), t.open_amount ? `${eur(t.open_amount)} noch zu zahlen` : 'alles bezahlt'),
    tile('Storniert', String(t.storniert), t.abgelaufen ? `+ ${t.abgelaufen} Reservierung(en) verfallen` : ''),
    tile('Nicht erschienen', String(t.nicht_erschienen), t.missed_amount ? `${eur(t.missed_amount)} entgangen` : ''));
  const money = el('div', { className: 'st-card' }, el('h3', { textContent: 'Umsatz nach Zahlungsweg' }));
  const mt = el('table', { className: 'st-rows' });
  mt.append(el('tr', {}, el('th', { textContent: 'Zahlungsweg' }), el('th', { textContent: 'Betrag' })));
  [['Stripe (online)', t.online_stripe], ['SumUp (online)', t.online_sumup], ['Vor Ort (SumUp/Karte)', t.onsite], ['Überweisung', t.transfer || 0], ['Bar / sonstiges / ohne Zuordnung', t.unassigned]]
    .filter(([, v]) => v).forEach(([k, v]) => mt.append(el('tr', {}, el('td', { textContent: k }), el('td', { textContent: eur(v) }))));
  mt.append(el('tr', {}, el('td', {}, el('b', { textContent: 'Gesamt' })), el('td', {}, el('b', { textContent: eur(t.revenue) }))));
  money.append(mt);
  if (t.open_amount) money.append(el('p', { className: 'st-note', textContent: `Noch offen (offene und erledigte Aufträge): ${eur(t.open_amount)}` }));
  const svc = el('div', { className: 'st-card' }, el('h3', { textContent: 'Nach Leistung' }));
  const stb = el('table', { className: 'st-rows' });
  stb.append(el('tr', {}, el('th', { textContent: 'Leistung' }), el('th', { textContent: 'Aufträge' }), el('th', { textContent: 'erledigt' }), el('th', { textContent: 'Umsatz' })));
  d.byService.forEach((x) => stb.append(el('tr', {}, el('td', { textContent: x.label }), el('td', { textContent: x.count }), el('td', { textContent: x.done }), el('td', { textContent: eur(x.revenue) }))));
  if (!d.byService.length) stb.append(el('tr', {}, el('td', { textContent: 'Keine Aufträge im Zeitraum', colSpan: 4 })));
  svc.append(stb);
  const parts = [tiles, el('div', { className: 'st-grid' }, money, svc)];
  if (d.series.length > 1) {
    const per = d.group === 'month' ? 'Monat' : 'Tag';
    const c1 = el('div', { className: 'st-card' }, el('h3', { textContent: `Umsatz pro ${per}` }));
    const c2 = el('div', { className: 'st-card' }, el('h3', { textContent: `Aufträge pro ${per}` }));
    stBars(c1, d.series, (s) => s.revenue, (v) => (v >= 1000 ? `${v / 1000}k` : String(v)), d.group, (s) => [`Umsatz: ${eur(s.revenue)}`]);
    stBars(c2, d.series, (s) => s.erledigt + s.offen + s.nicht_erschienen, (v) => String(v), d.group,
      (s) => [`Aufträge: ${s.erledigt + s.offen + s.nicht_erschienen}`, `erledigt ${s.erledigt} · offen ${s.offen}`, ...(s.nicht_erschienen ? [`nicht erschienen ${s.nicht_erschienen}`] : []), ...(s.storniert ? [`storniert ${s.storniert}`] : [])], true);
    // Tabellenansicht (barrierefrei, zum Nachlesen der Werte)
    const tbl = el('table', { className: 'st-rows' });
    tbl.append(el('tr', {}, ...[per, 'Aufträge', 'erledigt', 'offen', 'n. ersch.', 'storniert', 'Umsatz'].map((h) => el('th', { textContent: h }))));
    d.series.filter((s) => s.revenue || s.erledigt || s.offen || s.nicht_erschienen || s.storniert).forEach((s) => tbl.append(el('tr', {},
      el('td', { textContent: stKeyLabel(s.key, d.group, true) }), el('td', { textContent: s.erledigt + s.offen + s.nicht_erschienen }), el('td', { textContent: s.erledigt }),
      el('td', { textContent: s.offen }), el('td', { textContent: s.nicht_erschienen }), el('td', { textContent: s.storniert }), el('td', { textContent: eur(s.revenue) }))));
    const det = el('details', {}, el('summary', { textContent: 'Als Tabelle anzeigen' }), tbl);
    c2.append(det);
    parts.push(el('div', { className: 'st-grid' }, c1, c2));
  }
  parts.push(el('p', { className: 'st-note', textContent: 'Aufträge zählen am Tag des Kaufs, Umsatz am Tag der Zahlung – der Termin spielt keine Rolle. Wer vor Ort zahlt, zählt als Auftrag am Buchungstag, das Geld an dem Tag, an dem du es kassierst. Stornos und verfallene Reservierungen werden erst seit dem 16.12.2026 erfasst; unbezahlte Reservierungen zählen nicht als Auftrag.' }));
  $('#sxBody').replaceChildren(...parts);
}
async function loadStats() {
  const per = stPeriod();
  $('#sxLabel').textContent = per.label;
  ['#sxPrev', '#sxNext', '#sxNow'].forEach((s) => { $(s).hidden = stState.range === 'all'; });
  document.querySelectorAll('#statsDlg [data-range]').forEach((b) => b.classList.toggle('active', b.dataset.range === stState.range));
  const r = await api(`/api/admin/stats?from=${per.from}&to=${per.to}&group=${per.group}`);
  if (!r.ok) { $('#sxBody').replaceChildren(el('p', { className: 'muted', textContent: r.data.error || 'Statistik konnte nicht geladen werden.' })); return; }
  renderStats2(r.data);
  const h = await api(`/api/admin/cancellations${per.from === 'auto' ? '' : `?from=${per.from}&to=${per.to}`}`);
  if (h.ok) $('#sxBody').append(stHistory(h.data.cancellations));
}
// Storno-Historie: archivierte Aufträge (Admin-Stornos mit Kontaktdaten, verfallene Reservierungen nur Eckdaten)
function stHistory(list) {
  const card = el('div', { className: 'st-card st-hist' }, el('h3', { textContent: `Storno-Historie (${list.length})` }));
  if (!list.length) { card.append(el('p', { className: 'muted', textContent: 'Keine Stornos oder verfallenen Reservierungen in diesem Zeitraum.' })); return card; }
  list.forEach((c) => {
    const when = `${fmtD(c.date)}, ${String(c.hour).padStart(2, '0')}:00`;
    const tag = c.reason === 'abgelaufen' ? 'Reservierung verfallen' : c.reason === 'abgelehnt' ? 'Anfrage abgesagt' : 'storniert';
    const sum = el('summary', {},
      el('span', { className: 'h-when', textContent: when }), el('strong', { textContent: c.name || '–' }),
      el('span', { className: 'muted', textContent: c.service || '' }),
      el('span', { className: `rv-tag ${c.reason === 'abgelaufen' || c.reason === 'abgelehnt' ? '' : 'st-ausgeblendet'}`, textContent: tag }),
      ...(c.paid ? [el('span', { className: 'rv-tag ok', textContent: `${eur(c.paid)} bezahlt` })] : []));
    const rows = [
      ['Code', c.code], ['E-Mail', c.email], ['Telefon', c.phone], ['Adresse', c.address], ['VIN', c.vin],
      ['Ort', c.location === 'vorort' ? 'vor Ort' : c.location === 'remote' ? 'remote' : null],
      ['Preis', c.price ? eur(c.price) : null], ['Zahlung', c.payStatus ? `${c.payStatus}${c.online ? ` (online ${eur(c.online)})` : ''}` : null],
      ['Status vorher', c.statusBefore], ['Gebucht am', c.createdAt ? new Date(c.createdAt).toLocaleString('de-DE') : null],
      ['Storniert am', new Date(c.cancelledAt).toLocaleString('de-DE')], ['Notiz Kunde', c.note], ['Admin-Notiz', c.adminNote],
    ].filter(([, v]) => v);
    const dl = el('dl', { className: 'h-dl' });
    rows.forEach(([k, v]) => dl.append(el('dt', { textContent: k }), k === 'Telefon' ? el('dd', {}, phoneLinks(v)) : el('dd', { textContent: v })));
    card.append(el('details', { className: 'h-item' }, sum, dl));
  });
  return card;
}
$('#statsBtn').addEventListener('click', () => { stState.anchor = null; $('#statsDlg').showModal(); loadStats(); });
document.querySelectorAll('#statsDlg [data-range]').forEach((b) => b.addEventListener('click', () => { stState.range = b.dataset.range; loadStats(); }));
$('#sxPrev').addEventListener('click', () => stShift(-1));
$('#sxNext').addEventListener('click', () => stShift(1));
$('#sxNow').addEventListener('click', () => { stState.anchor = null; loadStats(); });

// ───────── Bewertungen moderieren ─────────
const rvState = { filter: 'neu', urls: [] };
const starsEl = (n) => el('span', { className: 'rv-stars', ariaLabel: `${n} von 5 Sternen` }, '★'.repeat(n), el('span', { className: 'off', textContent: '★'.repeat(5 - n) }));
const rvSourceText = (r) => (!r.verified_source ? '' : r.verified_source === 'link' ? 'über Bewertungslink der Abschluss-Mail'
  : r.verified_source === 'mail' ? 'per Bestätigungslink an die Buchungs-E-Mail' : 'manuell gesetzt');
function setRevBadge(n) { const b = $('#revBadge'); b.textContent = String(n || 0); b.hidden = !n; }
async function adminImg(id) { // Bilder nicht freigegebener Bewertungen gibt es nur mit Login
  try { const res = await rawFetch(`/api/admin/reviews/img/${id}`); if (!res.ok) return ''; const u = URL.createObjectURL(await res.blob()); rvState.urls.push(u); return u; } catch { return ''; }
}
function revItem(r) {
  const tags = el('span', {},
    el('span', { className: `rv-tag st-${r.status}`, textContent: r.status === 'freigegeben' ? 'veröffentlicht' : r.status }), ' ',
    el('span', { className: `rv-tag ${r.verified ? 'ok' : ''}`, textContent: r.verified ? '✓ verifiziert' : 'nicht verifiziert' }));
  const meta = [new Date(r.created_at).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }), r.email || '', r.booking_code ? `Auftrag ${r.booking_code}` : (r.match_code ? `passt zu ${r.match_code} (Bestätigung offen)` : 'keine Buchung zur E-Mail'),
    r.verified ? rvSourceText(r) : ''].filter(Boolean).join(' · ');
  const imgs = el('div', { className: 'rv-imgs' });
  r.images.forEach(async (id) => {
    const im = el('img', { alt: 'Foto zur Bewertung', loading: 'lazy' });
    imgs.append(im);
    im.src = await adminImg(id);
    im.addEventListener('click', () => window.open(im.src, '_blank'));
  });
  const act = (label, patch, cls = 'ghost small') => { const b = el('button', { className: cls, type: 'button', textContent: label }); b.addEventListener('click', () => revPatch(r.id, patch)); return b; };
  const del = el('button', { className: 'ghost small danger', type: 'button', textContent: '🗑 Löschen' });
  del.addEventListener('click', async () => {
    if (del.dataset.sure !== '1') { del.dataset.sure = '1'; del.textContent = 'Wirklich löschen?'; setTimeout(() => { del.dataset.sure = ''; del.textContent = '🗑 Löschen'; }, 4000); return; }
    const res = await api(`/api/admin/reviews/${r.id}`, { method: 'DELETE' });
    if (!res.ok) return toast(res.data.error || 'Löschen fehlgeschlagen.', true);
    toast('Bewertung gelöscht'); loadReviews();
  });
  const acts = el('div', { className: 'rv-acts' },
    ...(r.status !== 'freigegeben' ? [act('✓ Freigeben', { status: 'freigegeben' }, 'primary small')] : []),
    ...(r.status !== 'ausgeblendet' ? [act('Ausblenden', { status: 'ausgeblendet' })] : []),
    act(r.verified ? 'Verifiziert entfernen' : '✓ Als verifiziert markieren', { verified: !r.verified }), trBtn(r), del);
  return el('article', { className: `rv-item ${r.status}` },
    el('div', { className: 'rv-head' }, starsEl(r.rating), el('strong', { textContent: r.name }), el('span', { className: 'rv-meta', textContent: `öffentlich: „${r.displayName}“` }), tags),
    el('div', { className: 'rv-meta', textContent: meta }),
    el('p', { className: 'rv-text', textContent: r.text }),
    ...(r.images.length ? [imgs] : []), acts);
}
const TR_NAMES = { de: 'Deutsch', en: 'Englisch', fr: 'Französisch', pl: 'Polnisch', ru: 'Russisch', hr: 'Kroatisch/BKS', sq: 'Albanisch', it: 'Italienisch', es: 'Spanisch', nl: 'Niederländisch', tr: 'Türkisch', ko: 'Koreanisch', ar: 'Arabisch' };
function trBtn(r) {
  const b = el('button', { className: 'ghost small', type: 'button', textContent: '🌐 Übersetzungen' });
  b.addEventListener('click', () => openTr(r));
  return b;
}
async function openTr(r) {
  $('#trInfo').textContent = `${r.name} · Original: ${r.text}`;
  $('#trList').replaceChildren(el('p', { className: 'muted', textContent: 'Lädt …' }));
  $('#trDlg').showModal();
  const res = await api(`/api/admin/reviews/${r.id}/translations`);
  if (!res.ok) return $('#trList').replaceChildren(el('p', { className: 'muted', textContent: res.data.error || 'Fehler' }));
  const d = res.data;
  $('#trList').replaceChildren(...d.langs.filter((l) => l !== d.from).map((l) => {
    const ta = el('textarea', { rows: 3, value: d.translations[l] || '', placeholder: 'noch keine Übersetzung – wird beim ersten Aufruf automatisch erstellt', dir: l === 'ar' ? 'rtl' : 'auto' });
    const save = el('button', { className: 'ghost small', type: 'button', textContent: 'Speichern' });
    save.addEventListener('click', async () => {
      const x = await api(`/api/admin/reviews/${r.id}/translations`, { method: 'PUT', body: JSON.stringify({ lang: l, text: ta.value }) });
      if (!x.ok) return toast(x.data.error || 'Fehler', true);
      toast(ta.value.trim() ? `${TR_NAMES[l]} gespeichert ✓` : `${TR_NAMES[l]} gelöscht – wird neu übersetzt`);
    });
    return el('div', { className: 'cp-row' }, el('div', { className: 'cp-main' }, el('strong', { textContent: TR_NAMES[l] }), save), ta);
  }));
}
async function revPatch(id, patch) {
  const res = await api(`/api/admin/reviews/${id}`, { method: 'PATCH', body: JSON.stringify(patch) });
  if (!res.ok) return toast(res.data.error || 'Speichern fehlgeschlagen.', true);
  toast(patch.status === 'freigegeben' ? 'Veröffentlicht ✓' : patch.status === 'ausgeblendet' ? 'Ausgeblendet' : res.data.verified ? 'Als verifiziert markiert ✓' : 'Verifiziert entfernt');
  loadReviews();
}
async function loadReviews() {
  rvState.urls.forEach((u) => URL.revokeObjectURL(u)); rvState.urls = [];
  document.querySelectorAll('#revDlg [data-rv]').forEach((b) => b.classList.toggle('active', b.dataset.rv === rvState.filter));
  const res = await api(`/api/admin/reviews${rvState.filter ? `?status=${rvState.filter}` : ''}`);
  if (!res.ok) { $('#revList').replaceChildren(el('p', { className: 'muted', textContent: res.data.error || 'Bewertungen konnten nicht geladen werden.' })); return; }
  setRevBadge(res.data.counts.neu || 0);
  document.querySelectorAll('#revDlg [data-rv]').forEach((b) => { const n = b.dataset.rv ? res.data.counts[b.dataset.rv] || 0 : Object.values(res.data.counts).reduce((a, c) => a + c, 0); b.textContent = `${b.textContent.replace(/ \(\d+\)$/, '')} (${n})`; });
  $('#revList').replaceChildren(...(res.data.reviews.length ? res.data.reviews.map(revItem) : [el('p', { className: 'muted', textContent: 'Keine Bewertungen in dieser Ansicht.' })]));
}
$('#revBtn').addEventListener('click', () => { $('#revDlg').showModal(); loadReviews(); });
$('#revDlg').addEventListener('close', () => { rvState.urls.forEach((u) => URL.revokeObjectURL(u)); rvState.urls = []; });
document.querySelectorAll('#revDlg [data-rv]').forEach((b) => b.addEventListener('click', () => { rvState.filter = b.dataset.rv; loadReviews(); }));

$('#feedBtn').addEventListener('click', () => {
  $('#feedUrl').textContent = state.info.feedUrl;
  $('#mailState').textContent = state.info.mailEnabled
    ? '✉️ E-Mail-Benachrichtigungen sind aktiv.'
    : '✉️ E-Mail-Benachrichtigungen sind aus (Postfach-Passwort SMTP_PASS im Worker setzen).';
  $('#feedDlg').showModal();
});
$('#feedCopy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(state.info.feedUrl); toast('Adresse kopiert ✓'); }
  catch { toast('Kopieren nicht möglich – bitte manuell markieren.', true); }
});

// Bei offener Session direkt rein, sonst Login
(async () => {
  if (!getToken()) { showLogin(); return; }
  const r = await api('/api/admin/info');
  if (r.ok) { state.info = r.data; state.mailEnabled = r.data.mailEnabled; setRevBadge(r.data.reviewsNew); $('#dashView').hidden = false; $('#logoutBtn').hidden = false; pushState(); await load(); handleTapReturn(); }
  else if (r.status === 503) { $('#loginView').hidden = false; $('#loginError').textContent = r.data.error; }
})();

// ───────── Live-Anzeige: laufender Termin (mit Fortschritt) bzw. nächster Termin heute (Countdown) ─────────
const berlinNow = () => {
  const o = {};
  for (const p of new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date())) o[p.type] = p.value;
  return { ymd: `${o.year}-${o.month}-${o.day}`, h: Number(o.hour), min: Number(o.minute) + Number(o.second) / 60 };
};
const SOON_MIN = 120; // so lange vorher wird der nächste Termin hervorgehoben
let liveUpcoming = [], liveKey = '';
async function liveFetch() {
  if (state.scope === 'upcoming' && state.bookings.length) { liveUpcoming = state.bookings; return; }
  const r = await api('/api/admin/bookings?scope=upcoming');
  if (r.ok) liveUpcoming = r.data.bookings;
}
// VIN gegenprüfen: fsc.codes (Standard, kein Direktlink → VIN kopieren), mdecoder.com (kostenlos, BMW/MINI, Direktlink mit VIN); bimmer.work hat keinen Direktlink → VIN kopieren
const vinClean = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
// Decoder für Ausstattungscodes; copy: VIN muss dort eingefügt werden (kein Direktlink möglich)
// Nur Decoder, die die volle VIN auswerten: Seiten mit „letzten 7 Stellen“ (ETK-Kataloge) kennen neue G-/U-Modelle
// oft nicht und liefern dann ein falsches, älteres Fahrzeug mit gleicher Seriennummer.
const VIN_DECODERS = [
  { name: 'fsc.codes', note: 'Standard · kostenlos, 2 Abfragen pro Tag · volle VIN wird kopiert, dort einfügen', url: () => 'https://fsc.codes/pages/vin-decoder-app', copy: true },
  { name: 'bimmer.work', note: 'Modell, Baudatum, alle SA-Codes, Bilder · VIN wird kopiert, dort einfügen', url: () => 'https://bimmer.work/', copy: true },
  { name: 'mdecoder.com', note: 'Modell, Farbe, Polster, SA-Codes · Tageslimit je Internetverbindung', url: (v) => `https://www.mdecoder.com/decode/${v}` },
  { name: 'outvin.com', note: 'kostenpflichtig (Credits) · wenn beide oben nicht gehen · VIN wird kopiert', url: () => 'https://www.outvin.com/', copy: true },
];
function vinLink(b, cls, text) {
  const a = el('button', { className: cls, type: 'button', title: 'Fahrzeugdaten prüfen', textContent: text });
  a.addEventListener('click', () => openVin(b));
  return a;
}
// ───────── Um Bewertung bitten (einmalig je Kunde) ─────────
async function openInvites() {
  const box = $('#invList'), btn = $('#invSend');
  box.replaceChildren(el('p', { className: 'muted small-text', textContent: 'Lädt …' }));
  btn.hidden = true; $('#invDlg').showModal();
  const { ok, data } = await api('/api/admin/review-invites');
  if (!ok) return box.replaceChildren(el('p', { className: 'muted', textContent: data.error || 'Fehler' }));
  if (!data.candidates.length) return box.replaceChildren(el('p', { className: 'muted', textContent: 'Niemand offen – alle abgeschlossenen Kunden haben schon bewertet oder wurden bereits angefragt.' }));
  if (!data.mailEnabled) return box.replaceChildren(el('p', { className: 'muted', textContent: 'E-Mail-Versand ist nicht eingerichtet.' }));
  box.replaceChildren(...data.candidates.map((c) => {
    const lab = el('label', { className: 'inv-row' });
    const cb = el('input', { type: 'checkbox', checked: true }); cb.dataset.code = c.code;
    lab.append(cb, el('span', { textContent: `${c.name} · ${fmtD(c.date)} · ${c.service}${c.lang !== 'de' ? ' · ' + c.lang.toUpperCase() : ''}` }));
    return lab;
  }));
  const upd = () => { const n = box.querySelectorAll('input:checked').length; btn.querySelector('.label').textContent = `An ${n} Kunde${n === 1 ? 'n' : 'n'} senden`; btn.disabled = !n; delete btn.dataset.sure; };
  box.querySelectorAll('input').forEach((x) => x.addEventListener('change', upd));
  btn.hidden = false; upd();
}
async function sendInvites() {
  const btn = $('#invSend'); if (btn.disabled) return;
  const codes = [...$('#invList').querySelectorAll('input:checked')].map((x) => x.dataset.code);
  if (btn.dataset.sure !== '1') { btn.dataset.sure = '1'; btn.querySelector('.label').textContent = `Wirklich ${codes.length} Mail${codes.length === 1 ? '' : 's'} senden?`; return; }
  btn.disabled = true; btn.classList.add('loading');
  const r = await api('/api/admin/review-invites', { method: 'POST', body: JSON.stringify({ codes }) });
  btn.disabled = false; btn.classList.remove('loading');
  if (!r.ok) return toast(r.data.error || 'Fehler', true);
  toast(`✓ ${r.data.sent} gesendet${r.data.failed ? `, ${r.data.failed} fehlgeschlagen` : ''}${r.data.skipped ? `, ${r.data.skipped} übersprungen` : ''}`, r.data.failed > 0);
  openInvites(); load();
}
$('#invBtn').addEventListener('click', openInvites);
// ───────── Vorlaufzeit (frühester buchbarer Termin) ─────────
const LEAD_PRESETS = [0, 60, 120, 180, 240, 360, 720, 1440, 2880, 4320];
function fmtLead(min) {
  if (!min) return 'keine (sofort buchbar)';
  if (min % 1440 === 0) return `${min / 1440} Tag${min === 1440 ? '' : 'e'}`;
  const h = min / 60;
  return `${String(h).replace('.', ',')} Std.`;
}
function markLead(min) {
  $('#leadChips').querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', Number(b.dataset.min) === min));
  $('#leadHours').value = String(min / 60);
}
async function openLead() {
  $('#leadNow').textContent = 'Lädt …';
  $('#leadDlg').showModal();
  const { ok, data } = await api('/api/admin/settings');
  if (!ok) { $('#leadNow').textContent = data.error || 'Fehler'; return; }
  $('#leadNow').textContent = `Aktuell: ${fmtLead(data.leadMinutes)}${data.leadMinutes === data.leadDefault ? ' (Standard)' : ''}`;
  $('#leadChips').replaceChildren(...LEAD_PRESETS.map((m) => {
    const b = el('button', { type: 'button', className: 'seg-btn', textContent: m ? fmtLead(m) : 'Keine' });
    b.dataset.min = m;
    b.addEventListener('click', () => markLead(m));
    return b;
  }));
  markLead(data.leadMinutes);
}
async function saveLead() {
  const h = Number(String($('#leadHours').value).replace(',', '.'));
  if (!Number.isFinite(h) || h < 0 || h > 336) return toast('Bitte 0 bis 336 Stunden eingeben.', true);
  const min = Math.round(h * 60);
  const btn = $('#leadSave'); btn.disabled = true; btn.classList.add('loading');
  const r = await api('/api/admin/settings', { method: 'PUT', body: JSON.stringify({ leadMinutes: min }) });
  btn.disabled = false; btn.classList.remove('loading');
  if (!r.ok) return toast(r.data.error || 'Fehler', true);
  toast(`✓ Vorlaufzeit: ${fmtLead(r.data.leadMinutes)}`);
  $('#leadDlg').close();
}
$('#leadBtn').addEventListener('click', openLead);
$('#leadSave').addEventListener('click', saveLead);
$('#leadHours').addEventListener('input', () => {
  const m = Math.round(Number(String($('#leadHours').value).replace(',', '.')) * 60);
  $('#leadChips').querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', Number(b.dataset.min) === m));
});
$('#invSend').addEventListener('click', sendInvites);
// ───────── Gutscheine ─────────
const cpEuro = (n) => `${String(n).replace('.', ',')} €`;
const cpDate = (ymd) => { const [y, m, d] = ymd.split('-'); return `${d}.${m}.${y}`; };
async function loadCoupons() {
  const { ok, data } = await api('/api/admin/coupons');
  if (!ok) { $('#cpList').replaceChildren(el('p', { className: 'muted', textContent: data.error || 'Fehler' })); return; }
  const svcName = Object.fromEntries(data.services.map((s) => [s.id, s.label]));
  if (data.maxVehicles) $('#cpMin').max = data.maxVehicles;
  if (!$('#cpSvcs').childElementCount) {
    // Kombis (Store + Remote Start) nicht einzeln: ein Gutschein für die Store-Leistung gilt automatisch auch für ihre Kombi
    $('#cpSvcs').replaceChildren(...data.services.filter((s) => !s.base).map((s) => el('label', { className: 'consent' },
      Object.assign(el('input', { type: 'checkbox', value: s.id }), { checked: s.id === 'fullscreen_only' }),
      el('span', { className: 'box', ariaHidden: 'true' }), el('span', { textContent: `${s.label} (${s.price} €)` }))));
  }
  if (!data.coupons.length) { $('#cpList').replaceChildren(el('p', { className: 'muted', textContent: 'Noch keine Gutscheine.' })); return; }
  $('#cpList').replaceChildren(...data.coupons.map((c) => {
    const expired = c.validUntil && c.validUntil < data.today, full = c.maxUses != null && c.uses >= c.maxUses;
    const state = !c.active ? 'pausiert' : expired ? 'abgelaufen' : full ? 'aufgebraucht' : 'aktiv';
    const toggle = el('button', { type: 'button', className: 'ghost small', textContent: c.active ? 'Pausieren' : 'Aktivieren' });
    toggle.addEventListener('click', async () => {
      toggle.disabled = true;
      const r = await api(`/api/admin/coupons/${encodeURIComponent(c.code)}`, { method: 'PATCH', body: JSON.stringify({ active: !c.active }) });
      if (!r.ok) { toggle.disabled = false; return toast(r.data.error || 'Fehler', true); }
      toast(c.active ? `${c.code} pausiert` : `✓ ${c.code} aktiv`); loadCoupons();
    });
    const del = el('button', { type: 'button', className: 'ghost small', textContent: 'Löschen' });
    del.addEventListener('click', async () => {
      if (!confirm(`Gutschein ${c.code} löschen? Bestehende Buchungen behalten ihren Rabatt.`)) return;
      const r = await api(`/api/admin/coupons/${encodeURIComponent(c.code)}`, { method: 'DELETE' });
      if (!r.ok) return toast(r.data.error || 'Fehler', true);
      toast(`${c.code} gelöscht`); loadCoupons();
    });
    const meta = [`−${cpEuro(c.amount)}`, c.services.map((s) => svcName[s] || s).join(', '),
      `${c.uses}× eingelöst${c.maxUses != null ? ` von ${c.maxUses}` : ''}`, ...(c.minVehicles ? [`ab ${c.minVehicles} Fahrzeugen`] : []),
      ...(c.validUntil ? [`bis ${cpDate(c.validUntil)}`] : []), ...(c.note ? [c.note] : [])];
    return el('div', { className: 'cp-row' + (state === 'aktiv' ? '' : ' off') },
      el('div', { className: 'cp-main' }, el('strong', { className: 'cp-code', textContent: c.code }), el('span', { className: 'cp-state cp-' + state, textContent: state })),
      el('p', { className: 'muted small-text', textContent: meta.join(' · ') }),
      el('div', { className: 'cp-actions' }, toggle, del));
  }));
}
async function openCoupons() {
  $('#cpList').replaceChildren(el('p', { className: 'muted', textContent: 'Lädt …' }));
  $('#cpDlg').showModal();
  loadCoupons();
}
async function saveCoupon() {
  const body = { code: $('#cpCode').value.trim().toUpperCase().replace(/\s/g, ''), amount: Number(String($('#cpAmount').value).replace(',', '.')),
    maxUses: $('#cpMax').value ? Number($('#cpMax').value) : null, minVehicles: $('#cpMin').value ? Number($('#cpMin').value) : null,
    validUntil: $('#cpUntil').value || null, note: $('#cpNote').value.trim(),
    services: [...$('#cpSvcs').querySelectorAll('input:checked')].map((i) => i.value) };
  const btn = $('#cpSave'); btn.disabled = true; btn.classList.add('loading');
  const r = await api('/api/admin/coupons', { method: 'POST', body: JSON.stringify(body) });
  btn.disabled = false; btn.classList.remove('loading');
  if (!r.ok) return toast(r.data.error || 'Fehler', true);
  toast(`✓ Gutschein ${r.data.code} angelegt`);
  ['#cpCode', '#cpAmount', '#cpMax', '#cpMin', '#cpUntil', '#cpNote'].forEach((s) => { $(s).value = ''; });
  loadCoupons();
}
$('#cpBtn').addEventListener('click', openCoupons);

// ───────── Freigeschaltete VINs (LiveCockpit) ─────────
let lcvData = [];
async function openLcv() {
  $('#lcvList').replaceChildren(el('p', { className: 'muted', textContent: 'Lädt …' }));
  $('#lcvCount').textContent = '';
  $('#lcvDlg').showModal();
  const r = await api('/api/admin/livecockpit/unlocked');
  if (!r.ok) return $('#lcvList').replaceChildren(el('p', { className: 'muted', textContent: r.data.error || 'Fehler' }));
  lcvData = r.data.vehicles; renderLcv();
}
function renderLcv() {
  const q = $('#lcvSearch').value.trim().toLowerCase();
  const rows = lcvData.filter((v) => !q || [v.vin, v.code, v.label, v.note, ...(v.bookings || []).flatMap((b) => [b.name, b.code])].some((x) => String(x || '').toLowerCase().includes(q)));
  $('#lcvCount').textContent = `${rows.length} von ${lcvData.length} Fahrzeugen · ${lcvData.filter((v) => v.vin).length} mit bekannter FIN`;
  $('#lcvList').replaceChildren(...rows.map((v) => {
    const main = el('div', { className: 'cp-main' }, el('strong', { className: 'mono', textContent: v.vin || 'FIN unbekannt' }), el('span', { className: 'pay-tag', textContent: v.code }));
    if (v.channel) main.append(el('span', { className: 'pay-tag', textContent: v.channel }));
    const info = [v.label, v.note, v.added && 'seit ' + fmtD(v.added)].filter(Boolean).join(' · ');
    const row = el('div', { className: 'cp-row' + (v.vin ? '' : ' off') }, main, el('p', { className: 'muted small-text', textContent: info }));
    (v.bookings || []).forEach((b) => row.append(el('p', { className: 'small-text', textContent: `👤 ${b.name} · ${b.code} · ${fmtD(b.date)} · ${b.service}` })));
    const acts = el('div', { className: 'cp-main' });
    if (v.vin) {
      const c = el('button', { className: 'ghost small', type: 'button', textContent: '📋 FIN kopieren' });
      c.addEventListener('click', async () => { try { await navigator.clipboard.writeText(v.vin); toast('FIN kopiert ✓'); } catch { toast(v.vin); } });
      const chk = el('button', { className: 'ghost small', type: 'button', textContent: '🔍 Prüfen' });
      chk.addEventListener('click', () => openVin({ vin: v.vin, name: v.bookings?.[0]?.name || v.label || '', code: v.bookings?.[0]?.code || v.code }));
      acts.append(c, chk);
    } else {
      const inp = el('input', { className: 'mono', placeholder: 'FIN nachtragen', maxLength: 20, autocomplete: 'off' });
      const save = el('button', { className: 'ghost small', type: 'button', textContent: 'Zuordnen' });
      save.addEventListener('click', async () => {
        const r = await api('/api/admin/livecockpit/unlocked', { method: 'POST', body: JSON.stringify({ code: v.code, vin: inp.value }) });
        if (!r.ok) return toast(r.data.error || 'Fehler', true);
        toast('FIN zugeordnet ✓'); openLcv();
      });
      acts.append(inp, save);
    }
    row.append(acts);
    return row;
  }));
}
$('#lcvBtn').addEventListener('click', openLcv);
$('#lcvSearch').addEventListener('input', renderLcv);
$('#cpSave').addEventListener('click', saveCoupon);
$('#cpCode').addEventListener('input', () => { const i = $('#cpCode'); const v = i.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''); if (v !== i.value) i.value = v; });
function openVin(b) {
  const vin = vinClean(b.vin);
  $('#vinInfo').textContent = `${vin} · ${b.name || ''} · ${b.code}`;
  const mk = (d) => {
    const a = el('a', { className: 'ghost small vin-dec', href: d.url(vin), target: '_blank', rel: 'noopener noreferrer' });
    a.append(el('strong', { textContent: d.name + ' ↗' }), el('span', { className: 'muted small-text', textContent: d.note }));
    if (d.copy) a.addEventListener('click', () => { navigator.clipboard?.writeText(vin).then(() => toast('VIN kopiert ✓'), () => {}); });
    return a;
  };
  const links = $('#vinLinks');
  links.replaceChildren(...(vin.length === 17 ? VIN_DECODERS.map(mk) : [el('p', { className: 'muted small-text', textContent: `VIN hat ${vin.length} statt 17 Zeichen – bitte im Auftrag korrigieren (✎ Bearbeiten).` })]));
  const cp = el('button', { className: 'ghost small', type: 'button', textContent: '📋 VIN kopieren' });
  cp.addEventListener('click', () => navigator.clipboard?.writeText(vin).then(() => toast('VIN kopiert ✓'), () => prompt('VIN:', vin)));
  links.append(cp);
  $('#vinDlg').showModal();
}
function liveTags(b) {
  const t = [];
  const paid = b.payment_status === 'bezahlt';
  t.push(el('span', { className: paid ? 'paid' : 'warn', textContent: paid ? '✓ bezahlt' : b.payment_status === 'angezahlt' ? `◐ ${depositText(b)}` : b.pay_method === 'vorort' ? 'zahlt vor Ort mit Karte' : 'unbezahlt' }));
  if (b.extraPaid) t.push(el('span', { className: 'paid', textContent: `+${String(b.extraPaid).replace('.', ',')} € Zahlungslink ✓` }));
  if (b.extraOpen) t.push(el('span', { className: 'warn', textContent: `${String(b.extraOpen).replace('.', ',')} € Link offen` }));
  if (b.location) t.push(el('span', { textContent: b.location === 'vorort' ? '📍 vor Ort' : '💻 remote' }));
  if (b.lang && b.lang !== 'de') t.push(el('span', { textContent: b.lang.toUpperCase() }));
  if (b.vin) t.push(el('span', { textContent: `VIN ${b.vin}` }));
  if (b.tz && b.tz !== 'Europe/Berlin') t.push(el('span', { textContent: `🕐 ${b.tz}` }));
  if (b.unread) t.push(el('span', { className: 'warn', textContent: `✉ ${b.unread} ungelesen` }));
  return t;
}
function renderLive() {
  const box = $('#live');
  if (!box || $('#dashView').hidden) return;
  const now = berlinNow();
  // Nur offene Termine – abgeschlossene / nicht erschienene verschwinden sofort, dann rückt der nächste nach
  const real = liveUpcoming.filter((b) => b.status === 'offen' && b.date === now.ymd);
  const cur = real.find((b) => b.hour === now.h);
  const next = !cur && real.filter((b) => b.hour > now.h).sort((a, c) => a.hour - c.hour)[0];
  const minsTo = next ? (next.hour - now.h) * 60 - now.min : Infinity;
  const b = cur || (minsTo <= SOON_MIN ? next : null);
  if (!b) { box.hidden = true; liveKey = ''; return; }
  const mode = cur ? (b.status === 'erledigt' ? 'done' : 'now') : 'soon';
  const left = cur ? Math.max(0, Math.ceil(60 - now.min)) : Math.max(0, Math.ceil(minsTo));
  const pct = cur ? Math.min(100, (now.min / 60) * 100) : 0;
  // Nur Countdown/Balken nachführen, solange sich Termin und Zustand nicht ändern (Buttons bleiben stabil)
  const key = `${b.code}|${mode}|${b.payment_status}|${b.unread}|${b.lcApproved}`;
  if (key === liveKey) {
    const s = box.querySelector('.live-count strong'); if (s) s.textContent = cur || left < 60 ? `${left}` : `${Math.floor(left / 60)}:${pad(left % 60)}`;
    const bar = box.querySelector('.live-bar i'); if (bar) bar.style.width = `${pct.toFixed(1)}%`;
    return;
  }
  liveKey = key;
  box.className = `live ${mode}`;
  box.hidden = false;
  const head = el('div', { className: 'live-head' }, el('span', { className: 'live-dot' }),
    el('span', { textContent: mode === 'now' ? 'Läuft gerade' : mode === 'done' ? 'Gerade abgeschlossen' : 'Als Nächstes' }),
    el('span', { className: 'live-time', textContent: `heute ${pad(b.hour)}:00–${pad(b.hour + 1)}:00 · ${b.code}` }));
  const info = el('div', {}, el('h2', { className: 'live-name', textContent: b.name }),
    el('p', { className: 'live-svc', textContent: `${b.serviceLabel || ''}${b.price ? ` · ${b.price} €` : ''}` }),
    el('div', { className: 'live-tags' }, ...liveTags(b)));
  if (b.note) info.append(el('div', { className: 'live-note', textContent: `„${b.note}“` }));
  if (b.lcCode) info.append(lcBox(b));
  const cnt = el('div', { className: 'live-count' },
    el('strong', { textContent: cur || left < 60 ? `${left}` : `${Math.floor(left / 60)}:${pad(left % 60)}` }),
    el('span', { textContent: cur ? 'Min. übrig' : left < 60 ? 'Min. bis Start' : 'Std. bis Start' }));
  const body = el('div', { className: 'live-body' }, info, cnt);
  if (cur) { const bar = el('div', { className: 'live-bar' }, el('i')); bar.firstChild.style.width = `${pct.toFixed(1)}%`; body.append(bar); }
  const acts = el('div', { className: 'live-acts' });
  if (canTapPay(b)) acts.append(tapPayBtn(b, 'ghost small live-pay'));
  if (b.phone) acts.append(el('a', { className: 'ghost small', href: `tel:${b.phone.replace(/[^\d+]/g, '')}`, textContent: `📞 ${b.phone}` }));
  const wa = b.phone && waNumber(b.phone);
  if (wa) acts.append(el('a', { className: 'ghost small', href: `https://wa.me/${wa}`, target: '_blank', rel: 'noopener', textContent: '💬 WhatsApp' }));
  if (b.email) { const m = el('button', { className: 'ghost small', type: 'button', textContent: '✉ Nachricht' }); m.addEventListener('click', () => openMsg(b, null)); acts.append(m); }
  if (b.status !== 'erledigt') { const d = el('button', { className: 'ghost small', type: 'button', textContent: '✓ Abschließen' }); d.addEventListener('click', () => openDone(b)); acts.append(d); }
  if (!cur) { const v = el('button', { className: 'ghost small', type: 'button', textContent: '⇄ Verschieben' }); v.addEventListener('click', () => openMove(b)); acts.append(v); }
  if (b.status !== 'erledigt' && b.status !== 'reserviert') { const o = el('button', { className: 'ghost small', type: 'button', textContent: b.location === 'vorort' ? '💻 Auf Remote' : '📍 Auf vor Ort' }); o.addEventListener('click', () => openLoc(b)); acts.append(o); }
  if (b.vin) acts.append(vinLink(b, 'ghost small', '🔍 VIN prüfen'));
  { const e = el('button', { className: 'ghost small', type: 'button', textContent: '✎ Bearbeiten' }); e.addEventListener('click', () => openEdit(b)); acts.append(e); }
  if (b.status !== 'reserviert') { const z = el('button', { className: 'ghost small', type: 'button', textContent: '💶 Zahlungslink' }); z.addEventListener('click', () => openPay(b)); acts.append(z); }
  body.append(acts);
  box.replaceChildren(head, body);
}
// Statuswechsel sofort in die Live-Anzeige übernehmen (nicht erst beim nächsten 15-s-Takt)
function liveSetStatus(code, status) {
  const lb = liveUpcoming.find((x) => x.code === code);
  if (lb) lb.status = status;
  liveKey = '';
  renderLive();
}
const liveRefresh = async () => { try { await liveFetch(); } catch { /* offline */ } liveKey = ''; renderLive(); };
// nach jedem Laden der Liste (anstehend) mitziehen
const _loadOrig = load;
load = async function () { await _loadOrig(); if (state.scope === 'upcoming') { liveUpcoming = state.bookings; liveKey = ''; renderLive(); } else if (!liveUpcoming.length) liveRefresh(); };
setInterval(renderLive, 15000);
setInterval(() => { if (!$('#dashView').hidden && !document.hidden) liveRefresh(); }, 120000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('#dashView').hidden) liveRefresh(); });

// ───────── Conversion-Trichter: Termin ausgewählt → Daten eingegeben → gebucht ─────────
// Der Worker liefert nur anonyme Tageszähler (keine Namen, keine Cookies). Die Karte oben zeigt die letzten 30 Tage,
// Tippen öffnet den Trichter mit Zeitraum-Umschalter. Rein lesend – an den Buchungen ändert sich dadurch nichts.
const fnState = { data: null, days: 30, at: 0, seq: 0, done: 0, busy: false, last: 0, touch: Date.now() };
const fnShiftYMD = (ymd, n) => { const d = fromYMD(ymd); d.setDate(d.getDate() + n); return toYMD(d); };
// Summe eines Zeitraums (days = 0 → gesamt). Gezählt wird pro Seitenaufruf; damit der Trichter stimmig bleibt, gilt:
// wer gebucht hat, hat auch einen Termin gewählt und Daten eingegeben (verlorene Signale werden so aufgefüllt),
// und „Daten eingegeben“ kann nie größer sein als „Termin ausgewählt“ (nie über 100 %).
function fnSum(days) {
  const d = fnState.data, s = { slot: 0, form: 0, booked: 0 };
  if (!d) return s;
  if (!days) { s.slot = Number(d.total.slot) || 0; s.form = Number(d.total.form) || 0; s.booked = Number(d.total.booked) || 0; }
  else {
    const from = fnShiftYMD(d.today, -(days - 1));
    d.days.forEach((x) => { if (x.day >= from && x.day <= d.today) { s.slot += Number(x.slot) || 0; s.form += Number(x.form) || 0; s.booked += Number(x.booked) || 0; } });
  }
  s.lifted = s.booked > Math.min(s.slot, s.form); // Buchung ohne gezählte Vorstufe (z. B. Auswahl vor Mitternacht) → wird unten ergänzt
  s.slot = Math.max(s.slot, s.booked);
  s.form = Math.min(Math.max(s.form, s.booked), s.slot);
  return s;
}
const fnPct = (a, b) => (b > 0 ? (a / b) * 100 : null);
const fnPctText = (p) => (p === null ? '–' : p > 0 && p < 1 ? '< 1 %' : p > 99 && p < 100 ? '> 99 %' : `${Math.round(p)} %`);
function fnRenderCard() {
  if (!$('#fnCard')) return;
  const s = fnSum(30);
  $('#fnRate').textContent = fnPctText(fnPct(s.booked, s.slot));
  $('#fnSub').textContent = !fnState.data ? 'Termin gewählt → gebucht' : s.slot ? `${s.booked} von ${s.slot} gebucht` : 'noch keine Daten';
}
function fnRender() {
  const body = $('#fnBody');
  if (!body) return;
  document.querySelectorAll('#funnelDlg [data-fn]').forEach((b) => {
    const on = Number(b.dataset.fn) === fnState.days;
    b.classList.toggle('active', on); b.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  const d = fnState.data;
  if (!d) { body.replaceChildren(fnState.at ? el('p', { className: 'muted', textContent: 'Lade …' }) : el('p', { className: 'fn-empty', textContent: 'Die Conversion-Zahlen konnten gerade nicht geladen werden.' })); return; }
  if (!d.since) { body.replaceChildren(el('p', { className: 'fn-empty', textContent: 'Noch keine Daten. Gezählt wird, sobald Besucher auf der Buchungsseite einen Termin auswählen.' })); return; }
  const s = fnSum(fnState.days);
  const note = el('p', { className: 'fn-note', textContent: `Gezählt seit ${fmtD(d.since)} pro Besuch der Buchungsseite – anonym, ohne Cookies, ohne Namen. „Daten eingegeben“: ab dem Eintippen des Namens. „Gebucht“: verbindliche Buchungen (bezahlt oder bestätigt) am Tag der Buchung – Anfragen und Reservierungen erst nach Freigabe bzw. Zahlung.${s.lifted ? ' Fehlende Vorstufen wurden aus den Buchungen ergänzt.' : ''}` });
  if (!s.slot) { body.replaceChildren(el('p', { className: 'fn-empty', textContent: 'In diesem Zeitraum hat noch niemand einen Termin ausgewählt.' }), note); return; }
  const steps = [
    { name: 'Termin ausgewählt', n: s.slot, share: 100 },
    { name: 'Daten eingegeben', n: s.form, share: fnPct(s.form, s.slot), drop: [fnPctText(fnPct(s.form, s.slot)), ' geben ihre Daten ein', s.slot - s.form, (k) => `${k} ${k === 1 ? 'springt' : 'springen'} ab`] },
    { name: 'Gebucht', n: s.booked, share: fnPct(s.booked, s.slot), goal: true, drop: s.form ? [fnPctText(fnPct(s.booked, s.form)), ' davon buchen', s.form - s.booked, (k) => `${k} ohne Buchung`] : null },
  ];
  const list = el('ol', { className: 'fn-steps' });
  const fills = [], prev = [...body.querySelectorAll('.fn-fill')].map((f) => f.style.width); // Balken laufen vom bisherigen Stand zum neuen
  steps.forEach((st, i) => {
    if (st.drop) list.append(el('li', { className: 'fn-drop' }, '↓ ', el('b', { textContent: st.drop[0] }), st.drop[1], st.drop[2] > 0 ? ` · ${st.drop[3](st.drop[2])}` : ''));
    const fill = el('span', { className: 'fn-fill' });
    if (prev[i]) fill.style.width = prev[i];
    fills.push([fill, st.n > 0 ? Math.max(3, Math.min(100, st.share)) : 0]);
    list.append(el('li', { className: `fn-step${st.goal ? ' is-goal' : ''}` },
      el('div', { className: 'fn-head' }, el('span', { className: 'fn-idx', textContent: String(i + 1) }), el('span', { className: 'fn-name', textContent: st.name }), el('span', { className: 'fn-num', textContent: String(st.n) })),
      el('div', { className: 'fn-barrow' }, el('div', { className: 'fn-track' }, fill), el('span', { className: 'fn-share', textContent: fnPctText(st.share) }))));
  });
  body.replaceChildren(
    el('div', { className: 'fn-hero' }, el('span', { textContent: 'Conversion-Rate' }), el('strong', { textContent: fnPctText(fnPct(s.booked, s.slot)) }),
      el('small', { textContent: `${s.booked} von ${s.slot} ${s.booked === 1 ? 'hat' : 'haben'} gebucht` })),
    list, note);
  requestAnimationFrame(() => requestAnimationFrame(() => fills.forEach(([f, w]) => { f.style.width = `${w}%`; })));
}
// Lädt die Zähler sofort. Fehler bleiben still: die letzten Zahlen bleiben stehen (ohne Zahlen zeigt die Karte „–“).
async function fnLoad() {
  const seq = ++fnState.seq;
  fnState.at = fnState.last = Date.now(); fnState.busy = true;
  const r = await api('/api/admin/funnel');
  const cur = seq === fnState.seq, ok = Boolean(r.ok && r.data && r.data.total && Array.isArray(r.data.days) && r.data.today);
  if (cur) fnState.busy = false;
  if (ok ? seq < fnState.done : !cur) return; // späte Antworten zählen noch (sehr langsames Netz), ältere überschreiben aber nie neuere
  const before = JSON.stringify(fnState.data);
  if (ok) { fnState.data = r.data; fnState.done = seq; } else fnState.at = 0;
  fnRenderCard();
  if ($('#funnelDlg') && $('#funnelDlg').open && (fnState.data ? JSON.stringify(fnState.data) !== before : !$('#fnBody .fn-empty'))) fnRender();
}
// Nachladen nur, wenn der Admin sichtbar ist und nicht schon eine Abfrage läuft (eine hängende gilt nach 15 s als verloren)
function fnPoll() {
  if (document.hidden || $('#dashView').hidden || (fnState.busy && Math.abs(Date.now() - fnState.last) < 15000)) return;
  fnLoad().catch(() => {});
}
if ($('#fnCard') && $('#funnelDlg') && $('#fnBody')) {
  $('#fnCard').addEventListener('click', () => {
    $('#fnBody').replaceChildren(el('p', { className: 'muted', textContent: 'Lade …' }));
    if (fnState.data) fnRender();
    $('#funnelDlg').showModal();
    fnLoad().catch(() => {});
  });
  document.querySelectorAll('#funnelDlg [data-fn]').forEach((b) => b.addEventListener('click', () => { fnState.days = Number(b.dataset.fn); fnRender(); }));
  // nach jedem Laden der Liste die Karte mitziehen (nicht abwarten – die Liste soll dadurch nie langsamer werden)
  const _loadFn = load;
  load = async function () { await _loadFn(); fnPoll(); };
  // Live: alle 5 s neue Zahlen holen, solange der Admin sichtbar ist. Ohne Bedienung (offen vergessener Rechner) nach 10 Min. nur noch
  // alle 20 s, nach 1 Std. alle 2 Min. – das schont das Tageskontingent der Datenbank, an der auch die Buchungsseite hängt.
  // Die erste Berührung holt sofort neue Zahlen. Math.abs: eine zurückgestellte Uhr hält das Nachladen nicht an.
  const fnIdle = () => Math.abs(Date.now() - fnState.touch) > 600000;
  const fnGap = () => (!fnIdle() ? 4500 : Math.abs(Date.now() - fnState.touch) > 3600000 ? 119500 : 19500);
  setInterval(() => { if (Math.abs(Date.now() - fnState.last) >= fnGap()) fnPoll(); }, 1000);
  ['pointerdown', 'keydown'].forEach((ev) => document.addEventListener(ev, () => { const idle = fnIdle(); fnState.touch = Date.now(); if (idle) fnPoll(); }, { passive: true }));
  document.addEventListener('visibilitychange', () => { if (document.hidden) return; fnState.touch = Date.now(); fnState.busy = false; fnPoll(); });
}
