#!/usr/bin/env python3
"""Envia para o dashboard /vagas as vagas que o digest acabou de mandar.

Roda DEPOIS do daily_digest.py, no mesmo diretório dele
(/root/projetos/linkedin-jobs-scraper). Só biblioteca padrão.

Lê:
  - data/sent_jobs.json  -> ids enviados e a data de envio (vira recebida_em)
  - <output_dir>/<nicho>.json -> título, empresa, link... do scrape atual
Manda via POST /api/ingest/vagas com token Bearer.

Token: variável VAGAS_INGEST_TOKEN ou linha VAGAS_INGEST_TOKEN=... no .env.digest.
Nunca imprime o token.

Idempotente: pode rodar de novo sem duplicar nem mexer em status/notas.
"""
import json
import os
import sys
import time
import urllib.error
import urllib.request
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA_DIRS = [Path("/root/linkedin-jobs-scraper/data"), ROOT / "data"]  # 1a = mais nova
NICHOS = ["web_dev", "frontend", "vibecode", "pentest"]
URL = os.environ.get("VAGAS_INGEST_URL", "https://portfolio4.felixbr.org/api/ingest/vagas")
JANELA_DIAS = int(os.environ.get("VAGAS_JANELA_DIAS", "1"))  # hoje + ontem
LOTE = 50


def ler_token():
    t = os.environ.get("VAGAS_INGEST_TOKEN")
    if t:
        return t.strip()
    env = ROOT / ".env.digest"
    if env.exists():
        for linha in env.read_text(encoding="utf-8").splitlines():
            if linha.startswith("VAGAS_INGEST_TOKEN="):
                return linha.split("=", 1)[1].strip().strip("\"'")
    return None


def enviar(token, lote):
    req = urllib.request.Request(
        URL,
        data=json.dumps({"vagas": lote}, ensure_ascii=False).encode("utf-8"),
        method="POST",
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
            "User-Agent": "digest-ingest/1.0",  # o UA padrão do urllib é barrado pela Cloudflare
        },
    )
    for tentativa in (1, 2, 3):
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.loads(r.read())
        except urllib.error.HTTPError as e:
            if e.code < 500:  # 4xx não adianta repetir
                raise RuntimeError(f"HTTP {e.code}: {e.read()[:200]!r}")
        except urllib.error.URLError:
            pass
        time.sleep(3 * tentativa)
    raise RuntimeError("falha de rede/5xx após 3 tentativas")


def main():
    token = ler_token()
    if not token:
        print("FATAL: defina VAGAS_INGEST_TOKEN (ambiente ou .env.digest)", file=sys.stderr)
        return 1

    sent = json.loads((ROOT / "data" / "sent_jobs.json").read_text(encoding="utf-8"))
    corte = (date.today() - timedelta(days=JANELA_DIAS)).isoformat()
    recentes = {i: d for i, d in sent.items() if d >= corte}

    detalhes = {}
    for d in DATA_DIRS:
        for n in NICHOS:
            f = d / f"{n}.json"
            if f.exists():
                for j in json.loads(f.read_text(encoding="utf-8")):
                    detalhes.setdefault(str(j.get("id")), (n, j))

    vagas, sem_detalhe = [], 0
    for vid, dia in recentes.items():
        achou = detalhes.get(vid)
        if not achou:
            sem_detalhe += 1
            continue
        nicho, j = achou
        vagas.append({
            "id": vid,
            "titulo": j.get("title"),
            "empresa": j.get("company"),
            "local": j.get("location"),
            "link": j.get("link"),
            "nicho": nicho,
            "salario": j.get("salary"),
            "publicada_em": j.get("posted"),
            "recebida_em": dia,
        })

    print(f"{len(recentes)} enviadas desde {corte}; {len(vagas)} com detalhes; {sem_detalhe} sem detalhes (puladas)")
    if not vagas:
        return 0

    novas = completadas = ignoradas = 0
    rejeitadas = []
    for i in range(0, len(vagas), LOTE):
        resp = enviar(token, vagas[i:i + LOTE])
        novas += resp.get("novas", 0)
        completadas += resp.get("completadas", 0)
        ignoradas += resp.get("ignoradas", 0)
        rejeitadas += resp.get("rejeitadas", [])
    print(f"OK: {novas} novas; {completadas} completadas; {ignoradas} já existiam; {len(rejeitadas)} rejeitadas")
    for r in rejeitadas:
        print(f"  rejeitada {r.get('id')}: {r.get('motivo')}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:  # nunca derruba o cron do digest
        print(f"ERRO: {e}", file=sys.stderr)
        sys.exit(1)
