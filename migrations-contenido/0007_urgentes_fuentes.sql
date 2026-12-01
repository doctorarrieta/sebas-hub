-- Franja de urgentes: vence sola (5 días o fin del evento) y dice por qué es urgente.
ALTER TABLE ideas ADD COLUMN urgente_hasta TEXT;
ALTER TABLE ideas ADD COLUMN urgente_motivo TEXT;
UPDATE ideas SET urgente_hasta = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+5 days') WHERE prioridad = 'grabar_hoy';

-- Monitor de fuentes: lo que el hub detecta en fuentes oficiales y científicas, antes de verificarlo.
CREATE TABLE IF NOT EXISTS detecciones (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fuente TEXT NOT NULL,
  nivel TEXT,
  titulo TEXT,
  enlace TEXT NOT NULL UNIQUE,
  resumen TEXT,
  publicado TEXT,
  detectada TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'pendiente',
  idea_id INTEGER,
  nota TEXT
);
CREATE INDEX IF NOT EXISTS detecciones_estado ON detecciones (estado, id);

CREATE TABLE IF NOT EXISTS fuentes_estado (
  clave TEXT PRIMARY KEY,
  ultima TEXT,
  ok INTEGER,
  error TEXT,
  items INTEGER,
  nuevos INTEGER
);
