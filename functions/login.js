// GET /login — página pública de login (usuário + senha).
// Se já tiver sessão válida, manda direto pro dashboard.
import { leCookie, verificaSessao } from "./_auth.js";

export async function onRequestGet({ request, env }) {
  const payload = await verificaSessao(leCookie(request), env.SESSION_SECRET);
  if (payload) {
    return Response.redirect(new URL("/vagas/", request.url).toString(), 302);
  }
  return new Response(HTML, {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });
}

const HTML = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex, nofollow" />
<meta name="color-scheme" content="light" />
<title>Entrar — Vagas</title>
<style>
  :root { --bg:#fdf6e3; --surface:#eee8d5; --ink:#073642; --ink2:#385c62; --line:#073642; --action:#bf4210; --focus:#073642; }
  * { box-sizing: border-box; }
  body { margin:0; min-height:100dvh; display:grid; place-items:center; background:var(--bg); color:var(--ink);
         font-family: system-ui, "Helvetica Neue", Arial, sans-serif; padding:1rem; }
  .card { width:100%; max-width:22rem; background:var(--surface); border:2px solid var(--line);
          box-shadow:4px 4px 0 var(--ink); padding:1.75rem; }
  h1 { margin:0 0 0.25rem; font-size:1.4rem; font-family: ui-monospace, Menlo, Consolas, monospace; }
  p.sub { margin:0 0 1.5rem; color:var(--ink2); font-size:0.9rem; }
  label { display:block; font-size:0.8rem; font-weight:600; color:var(--ink2); margin-bottom:0.3rem; }
  input { width:100%; font:inherit; font-size:max(1rem,1em); padding:0.7rem; min-height:48px;
          border:1px solid var(--line); background:var(--bg); color:var(--ink); margin-bottom:1rem; }
  input:focus-visible { outline:3px solid var(--focus); outline-offset:2px; }
  button { width:100%; font:inherit; font-weight:700; padding:0.8rem; min-height:48px; cursor:pointer;
           border:1px solid var(--action); background:var(--action); color:var(--bg); }
  button:disabled { opacity:0.6; cursor:progress; }
  .erro { color:var(--action); font-size:0.9rem; min-height:1.2em; margin-top:0.25rem; }
</style>
</head>
<body>
  <form class="card" id="f" novalidate>
    <h1>Vagas</h1>
    <p class="sub">Painel privado — faça login para continuar.</p>
    <label for="email">E-mail</label>
    <input id="email" name="email" type="email" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" required />
    <label for="senha">Senha</label>
    <input id="senha" name="senha" type="password" autocomplete="current-password" required />
    <button type="submit" id="b">Entrar</button>
    <p class="erro" id="e" role="alert" aria-live="assertive"></p>
  </form>
  <script>
    const f = document.getElementById("f"), b = document.getElementById("b"), e = document.getElementById("e");
    f.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      e.textContent = ""; b.disabled = true; b.textContent = "Entrando…";
      try {
        const r = await fetch("/api/auth/login", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: f.email.value.trim(), senha: f.senha.value }),
        });
        if (r.ok) { location.href = "/vagas/"; return; }
        const j = await r.json().catch(() => ({}));
        e.textContent = j.error || "E-mail ou senha incorretos.";
      } catch { e.textContent = "Falha de conexão."; }
      b.disabled = false; b.textContent = "Entrar";
    });
  </script>
</body>
</html>`;
