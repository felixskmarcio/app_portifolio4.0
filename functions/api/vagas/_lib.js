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
