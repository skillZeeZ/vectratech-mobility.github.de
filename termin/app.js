'use strict';

const API = window.TERMIN_API;
const $ = (s) => document.querySelector(s);
const pad = (n) => String(n).padStart(2, '0');
const toYMD = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromYMD = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const fmtLong = (d) => d.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

const state = {
  config: null,
  today: null,
  maxDate: null,
  viewMonth: null, // erster Tag des angezeigten Monats
  selectedDate: null, // 'YYYY-MM-DD'
  selectedSlot: null, // { hour, label }
};

// ───────── API ─────────
async function api(path, opts = {}) {
  let res;
  try {
    res = await fetch(API + path, { headers: { 'Content-Type': 'application/json' }, ...opts });
  } catch {
    return { ok: false, status: 0, data: { error: 'Server nicht erreichbar – bitte später erneut versuchen.' } };
  }
  let data = {};
  try { data = await res.json(); } catch { /* leer */ }
  return { ok: res.ok, status: res.status, data };
}

// ───────── Toast ─────────
let toastTimer;
function toast(msg, bad = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.toggle('bad', bad);
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
}

// ───────── Schritte / Panels ─────────
function setStep(n) {
  document.querySelectorAll('.steps li').forEach((li) => {
    const s = Number(li.dataset.step);
    li.classList.toggle('active', s === n);
    li.classList.toggle('done', s < n);
  });
}

function showPanel(id) {
  const current = document.querySelector('.panel.active');
  const next = document.getElementById(id);
  if (current === next) return;
  if (!current || reduceMotion) {
    current?.classList.remove('active');
    next.classList.add('active');
    return;
  }
  current.classList.remove('active');
  current.classList.add('leaving');
  setTimeout(() => {
    current.classList.remove('leaving');
    next.classList.add('active');
  }, 280);
}

// ───────── Kalender ─────────
function isOpenDay(d) {
  return Boolean(state.config.openingHours[d.getDay()]);
}

function renderCalendar() {
  const vm = state.viewMonth;
  $('#monthLabel').textContent = vm.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });

  const firstOfThis = new Date(state.today.getFullYear(), state.today.getMonth(), 1);
  const firstOfMax = new Date(state.maxDate.getFullYear(), state.maxDate.getMonth(), 1);
  $('#prevMonth').disabled = vm <= firstOfThis;
  $('#nextMonth').disabled = vm >= firstOfMax;

  const days = $('#days');
  days.replaceChildren();
  const offset = (vm.getDay() + 6) % 7; // Montag zuerst
  const count = new Date(vm.getFullYear(), vm.getMonth() + 1, 0).getDate();
  let i = 0;

  for (let k = 0; k < offset; k++) {
    const b = document.createElement('span');
    b.className = 'day blank';
    days.append(b);
  }
  for (let d = 1; d <= count; d++) {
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
    if (!disabled) btn.addEventListener('click', () => selectDate(ymd));
    days.append(btn);
  }
}

function changeMonth(delta) {
  state.viewMonth = new Date(state.viewMonth.getFullYear(), state.viewMonth.getMonth() + delta, 1);
  renderCalendar();
}

// ───────── Slots ─────────
async function selectDate(ymd) {
  state.selectedDate = ymd;
  state.selectedSlot = null;
  renderCalendar();
  setStep(2);

  const date = fromYMD(ymd);
  $('#slotsTitle').textContent = date.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
  $('#slotsSub').textContent = 'Lade verfügbare Zeiten …';

  const slots = $('#slots');
  slots.replaceChildren(...Array.from({ length: 6 }, () => Object.assign(document.createElement('div'), { className: 'skeleton' })));

  const { ok, data } = await api(`/api/slots?date=${ymd}`);
  if (state.selectedDate !== ymd) return; // inzwischen anderer Tag gewählt
  if (!ok) {
    slots.replaceChildren();
    $('#slotsSub').textContent = data.error || 'Fehler beim Laden.';
    return;
  }
  renderSlots(data);
}

