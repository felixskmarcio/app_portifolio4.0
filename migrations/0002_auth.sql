-- Autenticação própria: tabela de usuários do dashboard.
-- senha_hash no formato "pbkdf2$<iteracoes>$<salt_b64>$<hash_b64>" (nunca texto puro).
-- Aplicar: npx wrangler d1 execute portfolio-vagas --remote --file migrations/0002_auth.sql

CREATE TABLE IF NOT EXISTS usuarios (
  email      TEXT PRIMARY KEY,
  senha_hash TEXT NOT NULL,
  criado_em  TEXT NOT NULL
);
