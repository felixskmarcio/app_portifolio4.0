// Protege a PÁGINA /vagas (inclusive o HTML estático).
// Middleware do Pages roda na frente dos assets estáticos.
// Sem sessão -> redireciona pro /login.
import { sessaoValida } from "../_auth.js";

export async function onRequest({ request, env, next }) {
  if (await sessaoValida(request, env)) return next();
  return Response.redirect(new URL("/login", request.url).toString(), 302);
}
