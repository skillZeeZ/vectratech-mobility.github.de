// Startseite: Auswahl des BMW (alt = iDrive 3 bis 6, neu = iDrive 7/8) und der Umschalter iPhone/Android.
// Die Auswahl steht als data-auto am <html>; was wann zu sehen ist, regelt data-for (siehe CSS in index.html).
// Direktlinks für Social Media: vectratech.de/?idrive=3-6 und vectratech.de/?idrive=7-8
(function () {
  var root = document.documentElement;
  var picks = Array.prototype.slice.call(document.querySelectorAll('.pick'));
  var bar = document.getElementById('autobar'), hero = document.querySelector('.hero2');
  if (!picks.length || !bar || !hero) return;
  var btns = Array.prototype.slice.call(bar.querySelectorAll('button'));

  // Buchen-Knöpfe ohne feste Leistung (Kopfzeile, Handyleiste, Bewertungen, Schluss) folgen der Auswahl
  var books = Array.prototype.slice.call(document.querySelectorAll('[data-book]'));
  function book(m) {
    var q = m === 'alt' ? 'leistung=carplay_id3_6' : m === 'neu' ? 'idrive=7-8' : '';
    books.forEach(function (a) {
      var de = 'terminbuchung/' + (q ? '?' + q : ''), en = 'terminbuchung/?lang=en' + (q ? '&' + q : ''), l = root.lang || 'de';
      a.setAttribute('data-href-de', de); a.setAttribute('data-href-en', en);
      a.setAttribute('href', l === 'de' ? (window.vtDe ? window.vtDe(de) : de) : en.replace('lang=en', 'lang=' + l));
    });
  }
  function set(m) {
    if (m) root.setAttribute('data-auto', m); else root.removeAttribute('data-auto');
    picks.forEach(function (p) { if (p.getAttribute('data-auto') === m) p.setAttribute('aria-current', 'true'); else p.removeAttribute('aria-current'); });
    btns.forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-auto') === m)); });
    book(m);
    dispatchEvent(new Event('resize')); // Stapel-Effekt neu berechnen (andere Abschnitte sichtbar)
  }
  // Karten sind Links (#carplay / #leistung): erst umschalten, dann springt home.js zum Abschnitt
  picks.forEach(function (p) { p.addEventListener('click', function () { set(p.getAttribute('data-auto')); }); });
  btns.forEach(function (b) {
    b.addEventListener('click', function () {
      var m = b.getAttribute('data-auto');
      if (root.getAttribute('data-auto') === m) return;
      set(m);
      if (window.vtJump) window.vtJump(m === 'alt' ? 'carplay' : 'leistung', false);
    });
  });
  var q = null;
  try { q = new URLSearchParams(location.search).get('idrive'); } catch (e) {}
  if (q === '3-6') set('alt'); else if (q === '7-8') set('neu');

  // Leiste zeigen, sobald die Karten weggescrollt sind (kein IntersectionObserver: am Computer bleibt der Kopf wegen des
  // Stapel-Effekts „sticky“ hinter den anderen Abschnitten und gilt dort immer als sichtbar)
  var on = false, limit = Infinity; // Höhe nur bei Größenänderung messen, nicht bei jedem Scrollen
  function check() { var v = scrollY > limit; if (v !== on) { on = v; bar.classList.toggle('show', v); } }
  function size() { limit = hero.offsetHeight - 90; check(); }
  addEventListener('scroll', check, { passive: true });
  if ('ResizeObserver' in window) new ResizeObserver(size).observe(hero); else addEventListener('resize', size);
  size();

  // iPhone / Android
  var ev = document.getElementById('evDemo');
  if (!ev) return;
  var sys = Array.prototype.slice.call(ev.querySelectorAll('[data-ev]')), imgs = Array.prototype.slice.call(ev.querySelectorAll('.cl-img'));
  function show(k) {
    sys.forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-ev') === k)); });
    imgs.forEach(function (i) { var on = i.getAttribute('data-k') === k; i.classList.toggle('on', on); if (on) i.removeAttribute('aria-hidden'); else i.setAttribute('aria-hidden', 'true'); });
  }
  sys.forEach(function (b) { b.addEventListener('click', function () { show(b.getAttribute('data-ev')); }); });
  if (/Android/i.test(navigator.userAgent)) show('aa'); // Android-Handys sehen zuerst Android Auto
})();
