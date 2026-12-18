-- LiveCockpit: FIN zu manuell freigeschalteten Fahrzeugen (die öffentliche Freigabeliste enthält nur den Code)
CREATE TABLE IF NOT EXISTS lc_vins (
  code TEXT PRIMARY KEY,
  vin TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL
);
