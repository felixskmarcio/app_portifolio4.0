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

  const { status, notas, nota } = body ?? {};
  // Seções de texto da vaga, coladas à mão (texto puro). null/"" limpa o campo.
  // "descricao" é o "Sobre a vaga". Os nomes de coluna vêm desta lista fixa (nunca do body).
  const TEXTOS = ["descricao", "requisitos", "beneficios"];
  const textos = TEXTOS.filter((c) => body?.[c] !== undefined);

  if (status === undefined && notas === undefined && textos.length === 0) {
    return bad("Nada para atualizar (envie status, notas, descricao, requisitos e/ou beneficios)");
  }
  if (status !== undefined && !STATUSES.includes(status)) {
    return bad("Status invalido");
  }
  for (const c of textos) {
    const v = body[c];
    if (v !== null && typeof v !== "string") return bad(`${c} deve ser texto`);
    if (typeof v === "string" && v.length > MAX_DESCRICAO) {
      return bad(`${c} muito longo (maximo ${MAX_DESCRICAO} caracteres)`, 413);
    }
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
  for (const c of textos) { sets.push(`${c} = ?`); binds.push(descricaoTxt(body[c])); }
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
