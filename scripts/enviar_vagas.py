#!/usr/bin/env python3
"""Leva as vagas do digest para o dashboard /vagas — com a descrição completa.

Roda DEPOIS do daily_digest.py, no mesmo diretório dele
(/root/projetos/linkedin-jobs-scraper). Só biblioteca padrão.

Passo 1 (sempre)  Envia as vagas que o digest mandou hoje/ontem
                  (data/sent_jobs.json + JSONs do scrape) para POST /api/ingest/vagas.
Passo 2 (OPCIONAL, desligado por padrão)
                  Pergunta ao dashboard quais vagas do LinkedIn ainda estão SEM
                  descrição, busca cada uma na página pública de detalhe do LinkedIn
                  e envia título/empresa/local/descrição.

                  ⚠ Em 2026-12-10 o LinkedIn respondeu HTTP 429 (página de bloqueio fixa) a
                  essa página de detalhe, tanto deste servidor quanto de outro IP — não é
                  excesso de requisições. Por isso o passo 2 NÃO roda por padrão; o cron
                  usa só o passo 1. As descrições entram à mão, pelo modal do dashboard.
                  O passo 2 fica aqui para o caso de o bloqueio mudar (ou para a Nerdin).

Uso:
  python3 enviar_vagas.py                              # só o passo 1 (é o que o cron roda)
  python3 enviar_vagas.py --descricoes                 # passos 1 e 2 (até VAGAS_DESC_MAX, padrão 25)
  python3 enviar_vagas.py --so-descricoes --max 200    # só o passo 2
  python3 enviar_vagas.py --debug-id 4500439071        # testa a busca de UMA vaga (salva o HTML)

Token: variável VAGAS_INGEST_TOKEN ou linha VAGAS_INGEST_TOKEN=... no .env.digest.
Nunca imprime o token. Idempotente: pode rodar de novo sem duplicar nem mexer em status/notas.

Cuidado com o LinkedIn: o passo 2 espera 3–6 s entre vagas e PARA no primeiro HTTP 429
(bloqueio por excesso de requisições). Não aumente --max sem necessidade.
"""
import argparse
import json
import os
import random
import re
import sys
import time
import urllib.error
import urllib.request
from datetime import date, timedelta
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA_DIRS = [Path("/root/linkedin-jobs-scraper/data"), ROOT / "data"]  # 1a = mais nova
NICHOS = ["web_dev", "frontend", "vibecode", "pentest"]
URL = os.environ.get("VAGAS_INGEST_URL", "https://portfolio4.felixbr.org/api/ingest/vagas")
JANELA_DIAS = int(os.environ.get("VAGAS_JANELA_DIAS", "1"))  # hoje + ontem
DESC_MAX_PADRAO = int(os.environ.get("VAGAS_DESC_MAX", "25"))
LOTE = 50
LINKEDIN = "https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/{}"
UA_NAVEGADOR = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/124.0 Safari/537.36"
)
SEM_TITULO = "(sem título)"


# --------------------------------------------------------------------------
# Token + HTTP para o dashboard
# --------------------------------------------------------------------------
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


def chamar(token, metodo, url, payload=None):
    dados = None if payload is None else json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=dados,
        method=metodo,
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


# --------------------------------------------------------------------------
# Passo 1 — vagas que o digest acabou de mandar
# --------------------------------------------------------------------------
def passo_digest(token):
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

    print(f"[digest] {len(recentes)} enviadas desde {corte}; {len(vagas)} com detalhes; "
          f"{sem_detalhe} sem detalhes (puladas)")
    if not vagas:
        return

    tot = {"novas": 0, "completadas": 0, "descricoes": 0, "ignoradas": 0}
    rejeitadas = []
    for i in range(0, len(vagas), LOTE):
        resp = chamar(token, "POST", URL, {"vagas": vagas[i:i + LOTE]})
        for k in tot:
            tot[k] += resp.get(k, 0)
        rejeitadas += resp.get("rejeitadas", [])
    print(f"[digest] OK: {tot['novas']} novas; {tot['completadas']} completadas; "
          f"{tot['ignoradas']} já existiam; {len(rejeitadas)} rejeitadas")
    for r in rejeitadas:
        print(f"  rejeitada {r.get('id')}: {r.get('motivo')}", file=sys.stderr)


# --------------------------------------------------------------------------
# Passo 2 — descrição completa a partir da página pública do LinkedIn
# --------------------------------------------------------------------------
VOID = {"br", "img", "hr", "input", "meta", "link", "wbr", "source", "area", "col", "embed"}
BLOCOS = {"p", "div", "ul", "ol", "section", "h1", "h2", "h3", "h4", "h5", "h6"}


