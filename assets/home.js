(function(){
  // Weitere Sprachen kommen aus lang/<code>.js (window.LANDING_I18N[code] = { dict, meta, wa }) und werden erst geladen,
  // wenn sie gebraucht werden (vorher lud jeder Besucher alle neun Dateien)
  var EXTRA = window.LANDING_I18N = window.LANDING_I18N || {};
  var FILES = ["fr", "pl", "ru", "hr", "sq", "it", "es", "nl", "tr", "ko", "ar"];
  var VER = (document.currentScript && document.currentScript.src.split("?")[1]) || "";
  var wanted = "";
  function loadLang(lang) {
    var el = document.createElement("script");
    el.src = "lang/" + lang + ".js" + (VER ? "?" + VER : "");
    el.onload = function(){ if (wanted === lang) setLang(EXTRA[lang] ? lang : "en"); };
    el.onerror = function(){ if (wanted === lang) setLang("en"); };
    document.head.appendChild(el);
  }
  var LANG_NAMES = { de: "Sprache: Deutsch", en: "Language: English", fr: "Langue : français", pl: "Język: polski", ru: "Язык: русский", hr: "Jezik: BKS", sq: "Gjuha: shqip", it: "Lingua: italiano", es: "Idioma: español", nl: "Taal: Nederlands", tr: "Dil: Türkçe", ko: "언어: 한국어", ar: "اللغة: العربية" };
  var WA = "4962197506705";
  var WA_TEXT = {
    de: "Hallo, ich möchte prüfen lassen, ob es bei meinem BMW geht.",
    en: "Hi, I'd like to check if it works on my BMW."
  };
  var META = {
    de: { title: "CarPlay nachrüsten & Google Maps im BMW-Tacho (iDrive 3 bis 8) | VectraTech",
          desc: "CarPlay & Android Auto für BMW mit iDrive 3 bis 6 (79 €), Google Maps im Tacho und App-Store für iDrive 7 und 8 (ab 89 €). Reine Software, remote weltweit oder vor Ort in Mannheim." },
    en: { title: "Add CarPlay & Google Maps in your BMW cluster (iDrive 3 to 8) | VectraTech",
          desc: "CarPlay & Android Auto for BMWs with iDrive 3 to 6 (€79), Google Maps in the gauge cluster and an app store for iDrive 7 and 8 (from €89). Software only, remote worldwide." }
  };
  var EN = {
    revoke: "Withdraw from contract",
    cp_best: "Most popular",
    cp_fit: "Then you pay nothing. If you have already paid, you get your money back. If you want to be sure first, send us a photo on WhatsApp.",
    cp_finp: "Pick a time and we do the rest.",
    cp_fin_neu: "Ready for Google Maps in your cluster?",
    cp_fin_alt: "Ready for CarPlay in your BMW?",
    cp_nolap: "<b>No laptop or cable?</b> Book an on-site appointment in Ludwigshafen near Mannheim. You won't need any of this there.",
    cp_need1h: "About one hour of time",
    cp_st4: "Drive off",
    cp_st3d: "You see every step live and can ask questions at any time.",
    cp_st1d: "Pick a day and time and pay online. Not sure your BMW fits? Send us a photo on WhatsApp first.",
    cp_guar: "<b>Money back:</b> If the installation is technically not possible on your BMW, we refund the full price.",
    // CarPlay/Android Auto für iDrive 3 bis 6 + Auswahl des BMW
    cp_eyebrow: "BMW coding · remote worldwide or on-site in Mannheim",
    cp_h1a: "CarPlay for older BMWs.",
    cp_h1b: "Google Maps in the cluster for newer ones.",
    cp_h1alt: "Add CarPlay and Android Auto to your BMW.",
    cp_lead: "Tap your BMW and you only see what applies to it.",
    cp_leadalt: "On the original screen, software only. One-time €79, no subscription.",
    cp_new: "New",
    cp_36: "iDrive 3 to 6",
    cp_78: "iDrive 7 and 8",
    cp_y36: "approx. 2009 to 2019",
    cp_y78: "mostly 2019 and newer",
    cp_from: "from",
    cp_t_alt: "Add CarPlay &amp; Android Auto",
    cp_t_neu: "Google Maps in the cluster + app store",
    cp_go: "This is my BMW",
    cp_know: "Which iDrive do I have?",
    cp_round: "<b>Round gauges</b>iDrive 3 to 6",
    cp_edgy: "<b>Angular digital gauges</b>iDrive 7, or iDrive 8 with the Curved Display",
    cp_unsure: "Not sure? <a data-wa href=\"https://wa.me/4962197506705\" target=\"_blank\" rel=\"noopener\">Send us a photo on WhatsApp</a> and we'll tell you for free.",
    cp_bar: "Your BMW:",
    cp_sec_eb: "New · iDrive 3 to 6",
    cp_sec_h2: "CarPlay and Android Auto on your original screen",
    cp_sec_p: "No new radio and no different screen. We install it as software on your existing iDrive.",
    cp_phone: "Your phone",
    cp_plug: "Plug in your phone and drive",
    cp_l1: "Google Maps, Waze, Spotify, calls and messages on the BMW screen",
    cp_l2: "Controlled with the iDrive knob, sound through your speakers",
    cp_l3: "Connected by USB cable",
    cp_l4: "Your normal iDrive stays available",
    cp_photo: "Photos from a BMW with iDrive 4. In the Android Auto picture the map has been redrawn for privacy.",
    cp_menu: "<b>Where to find it in the car afterwards:</b> CarPlay is in the iDrive menu under Multimedia, next to CD and music collection.",
    cp_sys_h: "What works with which iDrive?",
    cp_sys_p: "The price is the same for all of them. If your BMW isn't compatible, you get your money back.",
    cp_y3: "CIC · approx. 2009 to 2013",
    cp_g3: "CarPlay or Android Auto",
    cp_i3: "Only with the wide 8.8-inch screen. The small 6.5-inch screen does not work.",
    cp_y4: "NBT · approx. 2012 to 2016",
    cp_g4: "CarPlay and Android Auto",
    cp_i4: "Does your BMW have side cameras? Message us first: the camera button currently restarts iDrive.",
    cp_56: "iDrive 5 and 6",
    cp_y56: "NBT EVO · approx. 2016 to 2019",
    cp_g56: "Android Auto or fullscreen CarPlay",
    cp_i56: "Requirement: CarPlay is already activated in your BMW. Fullscreen is only available for iDrive 5.",
    cp_once: "one-time,<br>no subscription",
    cp_plan_d: "Installed on your original iDrive, remotely or on-site. Pick a time, pay online, done.",
    cp_s4any: "Then you start everything right in iDrive.",
    cp_s4alt: "Then you start CarPlay or Android Auto right from the iDrive menu.",
    cp_usb: "An empty USB stick up to 32 GB (iDrive 3 and 4 only)",
    cp_feat_h2: "Google Maps in the cluster and an app store",
    cp_vs2: "Cluster &amp; app store",
    cp_vs_cap: "From iDrive 3 to iDrive 8, we have something for you. From iDrive 8.5 on it unfortunately no longer works.",
    cp_yes1: "iDrive 3 to 6, e.g. F10 or F30: CarPlay &amp; Android Auto",
    cp_yes2: "iDrive 7 and 8: Google Maps in the cluster and app store",
    cp_no1: "iDrive 3 with the small 6.5-inch screen",
    cp_no3: "Map in the cluster with iDrive 3 to 6",
    cp_safe3: "Everything we install can be removed again. BMW's original files stay backed up.",
    cp_a1: "Look at your gauge cluster. Round gauges usually mean iDrive 3 to 6, angular digital gauges mean iDrive 7. If your BMW has the Curved Display, it is iDrive 8 or newer. To be sure, send us a photo on WhatsApp.",
    cp_q2: "Does the map also show up in the cluster with iDrive 3 to 6?",
    cp_a2: "No, the map in the cluster is only available with iDrive 7 and 8. With iDrive 3 to 6 you see CarPlay or Android Auto on the centre screen.",
    cp_a5: "CarPlay &amp; Android Auto for iDrive 3 to 6 costs €79 once. You pay when you book; for an on-site appointment a €30 deposit is enough.",
    cp_alt1: "Apple CarPlay on the original screen of a BMW with iDrive 4",
    cp_alt2: "Android Auto on the original screen of a BMW with iDrive 4",
    cp_alt3: "iDrive Multimedia menu with the Apple CarPlay entry",
    logo_sub: "BMW Coding",
    nav_service: "Service", nav_how: "How it works", nav_price: "Price", nav_faq: "FAQ", nav_book: "Book online",
    nav_apps: "Apps",
    apps_all: "See all current apps →",
    ax_eyebrow: "MGU Store · updated daily",
    ax_h2: "All apps at a glance",
    ax_intro: "This is what the app store looks like on your iDrive. Pick your iDrive version to see which apps are available for it right now.",
    ax_store: "Apps",
    ax_cap: "Recreated view, not an original screen. The apps come from independent open-source developers. We tell you beforehand what runs on your BMW.",
    ax_list: "All apps as a list",
    hero_eyebrow: "BMW with iDrive 7 and 8",
    hero_h1: "Google Maps in your gauge cluster and <span class=\"nw\">head-up display.</span>",
    hero_lead: "We install an app store on your iDrive. It puts the map from Google Maps, Apple Maps or Waze right behind your steering wheel. Software only, no retrofit.",
    cta_check: "Check my BMW on WhatsApp",
    cta_how: "How it works",
    fact1a: "from €45", fact1: "one-time, no subscription",
    fact2a: "30 to 40 min", fact2: "per installation",
    fact3a: "Worldwide", fact3: "remote, or on-site in Mannheim",
    hero_alt: "BMW 5 Series Touring at sunset",
    hero_caption: "Our own 5 Series Touring (G31) with iDrive 7",
    feat_h2: "What you get",
    feat_intro: "One installation, and your iDrive has its own app store with apps BMW never offered from the factory.",
    feat_main_h3: "Navigation in your cluster and head-up display",
    feat_main_p: "The map from Google Maps, Apple Maps or Waze (via CarPlay or Android Auto) shows up right in your instrument cluster and head-up display. Your eyes stay on the road.",
    cluster_alt: "BMW gauge cluster showing the navigation map from CarPlay or Android Auto",
    cluster_caption: "Real photos from a BMW with iDrive 7, not an animation.",
    cl_sys: "Phone system", cl_map: "Maps app", cl_only_cp: "Apple Maps is only available with CarPlay.",
    apps_h3: "Plus more apps",
    app1: "Fault scanner", app1d: "Read fault codes, no OBD dongle needed.",
    app2: "Virtual dyno", app2d: "A power curve like on a real dyno.",
    app3: "Drag and brake timers", app3d: "Measure acceleration and braking distance.",
    app4: "Live data", app4d: "Your car's data in real time.",
    app5: "Warm-up guide", app5d: "Shows you when your engine is warm enough.",
    feat_note: "Which apps run depends on your car and its software. We tell you beforehand what works on your BMW. New apps are added all the time.",
    how_h2: "How it works",
    how_intro: "No technical skills needed. You just connect the laptop, we do the rest.",
    s1: "Send a photo", s1d: "Send us a photo of your gauge cluster on WhatsApp. We check if your BMW is compatible.",
    s2: "Book a time", s2d: "We find a time that suits you, in your time zone, or you book it directly online.",
    s3: "Connect your laptop", s3d: "You connect your laptop to the car with an ENET cable. We connect to it remotely.",
    s4: "We install, you watch", s4d: "After 30 to 40 minutes the map is in your cluster.",
    onsite: "<strong>Live near Mannheim, Germany?</strong> You can also have it done on-site.",
    cta_appt: "Request a time",
    cta_book: "Book online",
    price_h2: "Clear prices. No subscription.",
    price_label: "Installation and setup",
    price_from: "from", price_once: "one-time", plan_book: "Book appointment",
    plan1_tag: "Installation", plan2_tag: "Complete package", plan3_tag: "Unlock",
    plan1_desc: "MGU-Store setup, navigation in the gauge cluster and head-up display, CarPlay and Android Auto in the standard view.",
    plan2_desc: "Everything from the standard installation, plus CarPlay and Android Auto across the full screen. You enter your vehicle identification number (VIN) when booking.",
    plan3_desc: "Full-screen CarPlay and Android Auto for your car. Requires MGU-Store to be installed already. You enter your vehicle identification number (VIN) when booking.",
    plan4_tag: "New", only_g: "G series · petrol only", svc4: "Remote Start", plan4_desc: "Start your BMW's engine remotely. Only available for BMW G series models with a petrol engine – and not for all of them, so we check in advance using your vehicle identification number (VIN) whether your car is compatible. You only pay after we confirm. Remote or on site.", price_alone: "on its own", plan4_combo: "Together with the MGU-Store installation, the total is <span class=\"nw\"><strong>€329</strong> (Standard View)</span> or <span class=\"nw\"><strong>€350</strong> (Fullscreen View)</span>.", plan4_book: "Send request",
    check_h3: "Not sure your BMW is compatible?", check_p: "Send us your model and year. We check for free whether everything works.",
    svc1: "MGU-Store incl. CarPlay & Android Auto Standard View", svc2: "MGU-Store incl. CarPlay & Android Auto Fullscreen View", svc3: "CarPlay & Android Auto Fullscreen View unlock",
    refund: "Money back if the installation does not work on your car. <br>No refund for compatibility issues of individual third-party apps.",
    row2: "Payment in advance when booking", row2v: "Online by card, Apple Pay or Google Pay; on site a 30 € deposit, the rest by card", row3: "Free compatibility check upfront", row3v: "free",
    vat: "No VAT is charged under § 19 of the German VAT Act (small business).",
    needs_h3: "What you need for remote",
    need1: "A laptop with Windows 10 or 11",
    need2: "An ENET cable (about €10 to 15 on Amazon)",
    need3: "Stable internet at the car, e.g. a phone hotspot",
    need4: "30 to 40 minutes of time",
    needs_note: "Not sure which cable to get? Just ask us on WhatsApp.",
    compat_h2: "Will it work on my BMW?",
    yes_h: "Works", yes1: "BMWs with iDrive 7 or iDrive 8", yes2: "iDrive 7 usually built 2019 to 2022, iDrive 8 e.g. in the i4 and iX", yes3: "CarPlay & Android Auto Fullscreen View (LiveCockpit) is available for iDrive 7 only", only_id7: "iDrive 7 only",
    vs_yes: "works", vs_no: "doesn't work", vs_cap: "Works with iDrive 7 and iDrive 8. From iDrive 8.5 onwards it unfortunately no longer works.",
    no_h: "Doesn't work", no1: "iDrive 6 and older, e.g. F10 or F30", no2: "iDrive 8.5, iDrive 9 and newer",
    unsure: "Not sure? Send us a photo of your gauge cluster and we'll tell you if it works.",
    cta_photo: "Send a photo",
    faq_more_h: "Your question isn't here?", faq_more_btn: "Ask us on WhatsApp",
    faq_h2: "Frequently asked questions",
    rv_eyebrow: "Reviews",
    rv_h2: "What our customers say",
    rv_write: "Write a review",
    rv_more: "Show all reviews",
    rv_translate: "Show translation",
    rv_original: "Show original",
    rv_tr_err: "Translation not available right now",
    rv_note: "We publish every review after a short check, no matter how many stars. “Verified booking” means the review came through the personal link in the completion email, or was confirmed through a link we sent to the email address used for the booking. In some cases we set the label ourselves when we can clearly match the order.",
    rv_verified: "Verified booking",
    rv_count: "{n} reviews",
    rv_count1: "1 review",
    rv_count_ver: "{n} verified",
    rv_empty: "No reviews yet. Be the first to tell us how it went!",
    rv_readmore: "Read more",
    rv_photo_alt: "Photo from a customer review",
    rv_remove: "Remove photo",
    rv_pick: "Please choose 1 to 5 stars.",
    rv_err: "Sending failed. Please try again.",
    rv_img_err: "A photo could not be processed. Please use JPEG, PNG or WebP.",
    rv_linked: "You are reviewing your order “{svc}” from {date}. The review is automatically marked as verified.",
    rv_confirmed: "Thank you, your review is confirmed ✓ It will appear once we have approved it.",
    rv_already: "There is already a review for this order. Thank you!",
    rv_invalid: "This link is invalid. You can still write a review.",
    rv_form_h: "Your review",
    rv_stars: "How happy were you?",
    rv_name: "Your name",
    rv_name_hint: "Only your first name and the first letter of your last name are shown publicly.",
    rv_email: "Email address of your booking",
    rv_email_hint: "Not published. If it matches a booking with us, we send you a confirmation link. After the click, your review counts as verified.",
    rv_text: "How was it?",
    rv_photos: "Photos (optional, up to 3)",
    rv_consent: "I agree that my review is published on vectratech.de with my first name, last-name initial, stars, text and photos. I can have it deleted at any time by emailing management@vectratech.de. More in the <a href=\"privacy.html#reviews\">privacy policy</a>.",
    rv_send: "Send review",
    rv_thanks_h: "Thank you!",
    rv_thanks: "Your review will appear once we have briefly checked it.",
    rv_thanks_mail: "If your email matches a booking, you will get a confirmation link shortly. One click and your review counts as verified.",
    q1: "Can anything break on my car?", a1: "The risk is very low. We don't modify anything or run any cables. We only install software on the head unit, the control unit for the screen and infotainment. We don't touch the engine, brakes, airbags, driver assistance or any other control unit. The MGU Store and the apps are added on top, BMW's original files are kept as a backup, and everything can be removed again. After a BMW software update, apps may need to be set up again. You watch the whole installation. More on this, including the manufacturer warranty, in our terms.",
    safe_eyebrow: "Safe for your car", safe_h2: "Your BMW stays as it is.", safe_intro: "We only install apps on the infotainment system.", safe1: "No modifications", safe1d: "No parts, no new wiring in the car. It's software only.", safe2: "Infotainment only", safe2d: "Engine, brakes, airbags and driver assistance stay untouched. We only work on the head unit that runs the screen.", safe3: "Fully reversible", safe3d: "The MGU Store and every app can be removed again. BMW's original files are kept as a backup.", safe4: "You watch along", safe4d: "You see every step live on your laptop. If your BMW isn't compatible, we tell you beforehand and you pay nothing.",
    q2: "What if my BMW isn't compatible?", a2: "Then we tell you beforehand, and you don't pay anything.",
    q3: "Do all apps work on every BMW?", a3: "Not always. It depends on your car and its software. We tell you beforehand what works on yours.",
    q4: "Do I need technical skills?", a4: "No. You plug in the cable and start a remote access program. We do the rest, and you can watch the whole time.",
    q5: "Is there a subscription?", a5: "No. You pay once: €89 (Standard View), €119 (Fullscreen View, iDrive 7 only) or €45 (Fullscreen unlock, iDrive 7 only, requires MGU-Store to be installed). You pay when you book; for an on-site appointment a €30 deposit is enough. Remote Start (G series, petrol only) costs a one-time €299, or a total of €329 (Standard View) or €350 (Fullscreen View) together with the MGU-Store installation – you only pay once we have confirmed compatibility using your VIN.",
    q6: "Did you develop the MGU Store?", a6: "No. The MGU Store is a free open-source project. We take care of the installation and setup, so you don't have to.",
    q7: "Does it void my BMW warranty?", a7: "Good question <span aria-hidden=\"true\">👍🏻</span> The warranty doesn't simply disappear completely. At most, BMW can refuse to cover damage that is related to the change <span aria-hidden=\"true\">🙌🏻</span>",
    final_h2: "Check if it works on your BMW.",
    final_p: "A photo of your gauge cluster is all we need. The check is free and with no obligation.",
    cta_write: "Message us on WhatsApp",
    imprint: "Legal notice (Impressum)", privacy: "Privacy policy", a11y: "Accessibility", withdrawal: "Right of withdrawal", terms_link: "Terms",
    skip: "Skip to content",
    newtab: " (opens WhatsApp in a new tab)",
    disclaimer: "Independent service, not affiliated with BMW AG. BMW and iDrive are trademarks of BMW AG."
  };

  var DE = {}, DE_ALT = {};
  var nodes = document.querySelectorAll("[data-i18n]");
  nodes.forEach(function(el){ DE[el.getAttribute("data-i18n")] = el.innerHTML; });
  var altNodes = document.querySelectorAll("[data-i18n-alt]");
  altNodes.forEach(function(el){ DE_ALT[el.getAttribute("data-i18n-alt")] = el.getAttribute("alt"); });

  var announce = false;
  var supported = function(l){ return l === "de" || l === "en" || FILES.indexOf(l) !== -1; };
  // Deutsch gewählt, obwohl das Gerät von selbst eine andere Sprache bekäme: Sprache an die Buchungsseite mitgeben
  var autoLang = "de";
  function vtDe(h){ return autoLang !== "de" && /^terminbuchung\//.test(h) ? h + (h.indexOf("?") < 0 ? "?" : "&") + "lang=de" : h; }
  window.vtDe = vtDe;
  function setLang(lang){
    if (!supported(lang)) lang = "de";
    wanted = lang;
    if (FILES.indexOf(lang) !== -1 && !EXTRA[lang]) { loadLang(lang); return; }
    var x = EXTRA[lang];
    var dict = lang === "de" ? DE : lang === "en" ? EN : x.dict;
    nodes.forEach(function(el){
      var k = el.getAttribute("data-i18n");
      var v = dict[k] != null ? dict[k] : (lang === "de" ? null : EN[k]);
      if (v != null) el.innerHTML = v;
    });
    altNodes.forEach(function(el){
      var k = el.getAttribute("data-i18n-alt");
      var v = lang === "de" ? DE_ALT[k] : (dict[k] != null ? dict[k] : EN[k]);
      if (v != null) el.setAttribute("alt", v);
    });
    document.querySelectorAll("[data-href-en]").forEach(function(a){
      if (!a.hasAttribute("data-href-de")) a.setAttribute("data-href-de", a.getAttribute("href"));
      a.setAttribute("href", lang === "de" ? vtDe(a.getAttribute("data-href-de")) : /^widerruf\.html/.test(a.getAttribute("data-href-en")) ? a.getAttribute("data-href-en") : a.getAttribute("data-href-en").replace("lang=en", "lang=" + lang));
    });
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    var meta = x ? x.meta : META[lang];
    document.title = meta.title;
    var md = document.querySelector('meta[name="description"]');
    if (md) md.setAttribute("content", meta.desc);
    // Canonical/og:url zeigen auf die Sprachversion (passend zu den hreflang-Verweisen)
    var canon = "https://vectratech.de/" + (lang === "de" ? "" : "?lang=" + lang);
    var cl = document.querySelector('link[rel="canonical"]'); if (cl) cl.setAttribute("href", canon);
    var ou = document.querySelector('meta[property="og:url"]'); if (ou) ou.setAttribute("content", canon);
    var href = "https://wa.me/" + WA + "?text=" + encodeURIComponent(x ? x.wa : WA_TEXT[lang]);
    document.querySelectorAll("[data-wa]").forEach(function(a){ a.href = href; });
    var sel = document.getElementById("langSelect");
    if (sel) sel.value = lang;
    if (sel) {
      var opt = sel.options[sel.selectedIndex];
      var parts = opt ? opt.textContent.split(" · ") : [lang.toUpperCase(), ""];
      var face = document.querySelector(".lang-face");
      if (face) {
        face.querySelector(".lang-code").textContent = parts[0];
        var nm = face.querySelector(".lang-name");
        nm.textContent = parts[1] || "";
        nm.setAttribute("lang", lang);
        if (lang === "ar") nm.setAttribute("dir", "rtl"); else nm.removeAttribute("dir");
      }
    }
    if (announce) {
      var st = document.getElementById("lang-status");
      if (st) st.textContent = LANG_NAMES[lang] || lang;
    }
    try {
      var u = new URL(window.location.href);
      if (lang !== "de" || autoLang !== "de") u.searchParams.set("lang", lang); else u.searchParams.delete("lang");
      history.replaceState(null, "", u.toString());
    } catch (e) {}
    // Bewertungen neu beschriften, Stapel-Effekt neu vermessen (andere Textlängen)
    document.dispatchEvent(new Event("vt:lang"));
    dispatchEvent(new Event("resize"));
  }

  var langSel = document.getElementById("langSelect");
  if (langSel) langSel.addEventListener("change", function(){ setLang(langSel.value); });

  var start = "de";
  try {
    {
      // German if the phone/browser language is German OR the device is set to a German-speaking time zone
      // (works without sending any data to third parties, unlike an IP lookup)
      var langs = (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || ""]);
      var isDe = langs.some(function(l){ return String(l).toLowerCase().indexOf("de") === 0; });
      var tz = "";
      try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) {}
      if (["Europe/Berlin", "Europe/Busingen", "Europe/Vienna"].indexOf(tz) !== -1) isDe = true;
      // sonst die erste Browsersprache, die wir anbieten (bs/sr/sh/cnr → BKS), sonst Englisch
      var map = { bs: "hr", sr: "hr", sh: "hr", cnr: "hr" };
      var first = langs.map(function(l){ l = String(l).toLowerCase().split("-")[0]; return map[l] || l; }).filter(supported)[0];
      start = autoLang = isDe ? "de" : (first || "en");
    }
    var p = new URLSearchParams(window.location.search).get("lang");
    if (p && supported(p)) start = p;
  } catch (e) {}
  setLang(start);
  announce = true;

  // ── Animationen: Elemente beim Scrollen einblenden, Ablauf-Linie zeichnen, Kopfzeile + Lesefortschritt ──
  var reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  var hdr = document.querySelector(".hdr"), prog = document.getElementById("progress");
  var docH = 0, scrolledOn = null, sTick = false;
  var measure = function(){ docH = document.documentElement.scrollHeight - innerHeight; };
  var onScroll = function(){
    sTick = false;
    var y = window.scrollY || 0, on = y > 10;
    if (hdr && on !== scrolledOn) { scrolledOn = on; hdr.classList.toggle("scrolled", on); }
    if (prog) prog.style.transform = "scaleX(" + (docH > 0 ? Math.min(1, y / docH) : 0) + ")";
  };
  measure();
  addEventListener("scroll", function(){ if (!sTick) { sTick = true; requestAnimationFrame(onScroll); } }, { passive: true });
  addEventListener("resize", measure);
  if ("ResizeObserver" in window) new ResizeObserver(measure).observe(document.body);
  onScroll();
  if (!reduce && "IntersectionObserver" in window) {
    document.documentElement.classList.add("anim");
    var groups = [
      [".sec-head", ""], [".feat-main", "rv-scale"], [".apps li, .apps > *", ""], [".steps li", ""],
      [".plans .plan", ""], [".plan-wide", ""], [".plan-facts li, .plan-facts > *", ""], [".refund", ""], [".needs", ""],
      [".compat > div", ""], [".unsure", ""], [".faq details", "rv-left"], [".cta .wrap > *", ""]
    ];
    var rio = new IntersectionObserver(function(entries){
      entries.forEach(function(e){ if (e.isIntersecting) { e.target.classList.add("in"); rio.unobserve(e.target); } });
    }, { threshold: 0.05, rootMargin: "0px 0px 60px 0px" });
    groups.forEach(function(g){
      document.querySelectorAll(g[0]).forEach(function(el){
        if (el.classList.contains("rv")) return;
        var sib = Array.prototype.indexOf.call(el.parentNode.children, el);
        el.classList.add("rv"); if (g[1]) el.classList.add(g[1]);
        el.style.setProperty("--i", Math.min(sib, 6));
        // Ablauf-Schritte und Pakete in der Reihenfolge der Anzeige einblenden
        if (el.matches(".plans .plan")) el.style.setProperty("--i", parseInt(getComputedStyle(el).order, 10) || sib);
        rio.observe(el);
      });
    });
  }

  // ── Laptop/Desktop: "Seite nach Seite" – jede Sektion schiebt sich über die vorige, die vorige sinkt zurück ──
  var desk = window.matchMedia && matchMedia("(min-width: 1024px) and (hover: hover)").matches;
  if (desk && !reduce) {
    document.documentElement.classList.add("stack");
    var secs = Array.prototype.slice.call(document.querySelectorAll("main > section"));
    var hdrH = function(){ return hdr ? hdr.offsetHeight : 0; };
    secs.forEach(function(sec, i){ sec.style.zIndex = 1 + i; });
    var layout = function(){
      secs.forEach(function(sec){ sec.style.top = Math.min(hdrH(), innerHeight - sec.offsetHeight) + "px"; });
    };
    var ticking = false;
    var lastP = [], lastN = 0;
    var stackFrame = function(){
      ticking = false;
      var ps = [], i;
      var vis = secs.filter(function(x){ return x.offsetHeight > 0; }); // ausgeblendete Abschnitte (Auswahl des BMW) zählen nicht
      if (vis.length !== lastN) { lastN = vis.length; lastP = []; }
      for (i = 0; i < vis.length - 1; i++) {
        var nt = vis[i + 1].getBoundingClientRect().top;
        ps.push(Math.round(Math.max(0, Math.min(1, (innerHeight - nt) / innerHeight)) * 1000) / 1000);
      }
      for (i = 0; i < ps.length; i++) {
        var p = ps[i]; if (lastP[i] === p) continue; lastP[i] = p;
        vis[i].style.setProperty("--p", p);
        vis[i].style.transform = p > 0 ? "scale(" + (1 - p * 0.07).toFixed(4) + ") translateY(" + (p * -18).toFixed(1) + "px)" : "";
      }
    };
    addEventListener("scroll", function(){ if (!ticking) { ticking = true; requestAnimationFrame(stackFrame); } }, { passive: true });
    addEventListener("resize", function(){ layout(); stackFrame(); });
    layout(); stackFrame();
    // Sprungmarken: wegen position:sticky selbst zur natürlichen Position der Sektion scrollen
    var mainEl = document.querySelector('main');
    var naturalTop = function(sec){ var y = mainEl.offsetTop; for (var i = 0; i < secs.length && secs[i] !== sec; i++) y += secs[i].offsetHeight; return y; };
    var jump = function(id, smooth){
      var el = id && document.getElementById(id); if (!el) return false;
      var sec = el.closest('main > section'); if (!sec) return false;
      var y = naturalTop(sec) + (el === sec ? 0 : el.getBoundingClientRect().top - sec.getBoundingClientRect().top) - hdrH();
      window.scrollTo({ top: Math.max(0, y), behavior: smooth ? 'smooth' : 'auto' });
      return true;
    };
    window.vtJump = jump;
    document.addEventListener('click', function(ev){
      var a = ev.target.closest && ev.target.closest('a[href^="#"]'); if (!a) return;
      var id = a.getAttribute('href').slice(1);
      if (jump(id, true)) { ev.preventDefault(); try { history.replaceState(null, '', '#' + id); } catch (e) {} }
    });
    if (location.hash) { if ('scrollRestoration' in history) history.scrollRestoration = 'manual'; var hj = function(){ jump(location.hash.slice(1), false); }; setTimeout(hj, 60); addEventListener('load', function(){ setTimeout(hj, 30); }); }

    // Pakete: austeilen, sobald sichtbar; Preise zählen hoch; 3D-Neigung mit der Maus
    var plans = document.querySelector(".plans");
    if (plans) {
      var cards = Array.prototype.slice.call(plans.querySelectorAll(".plan"));
      cards.forEach(function(c){
        c.classList.remove("rv", "in");
        var o = parseInt(getComputedStyle(c).order, 10) || 0;
        c.setAttribute("data-pos", o === 2 ? "m" : o === 3 ? "r" : "l");
        c.style.setProperty("--d", o === 2 ? 0 : o === 3 ? 2 : 1);
      });
      var countUp = function(el){
        var t = el.firstChild; if (!t || t.nodeType !== 3) return;
        var m = t.nodeValue.match(/\d+/); if (!m) return;
        var to = parseInt(m[0], 10), pre = t.nodeValue.slice(0, m.index), post = t.nodeValue.slice(m.index + m[0].length), t0 = null;
        var step = function(ts){ if (t0 === null) t0 = ts; var k = Math.min(1, (ts - t0) / 1200); var e = 1 - Math.pow(1 - k, 3);
          t.nodeValue = pre + Math.round(to * e) + post; if (k < 1) requestAnimationFrame(step); };
        requestAnimationFrame(step);
      };
      var pio = new IntersectionObserver(function(e){
        if (!e[0].isIntersecting) return;
        plans.classList.add("dealt"); pio.disconnect();
        cards.forEach(function(c){ setTimeout(function(){ countUp(c.querySelector(".plan-price")); }, 250 + (parseFloat(c.style.getPropertyValue("--d")) || 0) * 170); });
      }, { threshold: 0.3 });
      pio.observe(plans);
      cards.forEach(function(c){
        var base = c.classList.contains("plan-top") ? -8 : 0;
        c.addEventListener("mousemove", function(ev){
          var r = c.getBoundingClientRect(), x = (ev.clientX - r.left) / r.width, y = (ev.clientY - r.top) / r.height;
          c.style.setProperty("--mx", (x * 100).toFixed(1) + "%"); c.style.setProperty("--my", (y * 100).toFixed(1) + "%");
          c.style.transform = "translateY(" + (base - 10) + "px) rotateX(" + ((0.5 - y) * 14).toFixed(2) + "deg) rotateY(" + ((x - 0.5) * 16).toFixed(2) + "deg)";
          c.style.transition = "transform .08s linear, filter .35s ease, opacity .35s ease";
        });
        c.addEventListener("mouseleave", function(){
          c.style.transition = "transform .6s cubic-bezier(.2,.8,.2,1), filter .35s ease, opacity .35s ease";
          c.style.transform = "translateY(" + base + "px)";
        });
      });
    }
  } else {
    // Handy (und reduzierte Bewegung): Sektionen außerhalb des Bildschirms werden per content-visibility erst
    // später gerendert und bis dahin auf 900 px geschätzt – ein Sprung landete so z. B. bei „Preis“ statt bei
    // den Bewertungen. Vor dem Sprung die Sektionen davor echt rendern, dann erst scrollen.
    var flatSecs = Array.prototype.slice.call(document.querySelectorAll("main > section"));
    var root = document.documentElement;
    var flatJump = function(id, smooth){
      var el = id && document.getElementById(id); if (!el) return false;
      var sec = el.closest("main > section"); if (!sec) return false;
      for (var i = 0; i < flatSecs.length && flatSecs[i] !== sec; i++) flatSecs[i].style.contentVisibility = "visible";
      if (!smooth) root.style.scrollBehavior = "auto";
      el.scrollIntoView(smooth ? { behavior: "smooth", block: "start" } : true);
      if (!smooth) root.style.scrollBehavior = "";
      return true;
    };
    window.vtJump = flatJump;
    // Kurz nach dem Laden die unteren Abschnitte in Leerlaufzeiten nacheinander vorberechnen: spart Ladezeit am Anfang
    // und das erste Scrollen läuft trotzdem ohne Ruckler
    var idle = window.requestIdleCallback || function(f){ return setTimeout(f, 120); };
    addEventListener("load", function(){ setTimeout(function(){
      var rest = flatSecs.slice(1);
      var next = function(){ var x = rest.shift(); if (!x) return; x.style.contentVisibility = "visible"; idle(next, { timeout: 1500 }); };
      idle(next, { timeout: 1500 });
    }, 900); });
    document.addEventListener("click", function(ev){
      var a = ev.target.closest && ev.target.closest('a[href^="#"]'); if (!a || ev.defaultPrevented) return;
      var id = a.getAttribute("href").slice(1);
      if (flatJump(id, !reduce)) { ev.preventDefault(); try { history.pushState(null, "", "#" + id); } catch (e) {} }
    });
    if (location.hash) {
      // Ankunft mit #anker (z. B. von der Buchungsseite): sofort springen und nach dem Laden der Bilder
      // nachjustieren – außer der Besucher hat inzwischen selbst gescrollt.
      if ("scrollRestoration" in history) history.scrollRestoration = "manual";
      var hid = location.hash.slice(1), moved = false;
      var stop = function(){ moved = true; };
      ["touchstart", "wheel", "keydown"].forEach(function(t){ addEventListener(t, stop, { passive: true, once: true }); });
      var again = function(){ if (!moved) flatJump(hid, false); };
      again(); setTimeout(again, 60);
      addEventListener("load", function(){ setTimeout(again, 30); setTimeout(again, 600); });
    }
  }

  // FAQ: weich auf- und zuklappen, immer nur eine Antwort offen
  document.querySelectorAll(".faq details").forEach(function(d){
    var sum = d.querySelector("summary"), body = d.querySelector(".faq-a");
    if (!sum || !body) return;
    sum.addEventListener("click", function(ev){
      if (reduce || !body.animate) return;
      ev.preventDefault();
      if (d.open) {
        var a = body.animate([{ height: body.offsetHeight + "px", opacity: 1 }, { height: "0px", opacity: 0 }], { duration: 320, easing: "cubic-bezier(.4,0,.2,1)" });
        a.onfinish = function(){ d.open = false; };
      } else {
        document.querySelectorAll(".faq details[open]").forEach(function(o){ if (o !== d) o.querySelector("summary").click(); });
        d.open = true;
        var h = body.offsetHeight;
        body.animate([{ height: "0px", opacity: 0 }, { height: h + "px", opacity: 1 }], { duration: 420, easing: "cubic-bezier(.2,.8,.2,1)" });
      }
    });
  });

  var vs = document.getElementById("vscale");
  if (vs) {
    if ("IntersectionObserver" in window && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      var vio = new IntersectionObserver(function(e){ if (e[0].isIntersecting) { vs.classList.add("in"); vio.disconnect(); } }, { threshold: 0.35 });
      vio.observe(vs);
    } else vs.classList.add("in");
  }

  var bar = document.getElementById("mbar");
  var hero = document.querySelector(".hero");
  var cta = document.querySelector(".cta");
  if ("IntersectionObserver" in window && bar && hero) {
    var heroVisible = true, ctaVisible = false;
    var update = function(){ bar.classList.toggle("show", !heroVisible && !ctaVisible); };
    new IntersectionObserver(function(e){ heroVisible = e[0].isIntersecting; update(); }).observe(hero);
    if (cta) new IntersectionObserver(function(e){ ctaVisible = e[0].isIntersecting; update(); }).observe(cta);
  }
})();

