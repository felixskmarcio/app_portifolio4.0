// Protege a API /api/vagas/* via sessão própria (login/senha no D1).
// Sem sessão válida -> 401. Bypass apenas em localhost com DEV_BYPASS_ACCESS.
import { sessaoValida } from "../../_auth.js";

export async function onRequest({ request, env, next }) {
  if (await sessaoValida(request, env)) return next();
  return new Response("Unauthorized", { status: 401 });
}
