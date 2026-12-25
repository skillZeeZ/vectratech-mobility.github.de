// Läuft vor dem ersten Bild: Schriftrichtung (Arabisch) und Auswahl aus dem Direktlink (?idrive=3-6 / 7-8) gleich richtig setzen,
// damit die Seite beim Laden nicht umspringt. Alles Weitere machen home.js und idrive.js.
(function () {
  try {
    var r = document.documentElement, q = new URLSearchParams(location.search), i = q.get('idrive');
    if (q.get('lang') === 'ar') { r.lang = 'ar'; r.dir = 'rtl'; }
    if (i === '3-6') r.setAttribute('data-auto', 'alt'); else if (i === '7-8') r.setAttribute('data-auto', 'neu');
  } catch (e) {}
})();
