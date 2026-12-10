#!/usr/bin/env python3
"""Leva as vagas do digest para o dashboard /vagas — com a descrição completa.

Roda DEPOIS do daily_digest.py, no mesmo diretório dele
(/root/projetos/linkedin-jobs-scraper). Só biblioteca padrão.

Passo 1 (sempre)  Envia as vagas que o digest mandou hoje/ontem
                  (data/sent_jobs.json + JSONs do scrape) para POST /api/ingest/vagas.
Passo 2 (descrição)  Pergunta ao dashboard quais vagas (com link) ainda estão SEM texto, abre o
                  LINK da vaga (a página pública no LinkedIn ou na Nerdin) e envia
                  Sobre a vaga / Requisitos / Benefícios. O dashboard separa o texto corrido
                  do LinkedIn nas três seções pelos títulos; a Nerdin já traz as três abas.

                  NÃO usa o endpoint de API /jobs-guest/.../jobPosting: ele devolve HTTP 429
                  (bloqueio fixo) a clientes automatizados. A página pública da vaga responde 200.

Uso:
  python3 enviar_vagas.py                         # passos 1 e 2 (até VAGAS_DESC_MAX, padrão 25)
  python3 enviar_vagas.py --sem-descricoes        # só o passo 1
  python3 enviar_vagas.py --so-descricoes --max 200   # só o passo 2, em massa
  python3 enviar_vagas.py --debug-link URL        # testa UMA vaga: salva o HTML e mostra o que extraiu

Token: variável VAGAS_INGEST_TOKEN ou linha VAGAS_INGEST_TOKEN=... no .env.digest.
Nunca imprime o token. Idempotente: pode rodar de novo sem duplicar, sem sobrescrever texto
que já existe e sem mexer em status/notas.

Boa educação com os sites: o passo 2 espera 3–6 s entre vagas e PARA no primeiro HTTP 429/999
(bloqueio). Não aumente --max sem necessidade.
"""
import argparse
import json
import os
import random
import re
import sys
import time
import urllib.error
import urllib.parse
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
# Passo 2 — descrição a partir do LINK da vaga (LinkedIn ou Nerdin)
# --------------------------------------------------------------------------
VOID = {"br", "img", "hr", "input", "meta", "link", "wbr", "source", "area", "col", "embed"}
BLOCOS = {"p", "div", "ul", "ol", "section", "h1", "h2", "h3", "h4", "h5", "h6"}
# "p" só quebra linha ao FECHAR: <p>a</p><p>b</p> vira "a\nb", sem linha em branco entre itens.
ABRE_COM_QUEBRA = BLOCOS - {"p"}


# campo -> trechos de nome de classe que identificam o elemento (o 1º que aparecer vale).
SELETORES_LINKEDIN = {
    "descricao": ("show-more-less-html__markup",),
    "titulo": ("top-card-layout__title", "topcard__title"),
    "empresa": ("topcard__org-name-link",),
    "local": ("topcard__flavor--bullet",),
}
SELETORES_NERDIN = {"descricao": ("vaga-tab-conteudo",)}  # aplicado dentro de cada aba


class Detalhe(HTMLParser):
    """Extrai campos de um HTML pelos nomes de classe e os converte em texto puro
    (br/p/li viram quebras de linha). Se o site mudar as classes, use --debug-link e
    ajuste os SELETORES_* acima.
    """

    def __init__(self, seletores=SELETORES_LINKEDIN):
        super().__init__(convert_charrefs=True)
        self.seletores = seletores
        self.campos = {k: [] for k in seletores}
        self.alvo = None
        self.prof = 0
        self.feitos = set()

    def _escolhe_alvo(self, classe):
        for campo, nomes in self.seletores.items():
            if campo not in self.feitos and any(n in classe for n in nomes):
                return campo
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
        elif tag in ABRE_COM_QUEBRA:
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


