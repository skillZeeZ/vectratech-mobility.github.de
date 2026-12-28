-- Sonstige Leistung (nur im Admin angelegt): service = 'custom', eigener Titel hier, Preis in list_price (price_service = 'custom')
ALTER TABLE bookings ADD COLUMN custom_title TEXT;
