-- Bewertungsanfrage per Mail: wann zuletzt verschickt (damit niemand doppelt angeschrieben wird)
ALTER TABLE bookings ADD COLUMN review_invited_at TEXT;
