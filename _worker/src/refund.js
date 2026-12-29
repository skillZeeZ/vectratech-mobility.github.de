// Rückerstattungs-Kern (anbieterspezifisch), testbar über injizierte fetch-Helfer.
//   stripeFetch(path, params, headers) → fetch-Response an https://api.stripe.com/v1
//   sumupFetch(path, init)             → fetch-Response an https://api.sumup.com/v0.1
// index.js entscheidet anhand der checkout_id, welcher Anbieter zuständig ist, und bindet die echten Helfer ein.
// Beträge laufen intern in ganzen Cent; der Anbieter ist die letzte Instanz und lehnt Über-Erstattungen ab.

// "25,50" / "25.50" / 25.5 / "€25" → ganze Cent. null bei ungültig oder ≤ 0.
export function parseAmountCents(input) {
  if (input == null) return null;
  if (typeof input === 'number') { const c = Math.round(input * 100); return Number.isFinite(c) && c > 0 ? c : null; }
  const s = String(input).trim().replace(/[\s€]/g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const c = Math.round(Number(s) * 100);
  return c > 0 ? c : null;
}

// Cent → Hauptwährungseinheit (SumUp /v0.1 erwartet z. B. 24.42, nicht 2442).
export const centsToMajor = (c) => Math.round(c) / 100;

// ───────── Stripe ─────────
// Session samt payment_intent + letzter Charge laden: liefert das Ziel (payment_intent) sowie
// den beim Anbieter tatsächlich eingezogenen und bereits erstatteten Betrag (Quelle der Wahrheit).
export async function stripeRefundTarget(stripeFetch, checkoutId) {
  let r;
  try { r = await stripeFetch(`/checkout/sessions/${encodeURIComponent(checkoutId)}?expand[]=payment_intent.latest_charge`); }
  catch (e) { return { ok: false, error: `Stripe nicht erreichbar: ${e?.message || e}` }; }
  if (!r.ok) return { ok: false, error: `Stripe-Session nicht lesbar (${r.status}).` };
  const s = await r.json().catch(() => ({}));
  if (s.payment_status !== 'paid') return { ok: false, error: 'Diese Stripe-Zahlung ist nicht abgeschlossen – nichts zu erstatten.' };
  const pi = s.payment_intent;
  const piId = typeof pi === 'string' ? pi : pi && pi.id;
  if (!piId) return { ok: false, error: 'Keine Stripe-Zahlung (payment_intent) gefunden.' };
  const charge = pi && typeof pi === 'object' ? pi.latest_charge : null;
  const capturedCents = charge && typeof charge === 'object'
    ? Math.round(Number(charge.amount_captured || charge.amount || 0))
    : Math.round(Number(s.amount_total || 0));
  const refundedCents = charge && typeof charge === 'object' ? Math.round(Number(charge.amount_refunded || 0)) : 0;
  return { ok: true, paymentIntent: piId, capturedCents, refundedCents };
}

export async function stripePerformRefund(stripeFetch, { paymentIntent, amountCents, idemKey }) {
  let r;
  try {
    r = await stripeFetch('/refunds', { payment_intent: paymentIntent, amount: String(amountCents) },
      idemKey ? { 'Idempotency-Key': String(idemKey) } : {});
  } catch (e) { return { ok: false, retry: true, error: `Netzwerkfehler bei Stripe: ${e?.message || e}` }; }
  if (r.status >= 500) return { ok: false, retry: true, error: `Stripe vorübergehend nicht erreichbar (${r.status}).` };
  const b = await r.json().catch(() => ({}));
  if (!r.ok || !b.id) return { ok: false, error: (b.error && b.error.message) || `Stripe-Erstattung abgelehnt (${r.status}).` };
  return { ok: true, providerRefundId: b.id, status: b.status };
}

// ───────── SumUp (/v0.1) ─────────
// Ziel-Transaktion bestimmen: Tap-Zahlung hat direkt den transaction_code/-id (onsiteTx, vom Pfad akzeptiert);
// Online-Checkout → erfolgreiche Transaktion aus GET /checkouts/{id}.
export async function sumupRefundTarget(sumupFetch, { checkoutId, onsiteTx }) {
  if (onsiteTx && !checkoutId) return { ok: true, txnId: String(onsiteTx), capturedCents: null };
  let r;
  try { r = await sumupFetch(`/checkouts/${encodeURIComponent(checkoutId)}`, { method: 'GET' }); }
  catch (e) { return { ok: false, error: `SumUp nicht erreichbar: ${e?.message || e}` }; }
  if (!r.ok) return { ok: false, error: `SumUp-Checkout nicht lesbar (${r.status}).` };
  const c = await r.json().catch(() => ({}));
  const txns = Array.isArray(c.transactions) ? c.transactions : [];
  const upper = (t) => String((t && t.status) || '').toUpperCase();
  // Nur eine ECHT eingezogene Transaktion ist ein Erstattungsziel. Fehlgeschlagene/ausstehende ignorieren
  // (NICHT als Ziel nehmen – sonst böte man eine nie eingezogene Zahlung zur Erstattung an). Eine bereits
  // erstattete (REFUNDED) wird nur gemeldet, damit refundable korrekt auf 0 fällt.
  const paid = txns.find((t) => t && t.id && (upper(t) === 'SUCCESSFUL' || upper(t) === 'PAID'));
  const refundedTxn = txns.find((t) => t && t.id && upper(t) === 'REFUNDED');
  const target = paid || refundedTxn;
  if (!target || !target.id) return { ok: false, error: 'Keine erfolgreiche SumUp-Transaktion zu diesem Checkout gefunden.' };
  const amt = target.amount != null ? target.amount : c.amount;
  const capturedCents = amt != null ? Math.round(Number(amt) * 100) : null;
  return { ok: true, txnId: target.id, capturedCents, alreadyRefunded: !paid && upper(target) === 'REFUNDED' };
}

// SumUp erwartet den Teilbetrag in Hauptwährungseinheit; 204 ohne Body = Erfolg, keine Refund-ID.
export async function sumupPerformRefund(sumupFetch, { txnId, amountCents }) {
  let r;
  try { r = await sumupFetch(`/me/refund/${encodeURIComponent(txnId)}`, { method: 'POST', body: JSON.stringify({ amount: centsToMajor(amountCents) }) }); }
  catch (e) { return { ok: false, retry: true, error: `Netzwerkfehler bei SumUp: ${e?.message || e}` }; }
  if (r.status >= 500) return { ok: false, retry: true, error: `SumUp vorübergehend nicht erreichbar (${r.status}).` };
  if (r.status === 204 || r.ok) return { ok: true, providerRefundId: null };
  const b = await r.json().catch(() => ({}));
  return { ok: false, error: b.message || b.error_message || (b.error && b.error.message) || `SumUp-Erstattung abgelehnt (${r.status}).` };
}
