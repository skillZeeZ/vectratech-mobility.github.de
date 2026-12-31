// Apps-Tab der Startseite: nachgestellter iDrive-Bildschirm mit den aktuellen MGU-Store-Apps.
// Daten: assets/apps/apps.json (täglich per GitHub Action aus den App-Repos erzeugt, tools/apps/build.mjs).
(function () {
  "use strict";
  var dash = document.getElementById("axDash");
  if (!dash) return;
  var screen = document.getElementById("axScreen"), grid = document.getElementById("axGrid"),
      cursor = document.getElementById("axCursor"), info = document.getElementById("axInfo"),
      dots = document.getElementById("axDots"), stand = document.getElementById("axStand"),
      list = document.getElementById("axList"), clock = document.getElementById("axClock");
  var toggles = Array.prototype.slice.call(document.querySelectorAll(".ax-toggle button[data-hmi]"));
  var reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;

  var L = {
    de: { stand: "Stand {d} · {n} Apps", src: "Quelle", pkg: "Zum Paket", by: "von", page: "Seite {p} von {t}", prev: "Vorherige Seite", next: "Nächste Seite",
          lc: "Nur iDrive 7: CarPlay/Android-Auto-Karte groß im Tacho, mit Aussparung um die Rundinstrumente und digitaler Geschwindigkeit. Wir richten sie ein und betreuen sie, im Komplettpaket enthalten.", lcTag: "im Paket", lcBy: "betreut von VectraTech" },
    en: { stand: "Updated {d} · {n} apps", src: "Source", pkg: "See package", by: "by", page: "Page {p} of {t}", prev: "Previous page", next: "Next page",
          lc: "iDrive 7 only: a large CarPlay/Android Auto map in your cluster, shaped around the dials, with digital speed. Set up and managed by us, included in the complete package.", lcTag: "in package", lcBy: "managed by VectraTech" },
    fr: { stand: "Mis à jour le {d} · {n} applications", src: "Source", pkg: "Voir le pack", by: "par", page: "Page {p} sur {t}", prev: "Page précédente", next: "Page suivante",
          lc: "iDrive 7 uniquement : une grande carte CarPlay/Android Auto dans le combiné, autour des compteurs, avec la vitesse en chiffres. Nous l'installons et nous en occupons, elle est comprise dans le pack complet.", lcTag: "dans le pack", lcBy: "géré par VectraTech" },
    pl: { stand: "Stan {d} · {n} aplikacji", src: "Źródło", pkg: "Do pakietu", by: "od", page: "Strona {p} z {t}", prev: "Poprzednia strona", next: "Następna strona",
          lc: "Tylko iDrive 7: duża mapa CarPlay/Android Auto w zegarach, wokół wskaźników, z cyfrową prędkością. Instalujemy ją i nią zarządzamy, w pakiecie kompletnym.", lcTag: "w pakiecie", lcBy: "zarządzana przez VectraTech" },
    ru: { stand: "Обновлено {d} · приложений: {n}", src: "Источник", pkg: "К пакету", by: "автор:", page: "Страница {p} из {t}", prev: "Предыдущая страница", next: "Следующая страница",
          lc: "Только iDrive 7: большая карта CarPlay/Android Auto на приборной панели — с вырезами под круглые шкалы и цифровым спидометром. Мы её устанавливаем и обслуживаем; входит в полный пакет.", lcTag: "в пакете", lcBy: "обслуживает VectraTech" },
    hr: { stand: "Stanje {d} · {n} aplikacija", src: "Izvor", pkg: "Do paketa", by: "od", page: "Stranica {p} od {t}", prev: "Prethodna stranica", next: "Sljedeća stranica",
          lc: "Samo iDrive 7: velika CarPlay/Android Auto karta u instrument ploči, oko satova, s digitalnom brzinom. Mi je postavljamo i održavamo, u kompletnom paketu.", lcTag: "u paketu", lcBy: "održava VectraTech" },
    sq: { stand: "Gjendja {d} · {n} aplikacione", src: "Burimi", pkg: "Te paketa", by: "nga", page: "Faqja {p} nga {t}", prev: "Faqja e mëparshme", next: "Faqja tjetër",
          lc: "Vetëm iDrive 7: hartë e madhe CarPlay/Android Auto në panelin e treguesve, rreth orëve, me shpejtësi digjitale. Ne e instalojmë dhe e mirëmbajmë, i përfshirë në paketën e plotë.", lcTag: "në paketë", lcBy: "mirëmbahet nga VectraTech" },
    it: { stand: "Aggiornato al {d} · {n} app", src: "Fonte", pkg: "Al pacchetto", by: "di", page: "Pagina {p} di {t}", prev: "Pagina precedente", next: "Pagina successiva",
          lc: "Solo iDrive 7: una grande mappa CarPlay/Android Auto nel quadro strumenti, attorno agli indicatori, con velocità digitale. La installiamo e la gestiamo noi, inclusa nel pacchetto completo.", lcTag: "nel pacchetto", lcBy: "gestita da VectraTech" },
    es: { stand: "Actualizado el {d} · {n} apps", src: "Fuente", pkg: "Ver paquete", by: "de", page: "Página {p} de {t}", prev: "Página anterior", next: "Página siguiente",
          lc: "Solo iDrive 7: un gran mapa de CarPlay/Android Auto en el cuadro de instrumentos, alrededor de los relojes, con velocidad digital. Lo instalamos y gestionamos nosotros, incluido en el paquete completo.", lcTag: "en el paquete", lcBy: "gestionado por VectraTech" },
    nl: {"stand":"Bijgewerkt op {d} · {n} apps","src":"Bron","pkg":"Naar het pakket","by":"door","page":"Pagina {p} van {t}","prev":"Vorige pagina","next":"Volgende pagina","lc":"Alleen iDrive 7: een grote CarPlay/Android Auto-kaart in je instrumentenpaneel, rond de klokken heen, met digitale snelheid. Wij installeren en beheren hem, inbegrepen in het complete pakket.","lcTag":"in pakket","lcBy":"beheerd door VectraTech"},
    tr: { stand: "Güncelleme: {d} · {n} uygulama", src: "Kaynak", pkg: "Pakete git", by: "geliştiren:", page: "Sayfa {p} / {t}", prev: "Önceki sayfa", next: "Sonraki sayfa",
          lc: "Yalnızca iDrive 7: gösterge panelinde, kadranların etrafını saran büyük CarPlay/Android Auto haritası ve dijital hız göstergesi. Kurulumunu ve bakımını biz yaparız, komple pakete dahildir.", lcTag: "pakette", lcBy: "bakımı VectraTech’ten" },
    ko: { stand: "{d} 업데이트 · 앱 {n}개", src: "출처", pkg: "패키지 보기", by: "제작:", page: "{t}페이지 중 {p}페이지", prev: "이전 페이지", next: "다음 페이지",
          lc: "iDrive 7 전용: 둥근 계기 주위를 채우는 큰 CarPlay/Android Auto 지도와 디지털 속도 표시. 저희가 설치하고 관리하며, 풀 패키지에 포함되어 있습니다.", lcTag: "패키지 포함", lcBy: "VectraTech 관리" },
    ar: {"stand":"آخر تحديث {d} · {n} تطبيقاً","src":"المصدر","pkg":"إلى الباقة","by":"من","page":"الصفحة {p} من {t}","prev":"الصفحة السابقة","next":"الصفحة التالية","lc":"لنظام iDrive 7 فقط: خريطة CarPlay/Android Auto كبيرة في لوحة العدادات، مع فراغ حول العدادات الدائرية وعرض رقمي للسرعة. نتولّى إعدادها ومتابعتها، وهي ضمن الباقة الكاملة.","lcTag":"ضمن الباقة","lcBy":"بإشراف VectraTech"},
  };
  // Von uns eingerichtet und betreut (nicht von uns entwickelt): nur iDrive 7 (KOMBI4), führt zu den Paketen statt zu GitHub
  var FEATURED = { id: "livecockpit", title: "LiveCockpit", author: "VectraTech", hmi: ["ID7"], feat: true, url: "#preis" };

  var data = null, hmi = "ID7", items = [], page = 0, sel = 0, perPage = 12, pages = 1;
  var timer = null, pausedUntil = 0, visible = false, started = false, hover = false;

  var lang = function () { var l = document.documentElement.lang || "de"; return L[l] ? l : "en"; };
  var T = function (k, o) { var s = L[lang()][k]; for (var x in o) s = s.replace("{" + x + "}", o[x]); return s; };
  var desc = function (a) { return a.feat ? T("lc") : (lang() === "de" && a.de) ? a.de : a.en; };

  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function icon(a, cls) {
    if (a.feat) {
      var s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      s.setAttribute("viewBox", "0 0 48 48"); s.setAttribute("aria-hidden", "true"); if (cls) s.setAttribute("class", cls);
      s.innerHTML = '<rect width="48" height="48" rx="11" fill="#0E121A"/><path d="M9 31a15 15 0 0 1 30 0" fill="none" stroke="#E9A15B" stroke-width="3" stroke-linecap="round"/><path d="M24 31l7-9" stroke="#fff" stroke-width="3" stroke-linecap="round"/><circle cx="24" cy="31" r="3" fill="#fff"/><path d="M14 38h20" stroke="#5aa9ff" stroke-width="3" stroke-linecap="round"/>';
      return s;
    }
    if (a.icon) { var i = new Image(); i.src = a.icon; i.alt = ""; i.loading = "lazy"; i.decoding = "async"; if (cls) i.className = cls; return i; }
    var x = el("span", "ax-ico" + (cls ? " " + cls : ""), a.title.charAt(0)); x.setAttribute("aria-hidden", "true"); return x;
  }
  function chips(a) {
    var c = el("span", "ax-chips");
    a.hmi.forEach(function (h) { c.appendChild(el("b", null, h.replace("ID", "iDrive "))); });
    return c;
  }

  function readLayout() {
    var cs = getComputedStyle(screen);
    perPage = (parseInt(cs.getPropertyValue("--cols"), 10) || 6) * (parseInt(cs.getPropertyValue("--rows"), 10) || 2);
  }

  function build() {
    items = data.apps.filter(function (a) { return a.hmi.indexOf(hmi) !== -1; });
    if (FEATURED.hmi.indexOf(hmi) !== -1) items = [FEATURED].concat(items);
    readLayout();
    pages = Math.max(1, Math.ceil(items.length / perPage));
    if (page >= pages) page = 0;
  }

  function renderPage(anim) {
    grid.textContent = "";
    var start = page * perPage, slice = items.slice(start, start + perPage);
    slice.forEach(function (a, k) {
      var li = el("li"), b = el("button", "ax-tile" + (a.feat ? " feat" : "") + (anim ? " ax-in" : ""));
      b.type = "button"; b.style.setProperty("--k", k);
      b.setAttribute("aria-label", (a.feat ? T("lcTag") + " " : "") + a.title + " " + (a.feat ? T("lcBy") : a.author) + " – " + desc(a)); // sichtbarer Text zuerst (WCAG 2.5.3)
      if (a.feat) { b.appendChild(el("em", null, T("lcTag"))); b.appendChild(document.createTextNode(" ")); }
      b.appendChild(icon(a));
      b.appendChild(el("span", null, a.title));
      b.appendChild(document.createTextNode(" ")); b.appendChild(el("small", null, a.feat ? T("lcBy") : a.author));
      b.addEventListener("click", function () { userAct(); select(k); });
      b.addEventListener("focus", function () { userAct(); select(k); });
      li.appendChild(b); grid.appendChild(li);
    });
    dots.textContent = "";
    for (var i = 0; i < pages; i++) { var d = el("i"); if (i === page) d.className = "on"; dots.appendChild(d); }
    document.getElementById("axPrev").setAttribute("aria-label", T("prev"));
    document.getElementById("axNext").setAttribute("aria-label", T("next"));
    dots.parentNode.setAttribute("title", T("page", { p: page + 1, t: pages }));
    sel = Math.min(sel, slice.length - 1);
    select(sel, true);
  }

  function select(k, quiet) {
    var tiles = grid.querySelectorAll(".ax-tile");
    if (!tiles.length) return;
    sel = Math.max(0, Math.min(k, tiles.length - 1));
    tiles.forEach(function (t, i) { t.classList.toggle("sel", i === sel); });
    var t = tiles[sel], li = t.parentNode;
    cursor.style.width = li.offsetWidth + "px"; cursor.style.height = li.offsetHeight + "px";
    cursor.style.transform = "translate(" + li.offsetLeft + "px," + li.offsetTop + "px) scale(1.06)";
    cursor.classList.add("on");
    showInfo(items[page * perPage + sel]);
  }

  function showInfo(a) {
    if (!a) return;
    info.textContent = "";
    info.appendChild(icon(a));
    var box = el("div", "txt"), h = el("strong", null, a.title);
    h.appendChild(chips(a)); box.appendChild(h); box.appendChild(el("p", null, desc(a)));
    info.appendChild(box);
    var link = el("a", null, a.feat ? T("pkg") : T("src") + " ↗");
    link.href = a.url;
    if (!a.feat) { link.target = "_blank"; link.rel = "noopener"; link.title = T("by") + " " + a.author; }
    info.appendChild(link);
  }

  function go(p, anim) {
    p = (p + pages) % pages;
    var change = function () { page = p; sel = 0; renderPage(anim); };
    if (anim && !reduce && grid.children.length) {
      grid.querySelectorAll(".ax-tile").forEach(function (t) { t.classList.add("ax-out"); });
      cursor.classList.remove("on");
      setTimeout(change, 260);
    } else change();
  }

  // Start-Animation je Generation (CSS .b7 / .b8): Bildschirm wird schwarz, Design wechselt verdeckt,
  // Animation läuft, dann blendet der Startbildschirm aus und die Kacheln kommen herein.
  var bootT = [];
  function boot(h, then) {
    bootT.forEach(clearTimeout); bootT = [];
    screen.classList.remove("boot", "boot-out");
    if (reduce) { dash.setAttribute("data-hmi", h); then(); return; }
    screen.setAttribute("data-boot", h);
    void screen.offsetWidth; // Animationen neu starten
    screen.classList.add("boot");
    cursor.classList.remove("on");
    var dur = h === "ID8" ? 2900 : 2500;
    bootT.push(setTimeout(function () { dash.setAttribute("data-hmi", h); }, 340));
    bootT.push(setTimeout(function () {
      then();
      screen.classList.add("boot-out");
      bootT.push(setTimeout(function () { screen.classList.remove("boot", "boot-out"); }, 650));
    }, dur));
  }

  function setHmi(h, anim) {
    hmi = h;
    toggles.forEach(function (b) { b.setAttribute("aria-pressed", b.getAttribute("data-hmi") === h ? "true" : "false"); });
    page = 0; sel = 0;
    var run = function () { build(); renderPage(true); };
    if (anim) boot(h, run); else { dash.setAttribute("data-hmi", h); run(); }
  }

  // Demo-Modus: der Controller-Cursor wandert von App zu App, dann zur nächsten Seite
  function tick() {
    if (screen.classList.contains("boot") || reduce || !visible || hover || Date.now() < pausedUntil || document.hidden) return;
    var n = grid.querySelectorAll(".ax-tile").length;
    if (sel + 1 < n) select(sel + 1); else if (pages > 1) go(page + 1, true); else select(0);
  }
  function userAct() { pausedUntil = Date.now() + 12000; }

  function renderMeta() {
    if (!data) return;
    var d = data.updated;
    try { d = new Intl.DateTimeFormat(document.documentElement.lang === "ar" ? "ar-u-nu-latn" : (document.documentElement.lang || "de"), { day: "numeric", month: "long", year: "numeric" }).format(new Date(data.updated + "T12:00:00")); } catch (e) {}
    stand.textContent = T("stand", { d: d, n: data.count });
    ["ID7", "ID8"].forEach(function (h) {
      var n = data.apps.filter(function (a) { return a.hmi.indexOf(h) !== -1; }).length + (FEATURED.hmi.indexOf(h) !== -1 ? 1 : 0);
      var s = document.querySelector('.ax-n[data-n="' + h + '"]'); if (s) s.textContent = n;
    });
    list.textContent = "";
    [FEATURED].concat(data.apps).forEach(function (a) {
      var li = el("li"); li.appendChild(icon(a));
      var b = el("b"), ln = el("a", null, a.title); ln.href = a.url;
      if (!a.feat) { ln.target = "_blank"; ln.rel = "noopener"; }
      b.appendChild(ln); b.appendChild(el("small", null, (a.feat ? T("lcBy") : T("by") + " " + a.author) + " · " + a.hmi.map(function (h) { return h.replace("ID", "iDrive "); }).join(", ")));
      li.appendChild(b); li.appendChild(el("p", null, desc(a)));
      list.appendChild(li);
    });
  }

  function updateClock() { var n = new Date(); clock.textContent = ("0" + n.getHours()).slice(-2) + ":" + ("0" + n.getMinutes()).slice(-2); }

  function start() {
    if (started || !data) return; started = true;
    dash.classList.add("on");
    // Apps sofort anzeigen (kein blockierender Boot-Screen beim ersten Sichtbarwerden);
    // die Boot-Animation spielt nur noch beim manuellen Umschalten ID7 <-> ID8.
    setHmi(hmi, false);
    if (!reduce) timer = setInterval(tick, 2600);
  }

  toggles.forEach(function (b) {
    b.addEventListener("click", function () { var h = b.getAttribute("data-hmi"); if (h !== hmi && data) { userAct(); setHmi(h, true); } });
  });
  document.getElementById("axPrev").addEventListener("click", function () { userAct(); go(page - 1, true); });
  document.getElementById("axNext").addEventListener("click", function () { userAct(); go(page + 1, true); });
  grid.addEventListener("keydown", function (e) {
    var cols = parseInt(getComputedStyle(screen).getPropertyValue("--cols"), 10) || 6, n = grid.querySelectorAll(".ax-tile").length, k = sel;
    if (e.key === "ArrowRight") k++; else if (e.key === "ArrowLeft") k--; else if (e.key === "ArrowDown") k += cols; else if (e.key === "ArrowUp") k -= cols; else return;
    e.preventDefault();
    if (k >= n) { go(page + 1, true); return; } if (k < 0) { go(page - 1, true); return; }
    grid.querySelectorAll(".ax-tile")[k].focus();
  });
  screen.addEventListener("mouseenter", function () { hover = true; });
  screen.addEventListener("mouseleave", function () { hover = false; });
  // Wischen auf dem Handy
  var sx = null;
  screen.addEventListener("touchstart", function (e) { sx = e.touches[0].clientX; }, { passive: true });
  screen.addEventListener("touchend", function (e) {
    if (sx == null) return; var dx = e.changedTouches[0].clientX - sx; sx = null;
    if (Math.abs(dx) > 50) { userAct(); go(page + (dx < 0 ? 1 : -1), true); }
  }, { passive: true });

  var rt = null;
  addEventListener("resize", function () {
    clearTimeout(rt);
    rt = setTimeout(function () { if (!data || !started) return; var old = perPage; readLayout(); if (old !== perPage) { build(); renderPage(false); } else select(sel, true); }, 150);
  });
  // Sprache gewechselt (setLang setzt <html lang>): Texte neu
  new MutationObserver(function () { if (!data) return; renderMeta(); if (started) { renderPage(false); } })
    .observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
  // Liste auf-/zuklappen ändert die Höhe: Stapel-Layout der Startseite neu berechnen
  var lw = document.getElementById("axListWrap");
  if (lw) lw.addEventListener("toggle", function () { dispatchEvent(new Event("resize")); });

  updateClock(); setInterval(updateClock, 20000);

  fetch("assets/apps/apps.json", { cache: "no-cache" }).then(function (r) { return r.json(); }).then(function (j) {
    data = j; renderMeta();
    if (!("IntersectionObserver" in window)) { visible = true; start(); return; }
    new IntersectionObserver(function (e) {
      visible = e[0].isIntersecting;
      dash.classList.toggle("vis", visible); // Glanz-Animation nur, solange sichtbar
      if (visible) start();
    }, { threshold: 0.2 }).observe(dash);
    // Kacheln schon kurz nach dem Laden im Leerlauf aufbauen, nicht erst mitten im Scrollen (gab dort einen Ruckler)
    var early = function () { setTimeout(function () { (window.requestIdleCallback || setTimeout)(start); }, 1400); };
    if (document.readyState === "complete") early(); else addEventListener("load", early);
  }).catch(function () { stand.textContent = ""; dash.classList.add("on"); });
})();
