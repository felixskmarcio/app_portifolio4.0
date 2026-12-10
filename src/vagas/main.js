import "../styles/tokens.css";
import "./vagas.css";
import { separarSecoes } from "./secoes.js";

// Rotulos amigaveis (a whitelist real vive no backend, _lib.js).
const STATUS = {
  recebida: "Recebida",
  interessante: "Interessante",
  inscrito: "Inscrito",
  em_processo: "Em processo",
  oferta: "Oferta",
  recusado: "Recusado",
  sem_resposta: "Sem resposta",
  descartada: "Descartada",
};
const NICHO = {
  frontend: "Frontend",
  web_dev: "Web Dev",
  pentest: "Pentest",
  vibecode: "Vibe Code",
};

const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
const pct = (n) => `${Math.round(n * 100)}%`;
const aviso = (msg, erro = false) => {
  const el = $("aviso");
  el.textContent = msg;
  el.style.color = erro ? "var(--sol-orange-ink)" : "var(--fg-2)";
};

async function api(path, opts) {
  const res = await fetch(path, opts);
  if (res.status === 401) {
    // Sessão expirou/ausente → volta pro login.
    location.href = "/login";
    throw new Error("Sessão expirada. Redirecionando para o login…");
  }
  if (!res.ok) {
    let msg = `Erro ${res.status}`;
    try { const j = await res.json(); if (j.error) msg = j.error; } catch {}
    throw new Error(msg);
  }
  return res.json();
}

// --- Estado dos filtros ---------------------------------------------------
let page = 1;

function params() {
  const p = new URLSearchParams();
  const q = $("f-q").value.trim();
  const status = $("f-status").value;
  const nicho = $("f-nicho").value;
  const de = $("f-de").value;
  const ate = $("f-ate").value;
  if (q) p.set("q", q);
  if (status) p.set("status", status);
  if (nicho) p.set("nicho", nicho);
  if (de) p.set("de", de);
  if (ate) p.set("ate", ate);
  p.set("page", String(page));
  return p;
}

// --- Render ---------------------------------------------------------------
function renderBars(el, items, { label, color = "var(--sol-blue)" }) {
  if (!items.length) { el.innerHTML = '<p class="vazio">Sem dados</p>'; return; }
  const max = Math.max(...items.map((i) => i.n), 1);
  el.innerHTML = items
    .map((i) => {
      const nome = esc(label(i));
      const w = pct(i.n / max);
      return `<div class="barra">
        <span class="nome">${nome}</span>
        <span class="num">${i.n}</span>
        <span class="trilho"><span class="preenche" style="inline-size:${w};background:${color}"></span></span>
      </div>`;
    })
    .join("");
}

function renderStats(s) {
  const kpis = [
    { valor: s.total, rotulo: "Recebidas (total)" },
    { valor: s.recebidas7, rotulo: "Últimos 7 dias" },
    { valor: s.recebidas30, rotulo: "Últimos 30 dias" },
    { valor: s.inscritas, rotulo: "Inscritas" },
    { valor: pct(s.taxaInscricao), rotulo: "Taxa de inscrição" },
    { valor: pct(s.taxaResposta), rotulo: "Taxa de resposta" },
    { valor: s.tempoResposta == null ? "—" : `${s.tempoResposta}d`, rotulo: "Tempo até resposta" },
  ];
  $("kpis").innerHTML = kpis
    .map((k) => `<div class="kpi"><div class="valor">${esc(k.valor)}</div><div class="rotulo">${esc(k.rotulo)}</div></div>`)
    .join("");

  // Funil na ordem canonica dos status.
  const mapaFunil = Object.fromEntries(s.funil.map((f) => [f.status, f.n]));
  const funil = Object.keys(STATUS).map((st) => ({ status: st, n: mapaFunil[st] ?? 0 }));
  renderBars($("g-funil"), funil, { label: (i) => STATUS[i.status] ?? i.status, color: "var(--sol-cyan)" });
  renderBars($("g-nicho"), s.porNicho, { label: (i) => NICHO[i.nicho] ?? i.nicho, color: "var(--sol-blue)" });
  renderBars($("g-fonte"), s.porFonte, { label: (i) => i.fonte, color: "var(--sol-violet)" });
  renderBars($("g-empresas"), s.topEmpresas, { label: (i) => i.empresa, color: "var(--sol-magenta)" });
}

function statusSelect(vaga) {
  const opts = Object.entries(STATUS)
    .map(([v, l]) => `<option value="${v}"${v === vaga.status ? " selected" : ""}>${l}</option>`)
    .join("");
  return `<select aria-label="Status de ${esc(vaga.titulo)}" data-id="${esc(vaga.id)}">${opts}</select>`;
}