function renderSlots(data) {
  const slots = $('#slots');
  slots.replaceChildren();
  const free = data.slots.filter((s) => s.status === 'free').length;
  $('#slotsSub').textContent = data.closed
    ? 'An diesem Tag ist geschlossen.'
    : free === 0 ? 'Leider ist an diesem Tag alles ausgebucht.' : `${free} von ${data.slots.length} Slots frei · je 60 Minuten`;

  data.slots.forEach((s, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `slot ${s.status}`;
    b.style.setProperty('--i', i);
    const strong = document.createElement('strong');
    strong.textContent = `${pad(s.hour)}:00`;
    const small = document.createElement('small');
    small.textContent = s.status === 'free' ? `bis ${pad(s.hour + 1)}:00` : s.status === 'booked' ? 'vergeben' : 'vorbei';
    const tag = document.createElement('i');
    tag.className = 'tag';
    b.append(tag, strong, small);
    b.setAttribute('aria-label', `${s.label} – ${small.textContent}`);

    if (s.status === 'free') {
      b.addEventListener('pointermove', (e) => {
        const r = b.getBoundingClientRect();
        b.style.setProperty('--mx', `${e.clientX - r.left}px`);
        b.style.setProperty('--my', `${e.clientY - r.top}px`);
      });
      b.addEventListener('click', () => chooseSlot(s, b));
    } else {
      b.addEventListener('click', () => {
        b.classList.remove('shake'); void b.offsetWidth; b.classList.add('shake');
      });
    }
    slots.append(b);
  });
}

function chooseSlot(slot, el) {
  state.selectedSlot = slot;
  el.classList.add('chosen');
  setTimeout(() => {
    renderSummary();
    setStep(3);
    showPanel('panel-form');
    setTimeout(() => $('#name').focus({ preventScroll: true }), 400);
  }, reduceMotion ? 0 : 220);
}

function renderSummary() {
  const date = fromYMD(state.selectedDate);
  const box = $('#summary');
  box.replaceChildren();
  const ico = document.createElement('div');
  ico.className = 'cal-ico';
  const m = document.createElement('b'); m.textContent = date.toLocaleDateString('de-DE', { month: 'short' });
  const d = document.createElement('span'); d.textContent = date.getDate();
  ico.append(m, d);
  const txt = document.createElement('div');
  const s = document.createElement('strong'); s.textContent = state.selectedSlot.label + ' Uhr';
  const sub = document.createElement('span'); sub.className = 'muted'; sub.textContent = fmtLong(date);
  txt.append(s, sub);
  box.append(ico, txt);
}

// ───────── Formular ─────────
function renderServices() {
  const box = $('#services');
  for (const s of state.config.services || []) {
    const label = document.createElement('label');
    label.className = 'service';
    const input = Object.assign(document.createElement('input'), { type: 'radio', name: 'service', value: s.id, required: true });
    input.addEventListener('change', () => box.classList.remove('invalid'));
    const dot = Object.assign(document.createElement('span'), { className: 'radio' });
    dot.setAttribute('aria-hidden', 'true');
    label.append(input, dot, Object.assign(document.createElement('span'), { textContent: s.label }));
    box.append(label);
  }
}
const selectedService = () => document.querySelector('input[name="service"]:checked');

function validate() {
  let ok = true;
  const name = $('#name'), email = $('#email');
  [name, email].forEach((el) => el.parentElement.classList.remove('invalid'));
  if (name.value.trim().length < 2) { name.parentElement.classList.add('invalid'); ok = false; }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.value.trim())) { email.parentElement.classList.add('invalid'); ok = false; }
  return ok;
}

async function submit(e) {
  e.preventDefault();
  $('#formError').textContent = '';
  if (!selectedService()) {
    const box = $('#services'); box.classList.remove('invalid'); void box.offsetWidth; box.classList.add('invalid');
    $('#formError').textContent = 'Bitte wähle eine Leistung aus.';
    return;
  }
  if (!validate()) { $('#formError').textContent = 'Bitte Name und gültige E-Mail angeben.'; return; }
  if (!$('#consent').checked) { $('#formError').textContent = 'Bitte bestätige die Datenschutzhinweise.'; return; }

  const btn = $('#submitBtn');
  btn.disabled = true; btn.classList.add('loading');

  const payload = {
    date: state.selectedDate,
    hour: state.selectedSlot.hour,
    service: selectedService().value,
    name: $('#name').value,
    email: $('#email').value,
    phone: $('#phone').value,
    note: $('#note').value,
    consent: $('#consent').checked,
  };
  const { ok, status, data } = await api('/api/bookings', { method: 'POST', body: JSON.stringify(payload) });
  btn.disabled = false; btn.classList.remove('loading');

  if (ok) return success(data);
  if (status === 409) {
    toast('Dieser Slot wurde gerade vergeben – bitte wähle einen anderen.', true);
    goBack();
    return;
  }
  $('#formError').textContent = data.error || 'Buchung fehlgeschlagen.';
}

