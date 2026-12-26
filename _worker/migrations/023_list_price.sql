-- Listenpreis je Buchung festschreiben: Ein neuer Preis gilt nur für neue Buchungen, bestehende behalten ihren alten
ALTER TABLE bookings ADD COLUMN list_price REAL;
ALTER TABLE bookings ADD COLUMN price_service TEXT;
-- Bestehende Buchungen: Preise, wie sie bis zu dieser Migration galten
UPDATE bookings SET price_service = service, list_price = CASE service
  WHEN 'carplay_id3_6' THEN 79
  WHEN 'mgu_standard' THEN 89
  WHEN 'mgu_fullscreen' THEN 119
  WHEN 'fullscreen_only' THEN 45
  WHEN 'remote_start' THEN 299
  WHEN 'mgu_standard_rs' THEN 239
  WHEN 'mgu_fullscreen_rs' THEN 269
END WHERE service IN ('carplay_id3_6', 'mgu_standard', 'mgu_fullscreen', 'fullscreen_only', 'remote_start', 'mgu_standard_rs', 'mgu_fullscreen_rs');