// Tacho-Vorschau: CarPlay / Android Auto × Karten-App (echte Fotos)
(function () {
  var box = document.getElementById("clDemo");
  if (!box) return;
  var sys = "cp", map = "gmaps", hintT;
  var NAMES = { cp: "CarPlay", aa: "Android Auto", gmaps: "Google Maps", amaps: "Apple Maps", waze: "Waze" };
  var sysBtns = box.querySelectorAll("[data-sys]"), mapBtns = box.querySelectorAll("[data-map]");
  var hint = document.getElementById("clHint");
  function render() {
    if (sys === "aa" && map === "amaps") map = "gmaps";
    sysBtns.forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-sys") === sys)); });
    mapBtns.forEach(function (b) {
      var m = b.getAttribute("data-map");
      b.setAttribute("aria-pressed", String(m === map));
      if (m === "amaps") { if (sys === "aa") b.setAttribute("aria-disabled", "true"); else b.removeAttribute("aria-disabled"); }
    });
    var k = sys + "-" + map;
    box.querySelectorAll(".cl-img").forEach(function (im) {
      var on = im.getAttribute("data-k") === k;
      im.classList.toggle("on", on);
      if (on) { im.removeAttribute("aria-hidden"); im.loading = "eager"; } else im.setAttribute("aria-hidden", "true");
    });
    document.getElementById("clBadge").textContent = NAMES[sys] + " · " + NAMES[map];
  }
  sysBtns.forEach(function (b) { b.addEventListener("click", function () { sys = b.getAttribute("data-sys"); hint.hidden = true; render(); }); });
  mapBtns.forEach(function (b) {
    b.addEventListener("click", function () {
      var m = b.getAttribute("data-map");
      if (m === "amaps" && sys === "aa") { hint.hidden = false; clearTimeout(hintT); hintT = setTimeout(function () { hint.hidden = true; }, 4000); return; }
      map = m; hint.hidden = true; render();
    });
  });
  // Bilder vorladen, sobald der Bereich in Sicht kommt
  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (e) { if (e[0].isIntersecting) { box.querySelectorAll(".cl-img").forEach(function (im) { im.loading = "eager"; }); io.disconnect(); } }, { rootMargin: "300px" });
    io.observe(box);
  }
})();
