// Kundenbewertungen auf der Startseite: Liste (nur freigegebene), Formular mit Sternen und Fotos.
// Texte kommen aus versteckten data-i18n-Elementen (#rvStrings), damit die Sprachumschaltung der Seite greift.
(function () {
  var sec = document.getElementById('bewertungen');
  if (!sec) return;
  var API = window.TERMIN_API || 'https://vectratech-termine.vectratech.workers.dev';
  var MAX_IMG = 3, MAX_SIDE = 1600, MAX_BYTES = 850 * 1024, SHOW = 6;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var S = function (k) { var e = $('#rvStrings [data-i18n="' + k + '"]'); return e ? e.textContent : k; };
  var lang = function () { return document.documentElement.lang || 'de'; };
  var loc = function () { var l = lang(); return l === 'ar' ? 'ar-u-nu-latn' : l; }; // Zahlen/Daten mit westlichen Ziffern
  var el = function (tag, props) {
    var e = Object.assign(document.createElement(tag), props || {});
    for (var i = 2; i < arguments.length; i++) if (arguments[i] != null) e.append(arguments[i]);
    return e;
  };
  var CHECK = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3.2 3L13 4.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var starsEl = function (n, label) {
    var s = el('span', { className: 'rv-stars', role: 'img' });
    s.setAttribute('aria-label', label || (n + ' / 5'));
    s.append('★'.repeat(Math.round(n)), el('span', { className: 'off', textContent: '★'.repeat(5 - Math.round(n)) }));
    return s;
  };
  var relayout = function () { try { window.dispatchEvent(new Event('resize')); } catch (e) {} };

  // ───────── Liste ─────────
  var data = null, showAll = false;
  // Koreanische Namen nur teilweise zeigen („김*준“), auch wenn der Server sie noch ausgeschrieben liefert
  function pubName(n) {
    var p = String(n || '').replace(/\.$/, '').trim().split(/\s+/);
    if (!/^[가-힣]+$/.test(p.join(''))) return n;
    var f = p.length < 2 ? p[0] : p.length === 2 && p[0].length === 1 ? p.join('') : p[p.length - 1] + p.slice(0, -1).join('');
    return f.length < 2 ? f : f.length === 2 ? f[0] + '*' : f[0] + '*'.repeat(f.length - 2) + f[f.length - 1];
  }
  var trCache = {}; // id|sprache -> übersetzter Text
  function card(r) {
    var to = lang(), src = r.lang || 'de';
    var cut = function (t) { return t.length > 420 ? t.slice(0, 400).trimEnd() + ' …' : t; };
    var shown = r.text, showingTr = false;
    var text = el('p', { textContent: cut(r.text) });
    text.setAttribute('lang', src);
    var c = el('article', { className: 'rv-card' }, starsEl(r.rating), text);
    var more = el('button', { type: 'button', className: 'rv-more-txt', textContent: S('rv_readmore') });
    more.hidden = r.text.length <= 420;
    more.addEventListener('click', function () { text.textContent = shown; more.hidden = true; relayout(); });
    c.append(more);
    var show = function (t, l) { shown = t; text.textContent = cut(t); text.setAttribute('lang', l); more.hidden = t.length <= 420; };
    // Andere Sprache: automatisch in der eingestellten Sprache anzeigen, darunter "Original anzeigen"
    if (r.text && src !== to) {
      var key = r.id + '|' + to, tr = r.tr || trCache[key];
      var tb = el('button', { type: 'button', className: 'rv-more-txt rv-tr', textContent: S('rv_original') });
      tb.hidden = true;
      tb.addEventListener('click', function () {
        if (showingTr) { show(r.text, src); tb.textContent = S('rv_translate'); }
        else { show(trCache[key], to); tb.textContent = S('rv_original'); }
        showingTr = !showingTr; relayout();
      });
      c.append(tb);
      var apply = function (t) {
        // fehlerhafte Übersetzung (chinesische/japanische Zeichen dazwischen): lieber das Original stehen lassen
        var han = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/;
        if (to !== 'zh' && to !== 'ja' && han.test(t) && !han.test(r.text)) return;
        trCache[key] = t;
        if (t.trim() === r.text.trim()) return; // schon in der eingestellten Sprache geschrieben: nichts umschalten
        show(t, to); showingTr = true; tb.hidden = false; relayout();
      };
      if (tr) apply(tr);
      else fetch(API + '/api/reviews/' + r.id + '/translate?to=' + encodeURIComponent(to))
        .then(function (res) { return res.ok ? res.json() : Promise.reject(); })
        .then(function (d) { if (d.text && lang() === to) apply(d.text); })
        .catch(function () { /* dann bleibt das Original stehen */ });
    }
    if (r.images.length) {
      var pics = el('div', { className: 'rv-pics' });
      r.images.forEach(function (id) {
        var b = el('button', { type: 'button' }, el('img', { src: API + '/api/reviews/img/' + id, alt: S('rv_photo_alt'), loading: 'lazy', decoding: 'async' }));
        b.addEventListener('click', function () { zoom(API + '/api/reviews/img/' + id); });
        pics.append(b);
      });
      c.append(pics);
    }
    var when = '';
    try { when = new Date(r.date + 'T12:00:00').toLocaleDateString(loc(), { month: 'long', year: 'numeric' }); } catch (e) { when = r.date; }
    var foot = el('div', { className: 'rv-foot' }, el('strong', { textContent: pubName(r.name) }), el('span', { textContent: '· ' + when }));
    if (r.verified) { var bd = el('span', { className: 'rv-badge' }); bd.innerHTML = CHECK; bd.append(S('rv_verified')); foot.append(bd); }
    c.append(foot);
    return c;
  }
  function render() {
    var list = $('#rvList'), sum = $('#rvSum'), moreBtn = $('#rvMore');
    if (!data) return;
    if (!data.count) {
      sum.hidden = true; moreBtn.hidden = true;
      list.replaceChildren(el('p', { className: 'rv-empty', textContent: S('rv_empty') }));
      relayout(); return;
    }
    sum.hidden = false;
    var hr = document.getElementById('heroRate'); // kurze Fassung ganz oben auf der Startseite
    if (hr) {
      hr.children[0].style.setProperty('--f', (data.avg / 5 * 100) + '%');
      hr.children[1].textContent = data.avg.toLocaleString(loc(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
      hr.children[2].textContent = S(data.count === 1 ? 'rv_count1' : 'rv_count').replace('{n}', data.count);
      hr.classList.add('on');
    }
    $('#rvAvg').textContent = data.avg.toLocaleString(loc(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    var part = el('span', { className: 'rv-stars rv-part', textContent: '★★★★★', role: 'img' }); // anteilig gefüllt (z. B. 4,5)
    part.style.setProperty('--f', (data.avg / 5 * 100) + '%'); part.setAttribute('aria-label', data.avg + ' / 5');
    $('#rvAvgStars').replaceChildren(part);
    $('#rvCount').textContent = S(data.count === 1 ? 'rv_count1' : 'rv_count').replace('{n}', data.count) +
      (data.verifiedCount ? ' · ' + S('rv_count_ver').replace('{n}', data.verifiedCount) : '');
    var items = showAll ? data.reviews : data.reviews.slice(0, SHOW);
    list.replaceChildren(el('div', { className: 'rv-grid' }));
    items.forEach(function (r) { list.firstChild.append(card(r)); });
    moreBtn.hidden = showAll || data.reviews.length <= SHOW;
    relayout();
  }
  function load() {
    fetch(API + '/api/reviews').then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { if (d) { data = d; render(); } })
      .catch(function () { /* Bewertungen sind optional – Seite funktioniert ohne */ });
  }
  $('#rvMore').addEventListener('click', function () { showAll = true; render(); });
  document.addEventListener('vt:lang', function () { render(); }); // kommt von home.js, sobald die Texte stehen

  var zoomDlg = null;
  function zoom(src) {
    if (!zoomDlg) {
      zoomDlg = el('dialog', { className: 'rv-zoom' }, el('img', { alt: '' }));
      zoomDlg.addEventListener('click', function () { zoomDlg.close(); });
      document.body.append(zoomDlg);
    }
    zoomDlg.firstChild.src = src; zoomDlg.firstChild.alt = S('rv_photo_alt');
    zoomDlg.showModal();
  }

  // ───────── Formular ─────────
  var dlg = $('#rvDlg'), form = $('#rvForm'), files = [], linkKey = null;
  function resize(file) { // im Browser verkleinern und als JPEG neu kodieren (entfernt auch Standortdaten aus EXIF)
    return new Promise(function (ok, bad) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var k = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
        var cv = document.createElement('canvas');
        cv.width = Math.round(img.naturalWidth * k); cv.height = Math.round(img.naturalHeight * k);
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(url);
        var q = 0.85, out;
        do { out = cv.toDataURL('image/jpeg', q); q -= 0.1; } while (out.length * 0.75 > MAX_BYTES && q > 0.35);
        if (out.length * 0.75 > MAX_BYTES) return bad(new Error('size'));
        ok(out);
      };
      img.onerror = function () { URL.revokeObjectURL(url); bad(new Error('decode')); };
      img.src = url;
    });
  }
  function drawFiles() {
    var box = $('#rvFiles');
    box.replaceChildren();
    files.forEach(function (d, i) {
      var x = el('button', { type: 'button', textContent: '×' });
      x.setAttribute('aria-label', S('rv_remove'));
      x.addEventListener('click', function () { files.splice(i, 1); drawFiles(); });
      box.append(el('div', { className: 'rv-thumb' }, el('img', { src: d, alt: '' }), x));
    });
    if (files.length < MAX_IMG) {
      var inp = el('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp,image/heic,image/heif', multiple: true });
      inp.addEventListener('change', function () {
        var list = Array.prototype.slice.call(inp.files, 0, MAX_IMG - files.length);
        $('#rvErr').textContent = '';
        Promise.all(list.map(function (f) { return resize(f).catch(function () { return null; }); })).then(function (res) {
          if (res.some(function (x) { return !x; })) $('#rvErr').textContent = S('rv_img_err');
          files = files.concat(res.filter(Boolean)).slice(0, MAX_IMG); drawFiles();
        });
      });
      var add = el('label', { className: 'rv-add', textContent: '+' }, inp);
      add.setAttribute('aria-label', S('rv_photos'));
      box.append(add);
    }
  }
  function openForm() {
    $('#rvErr').textContent = '';
    $('#rvFormBody').hidden = false; $('#rvDone').hidden = true;
    drawFiles();
    dlg.showModal();
  }
  ['#rvWrite', '#rvWrite2'].forEach(function (s) { var b = $(s); if (b) b.addEventListener('click', openForm); });
  $('#rvClose').addEventListener('click', function () { dlg.close(); });
  dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var err = $('#rvErr'), btn = $('#rvSend'), fd = new FormData(form);
    var rating = Number(fd.get('rating') || 0);
    if (!rating) { err.textContent = S('rv_pick'); return; }
    if (!form.reportValidity()) return;
    btn.disabled = true; err.textContent = '';
    var body = { name: fd.get('name'), email: fd.get('email') || '', rating: rating, text: fd.get('text'), consent: $('#rvConsent').checked,
      images: files, lang: lang(), website: fd.get('website') || '', link: linkKey || undefined };
    fetch(API + '/api/reviews', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, d: d }; }); })
      .then(function (res) {
        btn.disabled = false;
        if (!res.ok) { err.textContent = res.d.error || S('rv_err'); return; }
        $('#rvFormBody').hidden = true; $('#rvDone').hidden = false;
        $('#rvDoneMail').hidden = Boolean(linkKey || res.d.verified);
        form.reset(); files = []; linkKey = null;
        $('#rvEmailWrap').hidden = false; $('#rvEmail').required = true; $('#rvLinked').hidden = true;
      })
      .catch(function () { btn.disabled = false; err.textContent = S('rv_err'); });
  });

  // ───────── Links aus Mails ─────────
  var qs = new URLSearchParams(location.search);
  var flash = function (key, bad) {
    var f = $('#rvFlash'); f.textContent = S(key); f.classList.toggle('bad', Boolean(bad)); f.hidden = false;
    setTimeout(function () { if (!(window.vtJump && window.vtJump('bewertungen', true))) sec.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 300);
  };
  var state = qs.get('bestaetigen');
  if (state) {
    fetch(API + '/api/reviews/confirm', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ k: state }) })
      .then(function (r) { return r.json(); })
      .then(function (d) { flash(d.state === 'bestaetigt' ? 'rv_confirmed' : d.state === 'doppelt' ? 'rv_already' : 'rv_invalid', d.state !== 'bestaetigt' && d.state !== 'doppelt'); })
      .catch(function () { flash('rv_err', true); });
  }
  var k = qs.get('bewerten');
  if (k && /^[A-F0-9]{8}\.[a-f0-9]{32}$/.test(k)) {
    fetch(API + '/api/reviews/link?k=' + encodeURIComponent(k)).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (!d) { flash('rv_invalid', true); return; }
      if (d.already) { flash('rv_already'); return; }
      linkKey = k;
      $('#rvEmailWrap').hidden = true; $('#rvEmail').required = false;
      $('#rvName').value = d.name || '';
      var info = $('#rvLinked');
      var when = d.date;
      try { when = new Date(d.date + 'T12:00:00').toLocaleDateString(loc(), { day: 'numeric', month: 'long', year: 'numeric' }); } catch (e) {}
      info.textContent = S('rv_linked').replace('{svc}', d.service || '').replace('{date}', when);
      info.hidden = false;
      setTimeout(function () { if (!(window.vtJump && window.vtJump('bewertungen', false))) sec.scrollIntoView({ block: 'start' }); openForm(); }, 400);
    }).catch(function () {});
  }
  if (state || k) { // Parameter aus der Adresszeile entfernen (kein erneutes Auslösen beim Neuladen)
    qs.delete('bestaetigen'); qs.delete('bewerten');
    try { history.replaceState(null, '', location.pathname + (qs.toString() ? '?' + qs : '') + location.hash); } catch (e) {}
  }
  load();
})();