function success(b) {
  const date = fromYMD(b.date);
  $('#doneText').textContent = `${b.name}, wir sehen uns am ${fmtLong(date)} von ${b.label} Uhr. Leistung: ${b.serviceLabel}.`;
  $('#doneCode').textContent = b.code;
  $('#icsLink').href = `${API}/api/bookings/${b.code}.ics`;
  setStep(4);
  document.querySelectorAll('.steps li').forEach((li) => li.classList.add('done'));
  showPanel('panel-done');
  $('#form').reset();
  if (!reduceMotion) setTimeout(confetti, 450);
}

function goBack() {
  setStep(2);
  showPanel('panel-pick');
  if (state.selectedDate) selectDate(state.selectedDate);
}

function restart() {
  state.selectedSlot = null;
  goBack();
}

// ───────── Verwalten ─────────
async function lookup() {
  const code = $('#codeInput').value.trim().toUpperCase();
  const out = $('#lookupResult');
  out.replaceChildren();
  if (!/^[A-F0-9]{8}$/.test(code)) { out.textContent = 'Der Code besteht aus 8 Zeichen (0–9, A–F).'; return; }
  const { ok, data } = await api(`/api/bookings/${code}`);
  if (!ok) { out.textContent = data.error || 'Nicht gefunden.'; return; }
  const cal = document.createElement('a');
  cal.className = 'ghost cal-btn'; cal.href = `${API}/api/bookings/${code}.ics`; cal.download = '';
  cal.textContent = '📅 In Kalender speichern';

  const p = document.createElement('p');
  p.textContent = `${data.name} · ${fmtLong(fromYMD(data.date))}, ${pad(data.hour)}:00 – ${pad(data.hour + 1)}:00 Uhr`
    + (data.serviceLabel ? ` · ${data.serviceLabel}` : '');
  const del = document.createElement('button');
  del.type = 'button'; del.className = 'danger'; del.textContent = 'Termin stornieren';
  let armed = false;
  del.addEventListener('click', async () => {
    if (!armed) { armed = true; del.textContent = 'Wirklich stornieren? Nochmal klicken'; return; }
    const r = await api(`/api/bookings/${code}`, { method: 'DELETE' });
    if (r.ok) {
      out.textContent = 'Termin wurde storniert.';
      toast('Termin storniert ✓');
      if (state.selectedDate === data.date && $('#panel-pick').classList.contains('active')) selectDate(state.selectedDate);
    } else out.textContent = r.data.error || 'Stornierung fehlgeschlagen.';
  });
  out.append(p, cal, del);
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
  (function frame(t) {
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    const life = (t - start) / 3000;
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

// ───────── Init ─────────
async function init() {
  const { ok, data } = await api('/api/config');
  if (!ok) { toast('Terminbuchung gerade nicht erreichbar – bitte später erneut versuchen.', true); return; }
  state.config = data;
  renderServices();
  state.today = fromYMD(data.today);
  state.maxDate = new Date(state.today); state.maxDate.setDate(state.maxDate.getDate() + data.bookingHorizonDays);
  state.viewMonth = new Date(state.today.getFullYear(), state.today.getMonth(), 1);
  $('#brandName').textContent = data.businessName;
  document.title = `Termin buchen · ${data.businessName}`;
  $('#year').textContent = new Date().getFullYear();
  renderCalendar();

  $('#prevMonth').addEventListener('click', () => changeMonth(-1));
  $('#nextMonth').addEventListener('click', () => changeMonth(1));
  $('#form').addEventListener('submit', submit);
  $('#backBtn').addEventListener('click', goBack);
  $('#againBtn').addEventListener('click', restart);
  $('#copyBtn').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('#doneCode').textContent); toast('Code kopiert ✓'); }
    catch { toast('Kopieren nicht möglich', true); }
  });
  $('#manageBtn').addEventListener('click', () => {
    $('#lookupResult').replaceChildren(); $('#codeInput').value = '';
    $('#manage').showModal();
  });
  $('#lookupBtn').addEventListener('click', lookup);
  $('#codeInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') lookup(); });
}

init();
