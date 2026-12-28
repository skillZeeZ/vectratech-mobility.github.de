'use strict';
// Weltraum-Erlebnis der Buchungsseite: Sternenhimmel, Warp beim Bestätigen, persönliche Begrüßung, VIP-Ticket.
// Reagiert auf Signale aus app.js (vt:step, vt:slot, vt:done) und braucht sonst nichts von der Buchungslogik.
(() => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = (s) => document.querySelector(s);
  const tx = (k, v) => (typeof t === 'function' ? t(k, v) : k);
  const firstName = (n) => String(n || '').trim().split(/\s+/)[0] || '';

  // ───────── Sternenhimmel ─────────
  const bg = $('.bg');
  const cv = document.createElement('canvas');
  cv.id = 'stars'; cv.setAttribute('aria-hidden', 'true');
  bg?.prepend(cv);
  const ctx = cv.getContext('2d');
  let W = 0, H = 0, DPR = 1, stars = [], speed = 1, target = 1, mx = 0, my = 0, pmx = 0, pmy = 0, shooting = null, running = true;
  const COLORS = ['255,255,255', '255,226,184', '242,181,122', '200,215,255'];
  function resize() {
    DPR = 1; // Sterne sind kleine Punkte: volle Bildschirmauflösung kostet viel GPU und sieht kaum anders aus
    W = cv.width = Math.round(innerWidth * DPR); H = cv.height = Math.round(innerHeight * DPR);
    cv.style.width = innerWidth + 'px'; cv.style.height = innerHeight + 'px';
    const n = Math.round(Math.min(320, (innerWidth * innerHeight) / 5200));
    stars = Array.from({ length: n }, () => newStar(true));
  }
  function newStar(any) {
    return { x: (Math.random() - .5) * W * 1.6, y: (Math.random() - .5) * H * 1.6, z: any ? Math.random() * W : W,
      c: COLORS[Math.random() < .7 ? 0 : 1 + Math.floor(Math.random() * 3)], tw: Math.random() * 6.28 };
  }
  let lastDraw = 0;
  function frame(ts) {
    if (!running) return;
    // im Ruhezustand reichen ~30 Bilder/s (Sterne ziehen langsam); beim Warp-Sprung volle Bildrate
    if (speed < 1.3 && target < 1.3 && ts - lastDraw < 30) { requestAnimationFrame(frame); return; }
    const step = Math.min(3, lastDraw ? (ts - lastDraw) / 16.7 : 1); // Bewegung zeitbasiert, unabhängig von der Bildrate
    lastDraw = ts;
    speed += (target - speed) * .06;
    pmx += (mx - pmx) * .05; pmy += (my - pmy) * .05;
    ctx.clearRect(0, 0, W, H);
    const cx = W / 2 + pmx * 40 * DPR, cy = H / 2 + pmy * 30 * DPR, f = W * .5, warp = speed > 2.5;
    // Sterne nach Farbe und (gerundeter) Helligkeit bündeln: ein Zeichenaufruf pro Gruppe statt pro Stern
    const groups = new Map();
    for (const s of stars) {
      const oz = s.z;
      s.z -= (reduce ? 0 : .35 * speed * step) * DPR;
      if (s.z < 1) { Object.assign(s, newStar(false)); continue; }
      const k = f / s.z, x = cx + s.x * k, y = cy + s.y * k;
      if (x < -50 || x > W + 50 || y < -50 || y > H + 50) { Object.assign(s, newStar(false)); continue; }
      const r = Math.max(.3, (1 - s.z / W) * 2.2) * DPR;
      const a = Math.min(1, (1 - s.z / W) * 1.3) * (.75 + .25 * Math.sin(ts / 600 + s.tw));
      const key = s.c + ',' + (Math.round(a * 8) / 8);
      let g = groups.get(key); if (!g) groups.set(key, g = []);
      g.push(warp ? [cx + s.x * (f / oz), cy + s.y * (f / oz), x, y, r] : [x, y, r]);
    }
    for (const [key, list] of groups) {
      if (warp) { // Warp: Sterne werden zu Lichtstreifen
        ctx.strokeStyle = `rgba(${key})`; ctx.lineWidth = 1.4 * DPR; ctx.beginPath();
        for (const [x0, y0, x, y] of list) { ctx.moveTo(x0, y0); ctx.lineTo(x, y); }
        ctx.stroke();
      } else {
        ctx.fillStyle = `rgba(${key})`; ctx.beginPath();
        for (const [x, y, r] of list) {
          if (r < 1.1) ctx.rect(x - r, y - r, r * 2, r * 2); // winzige Sterne: Quadrat statt Kreis
          else { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, 6.283); }
        }
        ctx.fill();
      }
    }
    // gelegentliche Sternschnuppe
    if (!reduce && !shooting && Math.random() < .004) {
      shooting = { x: Math.random() * W * .7, y: Math.random() * H * .35, vx: (6 + Math.random() * 5) * DPR, vy: (2 + Math.random() * 2) * DPR, life: 1 };
    }
    if (shooting) {
      const s = shooting, g = ctx.createLinearGradient(s.x, s.y, s.x - s.vx * 14, s.y - s.vy * 14);
      g.addColorStop(0, `rgba(255,236,210,${s.life})`); g.addColorStop(1, 'rgba(255,236,210,0)');
      ctx.strokeStyle = g; ctx.lineWidth = 1.6 * DPR;
      ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - s.vx * 14, s.y - s.vy * 14); ctx.stroke();
      s.x += s.vx; s.y += s.vy; s.life -= .012;
      if (s.life <= 0 || s.x > W + 200) shooting = null;
    }
    requestAnimationFrame(frame);
  }
  if (ctx) {
    resize(); addEventListener('resize', resize);
    addEventListener('pointermove', (e) => { mx = e.clientX / innerWidth - .5; my = e.clientY / innerHeight - .5; }, { passive: true });
    document.addEventListener('visibilitychange', () => { running = !document.hidden; if (running) requestAnimationFrame(frame); });
    requestAnimationFrame(frame);
  }
  // Warp-Sprung (z. B. bei bestätigter Buchung)
  window.spaceWarp = (ms = 1400) => {
    if (reduce) return;
    target = 28; document.documentElement.classList.add('warping');
    setTimeout(() => { target = 1; document.documentElement.classList.remove('warping'); }, ms);
  };

  // ───────── Fortschritt als Kometenbahn ─────────
  const steps = $('.steps');
  document.addEventListener('vt:step', (e) => {
    const n = Math.max(1, Math.min(4, e.detail?.n || 1));
    steps?.style.setProperty('--prog', ((n - 1) / 3).toFixed(3));
    if (n > 1 && !reduce) target = 4, setTimeout(() => { target = 1; }, 450); // kleiner Schub bei jedem Schritt
  });

  // ───────── Persönliche Begrüßung + VIP-Ticket ─────────
  const nameIn = $('#firstName'), greet = $('#vipGreet');
  function updateTicket() {
    const box = $('#summary');
    if (!box || !box.firstChild) return;
    box.classList.add('ticket');
    let tag = box.querySelector('.ticket-tag');
    if (!tag) {
      tag = document.createElement('div'); tag.className = 'ticket-tag';
      tag.append(Object.assign(document.createElement('span'), { className: 'crown', textContent: '👑' }), document.createElement('b'), document.createElement('small'));
      box.append(tag);
    }
    const fn = firstName(nameIn?.value);
    tag.querySelector('b').textContent = tx('vipTicket');
    tag.querySelector('small').textContent = fn || ' ';
    tag.classList.toggle('named', Boolean(fn));
  }
  function updateGreet() {
    const fn = firstName(nameIn?.value);
    if (!greet) return;
    if (fn.length >= 2) {
      const txt = tx('vipGreet', { name: fn });
      if (greet.textContent !== txt) { greet.textContent = txt; greet.classList.remove('pop'); void greet.offsetWidth; greet.classList.add('pop'); }
      greet.classList.add('show');
    } else greet.classList.remove('show');
    updateTicket();
  }
  let gt;
  nameIn?.addEventListener('input', () => { clearTimeout(gt); gt = setTimeout(updateGreet, 220); });
  document.addEventListener('vt:slot', () => setTimeout(updateGreet, 0));
  // Sprachwechsel: Texte neu setzen
  $('#langSelect')?.addEventListener('change', () => setTimeout(updateGreet, 0));

  // ───────── Bestätigt: Willkommen an Bord ─────────
  let done = null;
  function renderVip() {
    if (!done) return;
    const vip = $('#doneVip');
    const fn = firstName(done.name);
    if (vip) {
      vip.replaceChildren(
        Object.assign(document.createElement('span'), { className: 'crown big', textContent: '👑' }),
        Object.assign(document.createElement('strong'), { textContent: fn ? tx('vipWelcome', { name: fn }) : '' }),
        Object.assign(document.createElement('span'), { className: 'muted', textContent: tx('vipPromise') }));
      vip.hidden = !fn || Boolean(done.moved);
    }
  }
  $('#langSelect')?.addEventListener('change', () => setTimeout(renderVip, 0));
  document.addEventListener('vt:done', (e) => {
    done = e.detail || {};
    renderVip();
    setTimeout(() => window.spaceWarp(1600), 250);
  });
})();