function renderLista(data) {
  $("contagem").textContent = `(${data.total})`;
  const tb = $("linhas");
  if (!data.vagas.length) {
    tb.innerHTML = '<tr><td class="vazio" colspan="5">Nenhuma vaga com esses filtros.</td></tr>';
    renderPaginacao(data);
    return;
  }
  tb.innerHTML = data.vagas
    .map((v) => {
      const empresa = v.empresa ? `<span class="empresa">${esc(v.empresa)}${v.local ? " · " + esc(v.local) : ""}</span>` : "";
      const titulo = v.link
        ? `<a href="${esc(v.link)}" target="_blank" rel="noopener noreferrer">${esc(v.titulo)}</a>`
        : esc(v.titulo);
      const verDesc = `<br><button type="button" class="ver-desc" data-ver="${esc(v.id)}">${
        v.tem_descricao ? "Ver descrição" : "Adicionar descrição"
      }</button>`;
      return `<tr>
        <td data-rotulo="Vaga">${titulo}<br>${empresa}${verDesc}</td>
        <td data-rotulo="Nicho"><span class="nicho-tag">${esc(NICHO[v.nicho] ?? v.nicho ?? "—")}</span></td>
        <td data-rotulo="Fonte">${esc(v.fonte)}</td>
        <td data-rotulo="Recebida">${esc(String(v.recebida_em ?? "").slice(0, 10))}</td>
        <td data-rotulo="Status">${statusSelect(v)}</td>
      </tr>`;
    })
    .join("");
  renderPaginacao(data);
}

function renderPaginacao(data) {
  const nav = $("paginacao");
  if (data.pages <= 1) { nav.innerHTML = ""; return; }
  nav.innerHTML = `
    <button type="button" id="pg-prev"${data.page <= 1 ? " disabled" : ""}>← Anterior</button>
    <span>Página ${data.page} de ${data.pages}</span>
    <button type="button" id="pg-next"${data.page >= data.pages ? " disabled" : ""}>Próxima →</button>`;
  $("pg-prev")?.addEventListener("click", () => { page = Math.max(1, page - 1); carregarLista(); });
  $("pg-next")?.addEventListener("click", () => { page = data.page + 1; carregarLista(); });
}

// --- Carregamento ---------------------------------------------------------
async function carregarLista() {
  try {
    const data = await api(`/api/vagas?${params()}`);
    renderLista(data);
    aviso("");
  } catch (e) {
    $("linhas").innerHTML = `<tr><td class="vazio" colspan="5">${esc(e.message)}</td></tr>`;
    aviso(e.message, true);
  }
}

async function carregarStats() {
  try {
    renderStats(await api("/api/vagas/stats"));
  } catch (e) {
    $("kpis").innerHTML = `<p class="vazio">${esc(e.message)}</p>`;
  }
}

async function mudarStatus(id, status, sel) {
  const anterior = sel.dataset.anterior ?? sel.value;
  try {
    aviso("Salvando…");
    await api(`/api/vagas/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status }),
    });
    aviso(`Status atualizado para "${STATUS[status] ?? status}".`);
    carregarStats(); // o funil e as taxas mudaram
  } catch (e) {
    sel.value = anterior; // reverte visualmente
    aviso(e.message, true);
  }
}

// --- Detalhe (descrição completa) -----------------------------------------
// Tudo entra por textContent (nunca innerHTML): a descrição vem de fora e é texto puro.
let detalheId = null;
// "descricao" é o "Sobre a vaga"; requisitos e beneficios são colunas próprias.
const SECOES = [
  { campo: "descricao", id: "sobre" },
  { campo: "requisitos", id: "requisitos" },
  { campo: "beneficios", id: "beneficios" },
];
const atual = { descricao: "", requisitos: "", beneficios: "" };

const avisoDetalhe = (msg, erro = false) => {
  const el = $("d-aviso");
  el.textContent = msg;
  el.style.color = erro ? "var(--sol-orange-ink)" : "var(--fg-2)";
};

// Alterna entre leitura e edição. Em edição, clicar fora NÃO fecha (evita perder o texto).
function modoEdicao(editando) {
  $("d-form").hidden = !editando;
  $("d-desc").hidden = editando;
  $("d-leitura-acoes").hidden = editando;
  $("detalhe").setAttribute("closedby", editando ? "closerequest" : "any");
  if (editando) {
    for (const s of SECOES) $(`t-${s.id}`).value = atual[s.campo];
    $("t-sobre").focus();
  }
}

function mostraDescricao(v) {
  let tem = false;
  for (const s of SECOES) {
    const texto = v[s.campo] || "";
    atual[s.campo] = texto;
    $(`d-${s.id}`).textContent = texto;
    $(`d-sec-${s.id}`).hidden = !texto;
    tem ||= !!texto;
  }
  $("d-vazio").hidden = tem;
  $("d-editar").textContent = tem ? "Editar descrição" : "Adicionar descrição";
}

// Distribui o texto de "Sobre a vaga" nas três caixas (heurística: o usuário confere antes de salvar).
function separarAutomaticamente() {
  const r = separarSecoes($("t-sobre").value);
  if (!r.achou) {
    avisoDetalhe("Não encontrei títulos como “Requisitos” ou “Benefícios” no texto de “Sobre a vaga”.", true);
    return;
  }
  $("t-sobre").value = r.sobre;
  if (r.requisitos) $("t-requisitos").value = r.requisitos;
  if (r.beneficios) $("t-beneficios").value = r.beneficios;
  avisoDetalhe("Texto separado. Confira as três caixas e clique em Salvar.");
}

async function salvarDescricao(e) {
  e.preventDefault();
  try {
    avisoDetalhe("Salvando…");
    await api(`/api/vagas/${encodeURIComponent(detalheId)}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(Object.fromEntries(SECOES.map((s) => [s.campo, $(`t-${s.id}`).value]))),
    });
    // Relê do servidor: mostra exatamente o que ficou gravado (texto normalizado).
    const v = await api(`/api/vagas/${encodeURIComponent(detalheId)}`);
    mostraDescricao(v);
    modoEdicao(false);
    avisoDetalhe("Descrição salva.");
    carregarLista(); // atualiza o rótulo do botão na tabela
  } catch (err) {
    avisoDetalhe(err.message, true);
  }
}

