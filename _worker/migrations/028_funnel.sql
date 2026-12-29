-- Conversion-Trichter (2026-12): anonyme Tageszähler der Buchungsseite für den Admin.
-- stage 'slot' = Termin ausgewählt (erste Auswahl je Seitenaufruf), 'form' = mit der Eingabe des Namens begonnen
-- (je gewähltem Termin einmal, höchstens zweimal je Seitenaufruf).
-- Es wird nur gezählt: keine IP, kein Besucher-Kennzeichen, keine Buchungsdaten. „Gebucht“ wird beim Abruf
-- aus bookings/cancellations ermittelt und hier nicht gespeichert.
-- first_at = volle Stunde (UTC) des ersten gezählten Ereignisses dieses Tages und dieser Stufe (für „gezählt seit“) –
-- bewusst kein genauer Zeitpunkt.
CREATE TABLE IF NOT EXISTS funnel_days (
  day TEXT NOT NULL,                 -- JJJJ-MM-TT (deutsche Zeit)
  stage TEXT NOT NULL,               -- 'slot' | 'form'
  n INTEGER NOT NULL DEFAULT 0,
  first_at TEXT,                     -- JJJJ-MM-TTTHH:00:00.000Z
  PRIMARY KEY (day, stage)
);
