-- Conversion-Trichter: Indizes für die Abfrage „gebucht" (GET /api/admin/funnel läuft im Admin alle 5 s).
-- Ohne sie wird jedes Mal die ganze Tabelle gelesen. Teil-Indizes mit genau der Bedingung aus src/funnel.js,
-- damit keine andere Abfrage (und keine Sortierung) davon berührt wird. Ändert keine Daten.
CREATE INDEX IF NOT EXISTS idx_bookings_funnel ON bookings (created_at) WHERE terms_version IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_cancellations_funnel ON cancellations (created_at) WHERE reason = 'storniert';
