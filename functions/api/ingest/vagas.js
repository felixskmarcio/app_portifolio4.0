// POST /api/ingest/vagas — recebe as vagas que o digest (servidor) acabou de enviar.
//
// Fica FORA de /api/vagas/* de propósito: aquela API exige cookie de sessão (humano).
// Aqui a autenticação é um token Bearer (secret INGEST_TOKEN do Pages) — o dashboard
// não ganha nenhum bypass e o token só consegue ESTA operação (cadastrar vagas).
//
// Body: { "vagas": [{ id, titulo, empresa?, local?, link?, nicho?, salario?,
//                     publicada_em?, recebida_em?, fonte? }] }   (máx. MAX_LOTE)
//
// Idempotente: reenviar a mesma vaga não duplica e NUNCA mexe em status/notas.
// Única exceção: vaga importada sem detalhes (titulo "(sem título)") é completada.
import { iguaisSeguro } from "../../_auth.js";
import { json, bad } from "../vagas/_lib.js";

const FONTES = ["linkedin", "nerdin"];
const NICHOS = ["frontend", "web_dev", "pentest", "vibecode"];
const MAX_LOTE = 100;
const MAX_BYTES = 512_000;
const DATA = /^\d{4}-\d{2}-\d{2}$/;

// Texto de uma linha só, com limite de tamanho. Vazio -> null.
const txt = (v, max) => {
  if (v === null || v === undefined) return null;
  const s = String(v).replace(/\s+/g, " ").trim().slice(0, max);
  return s || null;
};

// O front monta <a href="${link}">: aceitar só http(s) evita "javascript:".
// "" (sem link) é válido; null = inválido.
function linkSeguro(v) {
  if (v === null || v === undefined || v === "") return "";
  try {
    const u = new URL(String(v));
    return u.protocol === "https:" || u.protocol === "http:" ? u.href.slice(0, 500) : null;
  } catch {
    return null;
  }
}

const UPSERT = `
INSERT INTO vagas
  (id, fonte, titulo, empresa, local, link, nicho, salario, publicada_em, recebida_em, status, atualizada_em)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'recebida', ?)
ON CONFLICT(id) DO UPDATE SET
  titulo = excluded.titulo, empresa = excluded.empresa, local = excluded.local,
  link = excluded.link, nicho = excluded.nicho, salario = excluded.salario,
  publicada_em = excluded.publicada_em
WHERE vagas.titulo = '(sem título)'`;

export async function onRequestPost({ request, env }) {
  if (!env.INGEST_TOKEN) return bad("Ingestao nao configurada", 503);

  const m = (request.headers.get("Authorization") || "").match(/^Bearer (.+)$/);
  if (!m || !iguaisSeguro(m[1], env.INGEST_TOKEN)) {
    return new Response("Unauthorized", { status: 401 });
  }

  const raw = await request.text();
  if (raw.length > MAX_BYTES) return bad("Corpo grande demais", 413);

  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return bad("JSON invalido");
  }

  const lista = body?.vagas;
  if (!Array.isArray(lista) || lista.length === 0) return bad("Envie { vagas: [...] }");
  if (lista.length > MAX_LOTE) return bad(`Maximo de ${MAX_LOTE} vagas por envio`, 413);

  const agora = new Date().toISOString();
  const hoje = agora.slice(0, 10);
  const stmts = [];
  const ids = [];
  const rejeitadas = [];

  for (const v of lista) {
    const id = txt(v?.id, 64);
    const rejeita = (motivo) => rejeitadas.push({ id, motivo });

    if (!id) { rejeita("id ausente"); continue; }

    const fonte = v.fonte ?? (id.startsWith("nerdin-") ? "nerdin" : "linkedin");
    if (!FONTES.includes(fonte)) { rejeita("fonte invalida"); continue; }

    const titulo = txt(v.titulo, 300);
    if (!titulo) { rejeita("titulo ausente"); continue; }

    const link = linkSeguro(v.link);
    if (link === null) { rejeita("link invalido (so http/https)"); continue; }

    const nicho = v.nicho ?? null;
    if (nicho !== null && !NICHOS.includes(nicho)) { rejeita("nicho invalido"); continue; }

    const publicada = v.publicada_em ?? null;
    if (publicada !== null && !DATA.test(publicada)) { rejeita("publicada_em invalida"); continue; }

    const recebida = v.recebida_em ?? hoje;
    if (!DATA.test(recebida)) { rejeita("recebida_em invalida"); continue; }

    if (ids.includes(id)) { rejeita("id repetido no envio"); continue; }
    ids.push(id);
    stmts.push(
      env.DB.prepare(UPSERT).bind(
        id, fonte, titulo,
        txt(v.empresa, 200), txt(v.local, 200), link, nicho,
        txt(v.salario, 100), publicada, recebida, agora,
      ),
    );
  }

  // Conta antes de gravar (meta.changes do batch não é confiável): o que já existe
  // com título real é ignorado; "(sem título)" é completado; o resto é novo.
  let novas = 0;
  let completadas = 0;
  if (stmts.length) {
    const marcas = ids.map(() => "?").join(",");
    const { results } = await env.DB
      .prepare(`SELECT id, titulo FROM vagas WHERE id IN (${marcas})`)
      .bind(...ids)
      .all();
    const existentes = new Map(results.map((r) => [r.id, r.titulo]));
    for (const id of ids) {
      if (!existentes.has(id)) novas++;
      else if (existentes.get(id) === "(sem título)") completadas++;
    }
    await env.DB.batch(stmts);
  }

  return json({
    ok: true,
    recebidas: lista.length,
    novas,
    completadas,
    ignoradas: ids.length - novas - completadas,
    rejeitadas,
  });
}
