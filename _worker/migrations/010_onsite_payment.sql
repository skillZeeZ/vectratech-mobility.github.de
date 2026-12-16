-- Zahlung vor Ort (SumUp-App / Tap to Pay bzw. manuell abgehakt), getrennt von der Online-Zahlung (checkout_id)
ALTER TABLE bookings ADD COLUMN onsite_amount REAL;
ALTER TABLE bookings ADD COLUMN onsite_tx TEXT;
