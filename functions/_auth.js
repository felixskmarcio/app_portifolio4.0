// Núcleo de autenticação própria (login/senha no D1).
// Usado pelas Functions E pelo scripts/hash-password.mjs (Node) — mesmo código,
// mesmo hash. Prefixo "_" => não vira rota.
import { SignJWT, jwtVerify } from "jose";

const enc = new TextEncoder();
const ITERACOES = 100_000; // PBKDF2-SHA256
export const COOKIE = "sess";

const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

// Comparação em tempo constante (evita timing attack).
export function iguaisSeguro(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

async function derivar(senha, salt) {
  const key = await crypto.subtle.importKey("raw", enc.encode(senha), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: ITERACOES, hash: "SHA-256" },
    key,
    256,
  );
  return b64(bits);
}

// Gera "pbkdf2$<iter>$<salt_b64>$<hash_b64>"
export async function hashSenha(senha) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derivar(senha, salt);
  return `pbkdf2$${ITERACOES}$${b64(salt)}$${hash}`;
}

export async function verificaSenha(senha, armazenado) {
  const partes = String(armazenado ?? "").split("$");
  if (partes.length !== 4 || partes[0] !== "pbkdf2") return false;
  const iter = parseInt(partes[1], 10);
  const salt = unb64(partes[2]);
  const key = await crypto.subtle.importKey("raw", enc.encode(senha), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: iter, hash: "SHA-256" },
    key,
    256,
  );
  return iguaisSeguro(b64(bits), partes[3]);
}

// --- Sessão (JWT HS256 assinado com SESSION_SECRET) ---
export async function criaSessao(email, secret, horas = 24) {
  return new SignJWT({ sub: email })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${horas}h`)
    .sign(enc.encode(secret));
}

export async function verificaSessao(token, secret) {
  if (!token || !secret) return null;
  try {
    const { payload } = await jwtVerify(token, enc.encode(secret));
    return payload;
  } catch {
    return null;
  }
}

// --- Cookie ---
export function cookieSessao(token, horas = 24) {
  return `${COOKIE}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${horas * 3600}`;
}
export const cookieLimpo = () =>
  `${COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`;

export function leCookie(request) {
  const m = (request.headers.get("Cookie") || "").match(/(?:^|;\s*)sess=([^;]+)/);
  return m ? m[1] : null;
}

// Usado pelos middlewares: bypass local + checagem de sessão.
export async function sessaoValida(request, env) {
  const host = new URL(request.url).hostname;
  if (env.DEV_BYPASS_ACCESS && (host === "127.0.0.1" || host === "localhost")) {
    return true;
  }
  return !!(await verificaSessao(leCookie(request), env.SESSION_SECRET));
}