async function abrirDetalhe(id) {
  try {
    const v = await api(`/api/vagas/${encodeURIComponent(id)}`);
    detalheId = v.id;
    avisoDetalhe("");
    $("d-titulo").textContent = v.titulo;
    $("d-meta").textContent = [v.empresa, v.local, v.publicada_em && `publicada em ${v.publicada_em}`, v.salario]
      .filter(Boolean)
      .join(" · ");
    const a = $("d-link");
    if (v.link && /^https?:\/\//i.test(v.link)) {
      a.href = v.link;
      a.hidden = false;
    } else {
      a.removeAttribute("href");
      a.hidden = true;
    }
    mostraDescricao(v);
    modoEdicao(false);
    $("detalhe").showModal();
    $("detalhe").scrollTop = 0;
  } catch (e) {
    aviso(e.message, true);
  }
}

// Safari ainda não tem <dialog closedby>: clique fora fecha o modal (Esc já funciona em todos).
function fechaAoClicarFora(dialog) {
  if ("closedBy" in HTMLDialogElement.prototype) return;
  const fora = (e) => {
    if (dialog.getAttribute("closedby") !== "any") return false; // editando: não fecha
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  let apertouFora = false;
  dialog.addEventListener("pointerdown", (e) => { apertouFora = fora(e); });
  dialog.addEventListener("pointerup", (e) => { if (apertouFora && fora(e)) dialog.close(); });
}

// --- Init -----------------------------------------------------------------
function popularSelects() {
  $("f-status").innerHTML =
    '<option value="">Todos os status</option>' +
    Object.entries(STATUS).map(([v, l]) => `<option value="${v}">${l}</option>`).join("");
  $("f-nicho").innerHTML =
    '<option value="">Todos os nichos</option>' +
    Object.entries(NICHO).map(([v, l]) => `<option value="${v}">${l}</option>`).join("");
}

function init() {
  popularSelects();

  $("sair").addEventListener("click", async () => {
    try { await fetch("/api/auth/logout", { method: "POST" }); } catch {}
    location.href = "/login";
  });

  $("filtros").addEventListener("submit", (e) => {
    e.preventDefault();
    page = 1;
    carregarLista();
  });
  $("limpar").addEventListener("click", () => {
    $("filtros").reset();
    page = 1;
    carregarLista();
  });

  // Troca de status inline (event delegation no tbody).
  $("linhas").addEventListener("focusin", (e) => {
    if (e.target.matches("select[data-id]")) e.target.dataset.anterior = e.target.value;
  });
  $("linhas").addEventListener("change", (e) => {
    const sel = e.target;
    if (sel.matches("select[data-id]")) mudarStatus(sel.dataset.id, sel.value, sel);
  });

  // Abrir o detalhe (event delegation: as linhas são recriadas a cada filtro/página).
  $("linhas").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-ver]");
    if (btn) abrirDetalhe(btn.dataset.ver);
  });
  fechaAoClicarFora($("detalhe"));
  $("d-editar").addEventListener("click", () => modoEdicao(true));
  $("d-cancelar").addEventListener("click", () => { modoEdicao(false); avisoDetalhe(""); });
  $("d-form").addEventListener("submit", salvarDescricao);
  $("d-separar").addEventListener("click", separarAutomaticamente);

  carregarStats();
  carregarLista();
}

init();
