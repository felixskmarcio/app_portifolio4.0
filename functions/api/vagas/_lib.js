// Helpers compartilhados pelas Functions de /api/vagas.
// Arquivos com prefixo "_" nao viram rota (igual ao _middleware).

// Whitelist de status — o backend NUNCA grava status fora desta lista.
export const STATUSES = [
  "recebida",
  "interessante",
  "inscrito",
  "em_processo",
  "oferta",
  "recusado",
  "sem_resposta",
  "descartada",
];

// Eventos que contam como "resposta" da empresa (para taxa de resposta).
export const RESPOSTAS = ["em_processo", "oferta", "recusado"];

// Descrição da vaga: texto puro que PRESERVA as quebras de linha (o front mostra com
// white-space: pre-wrap e textContent, nunca como HTML). Vazio -> null.
export const MAX_DESCRICAO = 20_000;
export const descricaoTxt = (v) => {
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

export function json(data, init = {}) {
  return new Response(JSON.stringify(data), {
    status: init.status ?? 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...(init.headers ?? {}),
    },
  });
}

export const bad = (msg, status = 400) => json({ error: msg }, { status });
