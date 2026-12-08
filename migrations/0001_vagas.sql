-- Dashboard de Vagas (/vagas) — esquema inicial do D1.
-- Aplicar local:  npx wrangler d1 execute portfolio-vagas --local  --file migrations/0001_vagas.sql
-- Aplicar remoto: npx wrangler d1 execute portfolio-vagas --remote --file migrations/0001_vagas.sql

CREATE TABLE IF NOT EXISTS vagas (
  id            TEXT PRIMARY KEY,          -- ID LinkedIn ou "nerdin-<n>"
  fonte         TEXT NOT NULL,             -- linkedin | nerdin
  titulo        TEXT NOT NULL,
  empresa       TEXT,
  local         TEXT,
  link          TEXT NOT NULL,
  nicho         TEXT,                      -- frontend | web_dev | pentest | vibecode
  salario       TEXT,
  publicada_em  TEXT,                      -- data do anuncio (YYYY-MM-DD)
  recebida_em   TEXT NOT NULL,             -- 1a vez que chegou no digest
  status        TEXT NOT NULL DEFAULT 'recebida',
  atualizada_em TEXT NOT NULL,
  notas         TEXT
);

CREATE INDEX IF NOT EXISTS idx_vagas_status   ON vagas(status);
CREATE INDEX IF NOT EXISTS idx_vagas_recebida ON vagas(recebida_em);
CREATE INDEX IF NOT EXISTS idx_vagas_nicho    ON vagas(nicho);

-- Historico de cada mudanca de status (permite medir tempo de resposta)
CREATE TABLE IF NOT EXISTS eventos (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  vaga_id  TEXT NOT NULL REFERENCES vagas(id),
  de       TEXT,
  para     TEXT NOT NULL,
  em       TEXT NOT NULL,
  nota     TEXT
);

CREATE INDEX IF NOT EXISTS idx_eventos_vaga ON eventos(vaga_id);
