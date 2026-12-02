-- Lo que la gente pregunta: autocompletado de buscadores para temas de salud, por país.
CREATE TABLE IF NOT EXISTS preguntas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pregunta TEXT NOT NULL,
  semilla TEXT NOT NULL,
  pais TEXT NOT NULL,
  motor TEXT,
  veces INTEGER NOT NULL DEFAULT 1,
  pos INTEGER,
  primera TEXT NOT NULL,
  ultima TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'nueva',
  idea_id INTEGER,
  UNIQUE (pregunta, pais)
);
CREATE INDEX IF NOT EXISTS preguntas_estado ON preguntas (estado, ultima);
CREATE INDEX IF NOT EXISTS preguntas_semilla ON preguntas (semilla);
