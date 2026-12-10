// GET /api/vagas — lista com filtros e paginacao.
// Query: status, nicho, q (titulo/empresa), de, ate (recebida_em), page (50/pag).
// Ordenado por recebida_em DESC.
import { json } from "./_lib.js";

const PAGE_SIZE = 50;

export async function onRequestGet({ request, env }) {
  const p = new URL(request.url).searchParams;

  const where = [];
  const binds = [];

  const status = p.get("status");
  const nicho = p.get("nicho");
  const q = p.get("q");
  const de = p.get("de");
  const ate = p.get("ate");

  if (status) { where.push("status = ?"); binds.push(status); }
  if (nicho) { where.push("nicho = ?"); binds.push(nicho); }
  if (q) {
    where.push("(titulo LIKE ? OR empresa LIKE ?)");
    binds.push(`%${q}%`, `%${q}%`);
  }
  if (de) { where.push("recebida_em >= ?"); binds.push(de); }
  if (ate) { where.push("recebida_em <= ?"); binds.push(ate); }

  const page = Math.max(1, parseInt(p.get("page") ?? "1", 10) || 1);
  const offset = (page - 1) * PAGE_SIZE;
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";

  const [countRes, rowsRes] = await env.DB.batch([
    env.DB.prepare(`SELECT COUNT(*) AS n FROM vagas ${whereSql}`).bind(...binds),
    env.DB
      .prepare(
        // Sem as colunas de texto (descricao/requisitos/beneficios, pesadas): vem so no detalhe.
        `SELECT id, fonte, titulo, empresa, local, link, nicho, salario, publicada_em,
                recebida_em, status, atualizada_em, notas,
                ((descricao IS NOT NULL AND descricao <> '')
                  OR (requisitos IS NOT NULL AND requisitos <> '')
                  OR (beneficios IS NOT NULL AND beneficios <> '')) AS tem_descricao
           FROM vagas ${whereSql} ORDER BY recebida_em DESC, id DESC LIMIT ? OFFSET ?`,
      )
      .bind(...binds, PAGE_SIZE, offset),
  ]);

  const total = countRes.results[0]?.n ?? 0;
  return json({
    page,
    pageSize: PAGE_SIZE,
    total,
    pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    vagas: rowsRes.results,
  });
}
