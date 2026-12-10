// Separa o texto de uma vaga (colado de LinkedIn, Gupy, etc.) em três seções:
// "Sobre a vaga", "Requisitos" e "Benefícios", reconhecendo os títulos pelo texto.
//
// É uma heurística: o resultado vai para as caixas de edição para o usuário CONFERIR
// antes de salvar. Módulo puro (sem DOM) para poder ser testado em Node.

// Normaliza para comparar: minúsculas, sem acento, sem enfeites nas pontas.
const normaliza = (linha) =>
  linha
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/^[^a-z0-9]+/, "")   // marcadores: "#", "*", "•", "-", emoji...
    .replace(/[^a-z0-9)]+$/, "")  // ":" e enfeites no fim
    .replace(/\s+/g, " ");

// Cada regra: tipo da seção + se o título é "o próprio nome da seção" (então é descartado)
// ou um título com conteúdo próprio (então é mantido como 1ª linha da seção).
const REGRAS = [
  { tipo: "beneficios", descarta: true,  re: /^(beneficios|benefits)$/ },
  { tipo: "beneficios", descarta: true,  re: /^(nossos beneficios|o que oferecemos|o que voce recebe|perks|vantagens|what we offer|our benefits|how we (do )?make your work\b.*)$/ },
  { tipo: "requisitos", descarta: true,  re: /^(requisitos( e (qualificacoes|conhecimentos|habilidades|experiencias?))?|qualificacoes|requirements|qualifications|o que buscamos|o que esperamos de voce|o que voce precisa ter|what we(.re| are) looking for|what you(.ll| will)? need|what you bring|who you are)$/ },
  { tipo: "requisitos", descarta: false, re: /^(pre-?requisitos|requisitos (obrigatorios|desejaveis)|diferenciais?|nice to have)$/ },
  { tipo: "sobre",      descarta: true,  re: /^(sobre (a )?(vaga|oportunidade|posicao)|descricao( da vaga)?|about (the )?(job|role|position)|resumo da vaga)$/ },
  { tipo: "sobre",      descarta: false, re: /^(responsabilidades|atribuicoes|atividades|o que voce vai fazer|principais atividades|responsibilities|what you(.ll| will) do|your role|key responsibilities)$/ },
];

const MAX_TITULO = 60; // frase longa começando com "Requisitos..." não é título

function classifica(linha) {
  const t = linha.trim();
  if (!t || t.length > MAX_TITULO) return null;
  const n = normaliza(t);
  return REGRAS.find((r) => r.re.test(n)) ?? null;
}

/**
 * @param {string} texto
 * @returns {{sobre: string, requisitos: string, beneficios: string, achou: boolean}}
 *   achou = true se algum título de Requisitos/Benefícios (ou de seção) foi reconhecido.
 */
export function separarSecoes(texto) {
  const secoes = { sobre: [], requisitos: [], beneficios: [] };
  let atual = "sobre"; // o que vem antes de qualquer título é "Sobre a vaga"
  let achou = false;

  for (const linha of String(texto ?? "").replace(/\r\n?/g, "\n").split("\n")) {
    const regra = classifica(linha);
    if (regra) {
      atual = regra.tipo;
      achou = true;
      if (!regra.descarta) secoes[atual].push(linha.trim());
      continue;
    }
    secoes[atual].push(linha);
  }

  const junta = (linhas) =>
    linhas.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return {
    sobre: junta(secoes.sobre),
    requisitos: junta(secoes.requisitos),
    beneficios: junta(secoes.beneficios),
    achou,
  };
}
