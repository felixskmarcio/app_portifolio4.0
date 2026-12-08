// POST /api/auth/login — valida usuário + senha no D1 e cria a sessão.
// Público (não há middleware em /api/auth). Body: { email, senha }.
import { verificaSenha, criaSessao, cookieSessao } from "../../_auth.js";

const SESSAO_HORAS = 24;
const erro = (msg, status = 400) =>
  new Response(JSON.stringify({ error: msg }), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

export async function onRequestPost({ request, env }) {
  if (!env.SESSION_SECRET) return erro("Servidor sem SESSION_SECRET", 500);

  let body;
  try {
    body = await request.json();
  } catch {
    return erro("JSON invalido");
  }
  const email = String(body?.email ?? "").trim().toLowerCase();
  const senha = String(body?.senha ?? "");
  if (!email || !senha) return erro("Informe e-mail e senha");

  const u = await env.DB.prepare("SELECT email, senha_hash FROM usuarios WHERE email = ?")
    .bind(email)
    .first();

  // Mensagem genérica (não revela se o e-mail existe).
  const ok = u && (await verificaSenha(senha, u.senha_hash));
  if (!ok) return erro("E-mail ou senha incorretos", 401);

  const token = await criaSessao(u.email, env.SESSION_SECRET, SESSAO_HORAS);
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "set-cookie": cookieSessao(token, SESSAO_HORAS),
    },
  });
}
