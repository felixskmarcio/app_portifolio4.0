// GET /api/vagas/stats — indicadores do dashboard.
// Rota estatica: resolvida antes de [id].js (static > dynamic no Pages Functions).
import { json, RESPOSTAS } from "./_lib.js";

export async function onRequestGet({ env }) {
  const inList = RESPOSTAS.map(() => "?").join(", ");

  const [
    totais,
    funil,
    porNicho,
    porFonte,
    topEmpresas,
    porSemana,
    inscritas,
    respostas,
    tempo,
  ] = await env.DB.batch([
    env.DB.prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN recebida_em >= date('now','-7 days')  THEN 1 ELSE 0 END) AS d7,
              SUM(CASE WHEN recebida_em >= date('now','-30 days') THEN 1 ELSE 0 END) AS d30
         FROM vagas`,
    ),
    env.DB.prepare(`SELECT status, COUNT(*) AS n FROM vagas GROUP BY status`),
    env.DB.prepare(
      `SELECT COALESCE(nicho,'(sem nicho)') AS nicho, COUNT(*) AS n
         FROM vagas GROUP BY nicho ORDER BY n DESC`,
    ),
    env.DB.prepare(
      `SELECT fonte, COUNT(*) AS n FROM vagas GROUP BY fonte ORDER BY n DESC`,
    ),
    env.DB.prepare(
      `SELECT empresa, COUNT(*) AS n FROM vagas
         WHERE empresa IS NOT NULL AND empresa <> ''
         GROUP BY empresa ORDER BY n DESC LIMIT 10`,
    ),
    env.DB.prepare(
      `SELECT strftime('%Y-%W', recebida_em) AS semana,
              COALESCE(nicho,'(sem nicho)') AS nicho, COUNT(*) AS n
         FROM vagas WHERE recebida_em IS NOT NULL
         GROUP BY semana, nicho ORDER BY semana`,
    ),
    env.DB.prepare(
      `SELECT COUNT(DISTINCT vaga_id) AS n FROM eventos WHERE para = 'inscrito'`,
    ),
    env.DB
      .prepare(
        `SELECT COUNT(DISTINCT vaga_id) AS n FROM eventos WHERE para IN (${inList})`,
      )
      .bind(...RESPOSTAS),
    // Tempo medio (dias) entre o 1o evento 'inscrito' e a 1a resposta seguinte.
    env.DB
      .prepare(
        `SELECT AVG(julianday(r.em) - julianday(i.em)) AS dias
           FROM (SELECT vaga_id, MIN(em) AS em FROM eventos
                  WHERE para = 'inscrito' GROUP BY vaga_id) i
           JOIN (SELECT vaga_id, MIN(em) AS em FROM eventos
                  WHERE para IN (${inList}) GROUP BY vaga_id) r
             ON r.vaga_id = i.vaga_id AND r.em >= i.em`,
      )
      .bind(...RESPOSTAS),
  ]);

  const total = totais.results[0]?.total ?? 0;
  const nInscritas = inscritas.results[0]?.n ?? 0;
  const nRespostas = respostas.results[0]?.n ?? 0;
  const diasResposta = tempo.results[0]?.dias ?? null;

  return json({
    total,
    recebidas7: totais.results[0]?.d7 ?? 0,
    recebidas30: totais.results[0]?.d30 ?? 0,
    inscritas: nInscritas,
    respostas: nRespostas,
    taxaInscricao: total ? nInscritas / total : 0,
    taxaResposta: nInscritas ? nRespostas / nInscritas : 0,
    tempoResposta: diasResposta == null ? null : Math.round(diasResposta * 10) / 10,
    funil: funil.results,
    porNicho: porNicho.results,
    porFonte: porFonte.results,
    topEmpresas: topEmpresas.results,
    porSemana: porSemana.results,
  });
}