def buscar_html(url):
    req = urllib.request.Request(
        url,
        headers={"User-Agent": UA_NAVEGADOR, "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8"},
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, ""
    except urllib.error.URLError:
        return 0, ""


def _vazio(t):
    return (not t) or t.strip(" .").lower() in ("não informado", "nao informado")


def extrair_nerdin(html):
    """Nerdin: a página tem três abas (#sobre-pane, #requisitos-pane, #beneficios-pane)."""
    inicios = sorted(
        (i, nome) for nome in ("sobre", "requisitos", "beneficios")
        if (i := html.find(f'id="{nome}-pane"')) >= 0
    )
    textos = {}
    for n, (ini, nome) in enumerate(inicios):
        fim = inicios[n + 1][0] if n + 1 < len(inicios) else ini + 8000
        p = Detalhe(SELETORES_NERDIN)
        p.feed(html[ini:fim])
        t = p.resultado()["descricao"]
        textos[nome] = None if _vazio(t) else t
    return {
        "descricao": textos.get("sobre"),
        "requisitos": textos.get("requisitos"),
        "beneficios": textos.get("beneficios"),
    }


def extrair(link):
    """Abre o link da vaga e extrai os textos. -> (status HTTP, dict ou None).
    status -1 = domínio não suportado (só LinkedIn e Nerdin)."""
    host = urllib.parse.urlparse(link).hostname or ""
    nerdin = host.endswith("nerdin.com.br")
    if not (nerdin or host.endswith("linkedin.com")):
        return -1, None
    status, html = buscar_html(link)
    if status != 200:
        return status, None
    if nerdin:
        return 200, extrair_nerdin(html)
    p = Detalhe()
    p.feed(html)
    r = p.resultado()
    return 200, {k: r[k] for k in ("titulo", "empresa", "local", "descricao")}


def passo_descricoes(token, maximo, fonte=None):
    consulta = f"{URL}?faltando=descricao&limite={maximo}" + (f"&fonte={fonte}" if fonte else "")
    resp = chamar(token, "GET", consulta)
    fila = resp.get("vagas", [])
    print(f"[descrição] {len(fila)} vagas com link e sem texto (limite {maximo}"
          + (f", fonte {fonte}" if fonte else "") + ")")
    pendentes, enviadas, indisponiveis, falhas = [], 0, 0, 0
    bloqueados = set()  # hosts que responderam 429/999: pula só eles, segue com os outros
    ja_pediu = False

    def descarrega():
        nonlocal enviadas, pendentes
        if pendentes:
            chamar(token, "POST", URL, {"vagas": pendentes})
            enviadas += len(pendentes)
            pendentes = []

    for v in fila:
        host = urllib.parse.urlparse(v["link"]).hostname or ""
        if host in bloqueados:
            falhas += 1
            continue
        if ja_pediu:  # pausa só entre pedidos de verdade
            time.sleep(random.uniform(3, 6))
        ja_pediu = True
        status, d = extrair(v["link"])

        if status in (429, 999):
            print(f"[descrição] {host} respondeu {status} (bloqueio): pulando este site por hoje.",
                  file=sys.stderr)
            bloqueados.add(host)
            falhas += 1
            continue
        if status == -1:
            falhas += 1
            continue
        if status in (404, 410):
            # Vaga removida/encerrada: marca para não tentar de novo todo dia.
            pendentes.append({
                "id": v["id"], "titulo": v.get("titulo") or SEM_TITULO, "link": v.get("link") or "",
                "descricao": f"(Descrição indisponível: a vaga foi removida ou encerrada no site de origem. "
                             f"Consultado em {date.today().isoformat()}.)",
            })
            indisponiveis += 1
        elif status == 200:
            if not any(d.get(k) for k in ("descricao", "requisitos", "beneficios")):
                print(f"  {v['id']}: página sem texto reconhecível (estrutura mudou? use --debug-link)",
                      file=sys.stderr)
                falhas += 1
                continue
            pendentes.append({
                "id": v["id"],
                "titulo": d.get("titulo") or v.get("titulo") or SEM_TITULO,
                "empresa": d.get("empresa"),
                "local": d.get("local"),
                "link": v.get("link") or "",
                "descricao": d.get("descricao"),
                "requisitos": d.get("requisitos"),
                "beneficios": d.get("beneficios"),
            })
        else:
            print(f"  {v['id']}: HTTP {status}, pulando", file=sys.stderr)
            falhas += 1
            continue

        if len(pendentes) >= 10:
            descarrega()
    descarrega()
    print(f"[descrição] OK: {enviadas} enviadas ({indisponiveis} indisponíveis); {falhas} falhas")


def debug_link(link):
    status, html = buscar_html(link)
    arq = ROOT / "debug-vaga.html"
    arq.write_text(html, encoding="utf-8")
    print(f"HTTP {status}; {len(html)} bytes salvos em {arq}")
    status, d = extrair(link)
    if d:
        for k, v in d.items():
            print(f"  {k}: {len(v)} chars | {v[:90]!r}…" if v else f"  {k}: (vazio)")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--sem-descricoes", action="store_true", help="só o passo 1 (não busca descrições)")
    ap.add_argument("--so-descricoes", action="store_true", help="só o passo 2")
    ap.add_argument("--max", type=int, default=DESC_MAX_PADRAO, help="máx. de descrições por execução")
    ap.add_argument("--fonte", choices=("linkedin", "nerdin"), help="só vagas dessa fonte (passo 2)")
    ap.add_argument("--debug-link", help="testa UMA vaga: salva o HTML e mostra o que foi extraído")
    a = ap.parse_args()

    if a.debug_link:
        debug_link(a.debug_link)
        return 0

    token = ler_token()
    if not token:
        print("FATAL: defina VAGAS_INGEST_TOKEN (ambiente ou .env.digest)", file=sys.stderr)
        return 1
    if not a.so_descricoes:
        passo_digest(token)
    if not a.sem_descricoes:
        passo_descricoes(token, max(1, min(a.max, 200)), a.fonte)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:  # nunca derruba o cron do digest
        print(f"ERRO: {e}", file=sys.stderr)
        sys.exit(1)
