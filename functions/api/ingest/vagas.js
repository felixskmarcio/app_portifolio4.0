// /api/ingest/vagas — canal do servidor (digest) para o dashboard.
//
//  POST  recebe vagas e as cadastra/completa.
//  GET   ?faltando=descricao&limite=N  lista vagas do LinkedIn ainda sem descricao.
//
// Fica FORA de /api/vagas/* de propósito: aquela API exige cookie de sessão (humano).
// Aqui a autenticação é um token Bearer (secret INGEST_TOKEN do Pages) — o dashboard
// não ganha nenhum bypass e o token só consegue ESTAS operações.
//
// POST body: { "vagas": [{ id, titulo, empresa?, local?, link?, nicho?, salario?,
//                          publicada_em?, recebida_em?, fonte?, descricao? }] }  (máx. MAX_LOTE)
//
// Idempotente e conservador — NUNCA mexe em status/notas/recebida_em:
//  - vaga nova            -> insere
//  - vaga "(sem título)"  -> completa título/empresa/local/etc.
//  - descricao ausente    -> preenche (nunca sobrescreve uma descrição existente)
//  - o resto              -> ignora
import { iguaisSeguro } from "../../_auth.js";
import { json, bad } from "../vagas/_lib.js";

const FONTES = ["linkedin", "nerdin"];
const NICHOS = ["frontend", "web_dev", "pentest", "vibecode"];
const MAX_LOTE = 100;
const MAX_BYTES = 1_500_000; // 100 descrições de ~15 KB cabem com folga
const MAX_DESCRICAO = 20_000;
const SEM_TITULO = "(sem título)";
const DATA = /^\d{4}-\d{2}-\d{2}$/;

// Texto de uma linha só, com limite de tamanho. Vazio -> null.
const txt = (v, max) => {
  if (v === null || v === undefined) return null;
  const s = String(v).replace(/\s+/g, " ").trim().slice(0, max);
  return s || null;
};

// Descrição: texto puro que PRESERVA as quebras de linha (o front mostra com
// white-space: pre-wrap e textContent, nunca como HTML).
const descricaoTxt = (v) => {
  if (v === null || v === undefined) return null;
  const s = String(v)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MAX_DESCRICAO);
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

function naoAutorizado(request, env) {
  if (!env.INGEST_TOKEN) return bad("Ingestao nao configurada", 503);
  const m = (request.headers.get("Authorization") || "").match(/^Bearer (.+)$/);
  if (!m || !iguaisSeguro(m[1], env.INGEST_TOKEN)) {
    return new Response("Unauthorized", { status: 401 });
  }
  return null;
}

// Em vaga já completa só a descrição pode ser preenchida (COALESCE nunca sobrescreve).
// Em vaga "(sem título)" os demais campos também são completados.
const UPSERT = `
INSERT INTO vagas
  (id, fonte, titulo, empresa, local, link, nicho, salario, publicada_em, recebida_em, status, atualizada_em, descricao)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'recebida', ?, ?)
ON CONFLICT(id) DO UPDATE SET
  empresa      = CASE WHEN vagas.titulo = '${SEM_TITULO}' THEN COALESCE(excluded.empresa, vagas.empresa) ELSE vagas.empresa END,
  local        = CASE WHEN vagas.titulo = '${SEM_TITULO}' THEN COALESCE(excluded.local, vagas.local) ELSE vagas.local END,
  link         = CASE WHEN vagas.titulo = '${SEM_TITULO}' AND excluded.link <> '' THEN excluded.link ELSE vagas.link END,
  nicho        = CASE WHEN vagas.titulo = '${SEM_TITULO}' THEN COALESCE(excluded.nicho, vagas.nicho) ELSE vagas.nicho END,
  salario      = CASE WHEN vagas.titulo = '${SEM_TITULO}' THEN COALESCE(excluded.salario, vagas.salario) ELSE vagas.salario END,
  publicada_em = CASE WHEN vagas.titulo = '${SEM_TITULO}' THEN COALESCE(excluded.publicada_em, vagas.publicada_em) ELSE vagas.publicada_em END,
  descricao    = COALESCE(NULLIF(vagas.descricao, ''), excluded.descricao),
  titulo       = CASE WHEN vagas.titulo = '${SEM_TITULO}' THEN excluded.titulo ELSE vagas.titulo END`;

// GET /api/ingest/vagas?faltando=descricao&limite=30
export async function onRequestGet({ request, env }) {
  const negado = naoAutorizado(request, env);
  if (negado) return negado;

  const p = new URL(request.url).searchParams;
  if (p.get("faltando") !== "descricao") return bad("Use ?faltando=descricao");
  const limite = Math.min(200, Math.max(1, parseInt(p.get("limite") ?? "30", 10) || 30));

  const { results } = await env.DB
    .prepare(
      `SELECT id, titulo, link FROM vagas
        WHERE fonte = 'linkedin' AND (descricao IS NULL OR descricao = '')
        ORDER BY recebida_em DESC, id DESC LIMIT ?`,
    )
    .bind(limite)
    .all();
  return json({ vagas: results });
}

export async function onRequestPost({ request, env }) {
  const negado = naoAutorizado(request, env);
  if (negado) return negado;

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
  const trazDescricao = new Set();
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

    const descricao = descricaoTxt(v.descricao);
    ids.push(id);
    if (descricao) trazDescricao.add(id);
    stmts.push(
      env.DB.prepare(UPSERT).bind(
        id, fonte, titulo,
        txt(v.empresa, 200), txt(v.local, 200), link, nicho,
        txt(v.salario, 100), publicada, recebida, agora, descricao,
      ),
    );
  }

  // Conta antes de gravar (meta.changes do batch não é confiável).
  let novas = 0;
  let completadas = 0;
  let descricoes = 0;
  let ignoradas = 0;
  if (stmts.length) {
    const marcas = ids.map(() => "?").join(",");
    const { results } = await env.DB
      .prepare(
        `SELECT id, titulo, (descricao IS NOT NULL AND descricao <> '') AS tem
           FROM vagas WHERE id IN (${marcas})`,
      )
      .bind(...ids)
      .all();
    const existentes = new Map(results.map((r) => [r.id, r]));

    for (const id of ids) {
      const atual = existentes.get(id);
      if (!atual) {
        novas++;
        if (trazDescricao.has(id)) descricoes++;
        continue;
      }
      const placeholder = atual.titulo === SEM_TITULO;
      const ganhaDescricao = !atual.tem && trazDescricao.has(id);
      if (placeholder) completadas++;
      if (ganhaDescricao) descricoes++;
      if (!placeholder && !ganhaDescricao) ignoradas++;
    }
    await env.DB.batch(stmts);
  }

  return json({
    ok: true,
    recebidas: lista.length,
    novas,
    completadas,
    descricoes,
    ignoradas,
    rejeitadas,
  });
}
