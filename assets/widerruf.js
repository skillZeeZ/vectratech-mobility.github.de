// Elektronische Widerrufsfunktion (§ 356a BGB): Angaben → „Widerruf bestätigen“ → sofort Eingangsbestätigung per Mail.
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var EN = {
    title: 'Withdraw from contract | VectraTech Mobility', home: 'Back to homepage', h1: 'Withdraw from contract',
    intro: 'Here you can withdraw from a contract you concluded with us online. As a consumer you have 14 days from the conclusion of the contract. You do not have to give a reason. You will immediately receive a confirmation of receipt by email.',
    name: 'Your name', contract: 'Which contract do you want to withdraw from?',
    contractHint: 'Easiest is the 8-character booking code from your confirmation. Otherwise the service and appointment. If you only want to withdraw from part of it, say which part.',
    email: 'Email address for the confirmation of receipt', next: 'Continue', checkH: 'Please check and confirm',
    statement: 'I hereby withdraw from the following contract concluded by me:', contractS: 'Contract', nameS: 'Name', emailS: 'Confirmation of receipt to',
    confirm: 'Confirm withdrawal', back: 'Back', doneH: 'We have received your withdrawal', timeS: 'Received', print: 'Print or save as PDF',
    alt: 'You can also withdraw by email to management@vectratech.de or by post. Further details are in the withdrawal information.',
    linkInfo: 'Withdrawal information', linkTerms: 'Terms', linkPrivacy: 'Privacy policy'
  };
  var MSG = {
    de: { miss: 'Bitte fülle alle drei Felder aus.', mail: 'Bitte gib eine gültige E-Mail-Adresse an.', send: 'Wird gesendet …',
      fail: 'Das Senden hat nicht geklappt. Bitte versuch es noch einmal oder schick deinen Widerruf per E-Mail an management@vectratech.de.',
      ok: 'Die Eingangsbestätigung geht jetzt an {e}. Schau bitte auch im Spam-Ordner nach. Wir melden uns wegen der Rückzahlung.',
      noMail: 'Wir konnten die Eingangsbestätigung gerade nicht per E-Mail senden und holen das nach. Dein Widerruf ist trotzdem eingegangen. Du kannst diese Seite drucken oder speichern.' },
    en: { miss: 'Please fill in all three fields.', mail: 'Please enter a valid email address.', send: 'Sending …',
      fail: 'Sending did not work. Please try again or email your withdrawal to management@vectratech.de.',
      ok: 'The confirmation of receipt is on its way to {e}. Please also check your spam folder. We will contact you about the refund.',
      noMail: 'We could not send the confirmation of receipt by email just now and will do so later. Your withdrawal has been received nevertheless. You can print or save this page.' }
  };
  var q = new URLSearchParams(location.search), en = q.get('lang') === 'en', L = en ? 'en' : 'de', M = MSG[L];
  if (en) {
    document.documentElement.lang = 'en'; document.title = EN.title;
    document.querySelectorAll('[data-w]').forEach(function (e) { var v = EN[e.getAttribute('data-w')]; if (v) e.textContent = v; });
    var ll = $('langLink'); ll.textContent = 'Deutsche Version'; ll.lang = 'de'; ll.href = 'widerruf.html';
    document.querySelectorAll('.link a, .muted a').forEach(function (a) { var h = a.getAttribute('href');
      if (h === './') a.href = './?lang=en'; else if (h === 'datenschutz.html') a.href = 'privacy.html'; else if (h === 'agb.html' || h === 'widerrufsbelehrung.html') a.href = h + '#en'; });
  }
  var code = (q.get('code') || '').toUpperCase(); if (/^[A-F0-9]{8}$/.test(code)) $('wContract').value = code;
  var val = function () { return { name: $('wName').value.trim(), contract: $('wContract').value.trim(), email: $('wEmail').value.trim(), lang: L }; };
  var show = function (id, focus) { ['step1', 'step2', 'done'].forEach(function (x) { $(x).hidden = x !== id; }); if (focus) $(focus).focus(); };

  $('step1').addEventListener('submit', function (ev) {
    ev.preventDefault(); var v = val(), bad = null;
    [['wName', v.name], ['wContract', v.contract], ['wEmail', v.email]].forEach(function (p) { var no = !p[1]; $(p[0]).setAttribute('aria-invalid', String(no)); if (no && !bad) bad = p[0]; });
    if (bad) { $('wErr').textContent = M.miss; $(bad).focus(); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.email)) { $('wErr').textContent = M.mail; $('wEmail').setAttribute('aria-invalid', 'true'); $('wEmail').focus(); return; }
    $('wErr').textContent = ''; $('wErr2').textContent = '';
    $('cName').textContent = v.name; $('cContract').textContent = v.contract; $('cEmail').textContent = v.email;
    show('step2', 'step2h');
  });
  $('back').addEventListener('click', function () { show('step1', 'wName'); });
  $('print').addEventListener('click', function () { window.print(); });
  $('confirm').addEventListener('click', function () {
    var b = $('confirm'), old = b.textContent; if (b.disabled) return; b.disabled = true; b.textContent = M.send; $('wErr2').textContent = '';
    fetch(window.TERMIN_API + '/api/widerruf', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(val()) })
      .then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || ''); return d; }); })
      .then(function (d) {
        $('doneT').textContent = d.mailed ? M.ok.replace('{e}', d.email) : M.noMail;
        $('dName').textContent = d.name; $('dContract').textContent = d.contract; $('dTime').textContent = d.receivedText;
        $('intro').hidden = true; $('alt').hidden = true; show('done', 'doneH');
      })
      .catch(function (e) { $('wErr2').textContent = (e && e.message && !/fetch|JSON|network/i.test(e.message)) ? e.message : M.fail; })
      .then(function () { b.disabled = false; b.textContent = old; });
  });
})();