class Detalhe(HTMLParser):
    """Extrai título, empresa, local e descrição do HTML de /jobPosting/<id>.

    A descrição é convertida em texto puro (br/p/li viram quebras de linha).
    Os seletores seguem as classes do LinkedIn; se mudarem, use --debug-id e ajuste aqui.
    """

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.campos = {k: [] for k in ("titulo", "empresa", "local", "descricao")}
        self.alvo = None
        self.prof = 0
        self.feitos = set()

    def _escolhe_alvo(self, classe):
        if "show-more-less-html__markup" in classe and "descricao" not in self.feitos:
            return "descricao"
        if ("top-card-layout__title" in classe or "topcard__title" in classe) and "titulo" not in self.feitos:
            return "titulo"
        if "topcard__org-name-link" in classe and "empresa" not in self.feitos:
            return "empresa"
        if "topcard__flavor--bullet" in classe and "local" not in self.feitos:
            return "local"
        return None

    def handle_starttag(self, tag, attrs):
        if self.alvo is None:
            alvo = self._escolhe_alvo(dict(attrs).get("class") or "")
            if alvo:
                self.alvo, self.prof = alvo, (0 if tag in VOID else 1)
                self.feitos.add(alvo)
            return
        if tag == "br":
            self.campos[self.alvo].append("\n")
        elif tag in BLOCOS:
            self.campos[self.alvo].append("\n")
        elif tag == "li":
            self.campos[self.alvo].append("\n• ")
        if tag not in VOID:
            self.prof += 1

    def handle_endtag(self, tag):
        if self.alvo is None or tag in VOID:
            return
        if tag in BLOCOS:  # "li" não quebra ao fechar: o próximo já abre com "\n• "
            self.campos[self.alvo].append("\n")
        self.prof -= 1
        if self.prof <= 0:
            self.alvo = None

    def handle_data(self, data):
        if self.alvo:
            self.campos[self.alvo].append(data)

    def resultado(self):
        out = {}
        for k, partes in self.campos.items():
            t = "".join(partes).replace("\xa0", " ")
            t = re.sub(r"[ \t]+", " ", t)
            t = re.sub(r" ?\n ?", "\n", t)
            t = re.sub(r"\n{3,}", "\n\n", t).strip()
            if k != "descricao":
                t = " ".join(t.split())
            out[k] = t or None
        return out


def buscar_html(vid):
    req = urllib.request.Request(
        LINKEDIN.format(vid),
        headers={"User-Agent": UA_NAVEGADOR, "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8"},
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, ""
    except urllib.error.URLError:
        return 0, ""


def passo_descricoes(token, maximo):
    resp = chamar(token, "GET", f"{URL}?faltando=descricao&limite={maximo}")
    fila = resp.get("vagas", [])
    print(f"[descrição] {len(fila)} vagas do LinkedIn sem descrição (limite {maximo})")
    pendentes, enviadas, indisponiveis, falhas = [], 0, 0, 0

    def descarrega():
        nonlocal enviadas, pendentes
        if pendentes:
            chamar(token, "POST", URL, {"vagas": pendentes})
            enviadas += len(pendentes)
            pendentes = []

    for i, v in enumerate(fila):
        if i:
            time.sleep(random.uniform(3, 6))
        status, html = buscar_html(v["id"])

        if status == 429:
            print("[descrição] LinkedIn respondeu 429 (limite de requisições): parando por hoje.",
                  file=sys.stderr)
            break
        if status in (404, 410):
            # Vaga removida/encerrada: marca para não tentar de novo todo dia.
            pendentes.append({
                "id": v["id"], "titulo": v.get("titulo") or SEM_TITULO, "link": v.get("link") or "",
                "descricao": f"(Descrição indisponível: a vaga foi removida ou encerrada no LinkedIn. "
                             f"Consultado em {date.today().isoformat()}.)",
            })
            indisponiveis += 1
        elif status == 200:
            p = Detalhe()
            p.feed(html)
            r = p.resultado()
            if not r["descricao"]:
                print(f"  {v['id']}: HTML sem descrição reconhecível (estrutura mudou? use --debug-id)",
                      file=sys.stderr)
                falhas += 1
                continue
            pendentes.append({
                "id": v["id"],
                "titulo": r["titulo"] or v.get("titulo") or SEM_TITULO,
                "empresa": r["empresa"],
                "local": r["local"],
                "link": v.get("link") or "",
                "descricao": r["descricao"],
            })
        else:
            print(f"  {v['id']}: HTTP {status} do LinkedIn, pulando", file=sys.stderr)
            falhas += 1
            continue

        if len(pendentes) >= 10:
            descarrega()
    descarrega()
    print(f"[descrição] OK: {enviadas} enviadas ({indisponiveis} indisponíveis); {falhas} falhas")


def debug_html(vid):
    status, html = buscar_html(vid)
    arq = ROOT / f"debug-{vid}.html"
    arq.write_text(html, encoding="utf-8")
    print(f"HTTP {status}; {len(html)} bytes salvos em {arq}")
    if status == 200:
        p = Detalhe()
        p.feed(html)
        r = p.resultado()
        print({k: (v[:80] + "…" if v and len(v) > 80 else v) for k, v in r.items()})


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--descricoes", action="store_true", help="roda também o passo 2 (LinkedIn)")
    ap.add_argument("--so-descricoes", action="store_true", help="só o passo 2")
    ap.add_argument("--max", type=int, default=DESC_MAX_PADRAO, help="máx. de descrições por execução")
    ap.add_argument("--debug-id", help="salva o HTML cru da vaga e mostra o que o parser extraiu")
    a = ap.parse_args()

    if a.debug_id:
        debug_html(a.debug_id)
        return 0

    token = ler_token()
    if not token:
        print("FATAL: defina VAGAS_INGEST_TOKEN (ambiente ou .env.digest)", file=sys.stderr)
        return 1
    if not a.so_descricoes:
        passo_digest(token)
    if a.descricoes or a.so_descricoes:
        passo_descricoes(token, max(1, min(a.max, 200)))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:  # nunca derruba o cron do digest
        print(f"ERRO: {e}", file=sys.stderr)
        sys.exit(1)
