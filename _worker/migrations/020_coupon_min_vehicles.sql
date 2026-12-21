-- Gutschein erst ab einer Mindestanzahl Fahrzeuge in derselben Buchung (2026-12). NULL = keine Mindestanzahl.
ALTER TABLE coupons ADD COLUMN min_vehicles INTEGER;
