// Define a senha de um usuário do dashboard: pede a senha (escondida, com
// confirmação), gera o hash PBKDF2 (mesmo algoritmo do Worker) e grava direto
// no D1 via wrangler. A senha NUNCA sai da sua máquina.
//
//   node scripts/hash-password.mjs <email>            # produção (--remote)
//   node scripts/hash-password.mjs <email> --local    # banco de desenvolvimento
//   node scripts/hash-password.mjs <email> --print    # só mostra o SQL, não executa
//
import readline from "node:readline";
import { writeFileSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { hashSenha } from "../functions/_auth.js";

const args = process.argv.slice(2);
const local = args.includes("--local");
const soImprime = args.includes("--print");
const email = (args.find((a) => !a.startsWith("--")) || "").trim().toLowerCase();

if (!email) {
  console.error("Uso: node scripts/hash-password.mjs <email> [--local] [--print]");
  process.exit(1);
}

// Lê senha + confirmação. TTY: prompt com eco escondido. Pipe/automação: lê as
// linhas da entrada (1ª = senha, 2ª = confirmação; 1 linha só pula a confirmação).
async function obterSenhas() {
  if (!process.stdin.isTTY) {
    const data = await new Promise((res) => {
      let buf = "";
      process.stdin.setEncoding("utf8");
      process.stdin.on("data", (d) => (buf += d));
      process.stdin.on("end", () => res(buf));
    });
    const linhas = data.split(/\r?\n/).filter((l) => l.length > 0);
    return [linhas[0] ?? "", linhas[1] ?? linhas[0] ?? ""];
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  let mudo = false;
  rl._writeToOutput = (s) => { if (!mudo) rl.output.write(s); };
  const perguntar = (q) =>
    new Promise((res) => {
      mudo = false;
      rl.question(q, (ans) => { rl.output.write("\n"); res(ans); });
      mudo = true; // silencia o eco das teclas após escrever o prompt
    });
  const s = await perguntar(`Senha para ${email}: `);
  const c = await perguntar("Confirme a senha: ");
  rl.close();
  return [s, c];
}

const [senha, confirma] = await obterSenhas();

if (!senha) { console.error("Senha vazia — abortado."); process.exit(1); }
if (senha !== confirma) { console.error("As senhas não conferem — abortado."); process.exit(1); }

const hash = await hashSenha(senha);
const sql =
  `INSERT INTO usuarios (email, senha_hash, criado_em) VALUES ('${email}', '${hash}', '${new Date().toISOString()}') ` +
  `ON CONFLICT(email) DO UPDATE SET senha_hash = excluded.senha_hash;`;
const alvo = local ? "--local" : "--remote";

if (soImprime) {
  console.log(`\nSQL (${alvo}):\n${sql}`);
  process.exit(0);
}

// SQL vai num arquivo temporário (evita aspas/$ no shell); wrangler lê via --file.
const tmp = join(tmpdir(), `setpw-${Date.now()}.sql`);
writeFileSync(tmp, sql, { mode: 0o600 });

console.log(`\nGravando usuário no banco (${alvo})…\n`);
try {
  const r = spawnSync(
    `npx wrangler d1 execute portfolio-vagas ${alvo} --file "${tmp}"`,
    { stdio: "inherit", shell: true },
  );
  if (r.status !== 0) {
    console.error("\n✘ wrangler falhou. Logado? Rode: npx wrangler whoami");
    process.exit(r.status || 1);
  }
  console.log(
    local
      ? "\n✅ Senha gravada no banco LOCAL."
      : "\n✅ Senha gravada em produção. Entre em https://portfolio4.felixbr.org/vagas",
  );
} finally {
  try { unlinkSync(tmp); } catch {}
}
