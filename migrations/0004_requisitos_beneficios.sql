-- Seções da vaga: "Sobre a vaga" continua sendo a coluna `descricao` (0003);
-- aqui entram "Requisitos" e "Benefícios". Texto puro, preenchido à mão no modal.
-- Aplicar local:  npx wrangler d1 execute portfolio-vagas --local  --file migrations/0004_requisitos_beneficios.sql
-- Aplicar remoto: npx wrangler d1 execute portfolio-vagas --remote --file migrations/0004_requisitos_beneficios.sql
-- Nao e idempotente: rodar duas vezes da erro "duplicate column name" (inofensivo).

ALTER TABLE vagas ADD COLUMN requisitos TEXT;
ALTER TABLE vagas ADD COLUMN beneficios TEXT;
