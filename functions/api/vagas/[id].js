// PATCH /api/vagas/:id — muda status e/ou notas.
// Grava um evento em `eventos` quando o status muda e atualiza atualizada_em.
import { STATUSES, MAX_DESCRICAO, descricaoTxt, json, bad } from "./_lib.js";

// GET /api/vagas/:id — detalhe completo (inclui a descricao).
export async function onRequestGet({ env, params }) {
  const vaga = await env.DB.prepare("SELECT * FROM vagas WHERE id = ?")
    .bind(params.id)
    .first();
  if (!vaga) return bad("Vaga nao encontrada", 404);
  return json(vaga);
}

export async function onRequestPatch({ request, env, params }) {
  const id = params.id;

  let body;
  try {
    body = await request.json();
  } catch {
    return bad("JSON invalido");
  }

  const { status, notas, nota, descricao } = body ?? {};
  if (status === undefined && notas === undefined && descricao === undefined) {
    return bad("Nada para atualizar (envie status, notas e/ou descricao)");
  }
  if (status !== undefined && !STATUSES.includes(status)) {
    return bad("Status invalido");
  }
  // Descrição colada à mão pelo usuário (texto puro). null/"" limpa o campo.
  if (descricao !== undefined && descricao !== null && typeof descricao !== "string") {
    return bad("descricao deve ser texto");
  }
  if (typeof descricao === "string" && descricao.length > MAX_DESCRICAO) {
    return bad(`Descricao muito longa (maximo ${MAX_DESCRICAO} caracteres)`, 413);
  }

  const atual = await env.DB.prepare("SELECT status FROM vagas WHERE id = ?")
    .bind(id)
    .first();
  if (!atual) return bad("Vaga nao encontrada", 404);

  const agora = new Date().toISOString();

  const sets = ["atualizada_em = ?"];
  const binds = [agora];
  if (status !== undefined) { sets.push("status = ?"); binds.push(status); }
  if (notas !== undefined) { sets.push("notas = ?"); binds.push(notas); }
  if (descricao !== undefined) { sets.push("descricao = ?"); binds.push(descricaoTxt(descricao)); }
  binds.push(id);

  const stmts = [
    env.DB.prepare(`UPDATE vagas SET ${sets.join(", ")} WHERE id = ?`).bind(...binds),
  ];

  // So registra evento se o status realmente mudou.
  if (status !== undefined && status !== atual.status) {
    stmts.push(
      env.DB
        .prepare(
          "INSERT INTO eventos (vaga_id, de, para, em, nota) VALUES (?, ?, ?, ?, ?)",
        )
        .bind(id, atual.status, status, agora, nota ?? null),
    );
  }

  await env.DB.batch(stmts);
  return json({ ok: true, id, status: status ?? atual.status, atualizada_em: agora });
}
