-- Remote Start (2026-12): Anfrage vom Admin freigegeben. Ab dann läuft die Bezahlfrist (REQUEST_PAY_HOURS) statt der 30-Minuten-Reservierung. NULL = keine Anfrage.
ALTER TABLE bookings ADD COLUMN approved_at TEXT;
