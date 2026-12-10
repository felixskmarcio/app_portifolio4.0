-- Descricao completa da vaga (texto puro, sem HTML). Preenchida pela ingestao.
-- A listagem NAO traz esta coluna (so o detalhe, GET /api/vagas/:id).
-- Aplicar local:  npx wrangler d1 execute portfolio-vagas --local  --file migrations/0003_descricao.sql
-- Aplicar remoto: npx wrangler d1 execute portfolio-vagas --remote --file migrations/0003_descricao.sql
-- Nao e idempotente: rodar duas vezes da erro "duplicate column name" (inofensivo).

ALTER TABLE vagas ADD COLUMN descricao TEXT;
