-- Zahlung (SumUp) und Verschieben (2026-12)
ALTER TABLE bookings ADD COLUMN payment_status TEXT;
ALTER TABLE bookings ADD COLUMN paid_at TEXT;
ALTER TABLE bookings ADD COLUMN checkout_id TEXT;
ALTER TABLE bookings ADD COLUMN reschedules INTEGER NOT NULL DEFAULT 0;
