-- Rückerstattungen (2026-12): je Zeile eine ausgelöste Erstattung zu einer Buchung/Zahlungsquelle.
-- Write-ahead: Zeile zuerst mit status 'pending' + Betrags-Deckel einfügen, DANN den Anbieter aufrufen,
-- dann auf 'erstattet'/'fehlgeschlagen' finalisieren (bei Timeout/5xx bleibt 'pending' und zählt gegen den Deckel).
-- Beträge in ganzen Cent. source_ref = payment_intent (Stripe) bzw. SumUp-Transaktions-ID/-Code bzw. onsite_tx
-- bzw. checkout_id – dient als Deckel-Schlüssel pro Zahlungsquelle.
CREATE TABLE IF NOT EXISTS refunds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL,
  source TEXT NOT NULL,              -- 'stripe' | 'sumup' | 'sumup-tap' | 'manuell'
  source_ref TEXT,
  provider TEXT,                     -- 'Stripe' | 'SumUp' | 'manuell'
  amount_cents INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'EUR',
  status TEXT NOT NULL,              -- 'pending' | 'erstattet' | 'fehlgeschlagen'
  provider_refund_id TEXT,
  reason TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_refunds_code ON refunds (code);
CREATE INDEX IF NOT EXISTS idx_refunds_ref ON refunds (source_ref);
