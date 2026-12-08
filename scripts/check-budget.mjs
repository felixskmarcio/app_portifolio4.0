// Orçamento de performance. Dois grupos independentes:
//   - site      : a página pública (index). Teto: JS ≤ 250 KB, CSS ≤ 100 KB.
//   - dashboard : a página privada /vagas (sem GSAP/Lenis). Teto provisório:
//                 JS ≤ 60 KB, CSS ≤ 30 KB — ajuste quando a página existir.
// Classificação por nome de arquivo: chunks "vagas*" são do dashboard; o resto,
// do site. Enquanto a página /vagas não existir, o grupo dashboard fica zerado.
// Mede os arquivos MINIFICADOS de dist/assets (tamanho em disco) e mostra o gzip.
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const dist = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "assets");
if (!existsSync(dist)) {
  console.error("dist/assets não existe — rode `vite build` antes.");
  process.exit(1);
}

const KB = 1024;
const budgets = {
  site:      { js: 250 * KB, css: 100 * KB },
  dashboard: { js:  60 * KB, css:  30 * KB },
};
const totals = {
  site:      { js: { raw: 0, gz: 0 }, css: { raw: 0, gz: 0 } },
  dashboard: { js: { raw: 0, gz: 0 }, css: { raw: 0, gz: 0 } },
};

const groupOf = (f) => (f.startsWith("vagas") ? "dashboard" : "site");

const perGroupFiles = { site: [], dashboard: [] };
for (const f of readdirSync(dist)) {
  const ext = f.endsWith(".js") ? "js" : f.endsWith(".css") ? "css" : null;
  if (!ext) continue;
  const buf = readFileSync(join(dist, f));
  const gz = gzipSync(buf).length;
  const group = groupOf(f);
  totals[group][ext].raw += buf.length;
  totals[group][ext].gz += gz;
  perGroupFiles[group].push(`  ${f.padEnd(34)} ${(buf.length / KB).toFixed(1).padStart(7)} KB   gzip ${(gz / KB).toFixed(1).padStart(6)} KB`);
}

let fail = false;
for (const group of ["site", "dashboard"]) {
  console.log(`\n[${group}]`);
  if (perGroupFiles[group].length === 0) {
    console.log("  (sem assets)");
    continue;
  }
  for (const line of perGroupFiles[group]) console.log(line);
  console.log("");
  for (const k of ["js", "css"]) {
    const { raw, gz } = totals[group][k];
    const ok = raw <= budgets[group][k];
    if (!ok) fail = true;
    console.log(
      `${ok ? "✔" : "✘"} ${k.toUpperCase().padEnd(3)} ${(raw / KB).toFixed(1)} KB (gzip ${(gz / KB).toFixed(1)} KB) · orçamento ${budgets[group][k] / KB} KB`,
    );
  }
}
process.exit(fail ? 1 : 0);
