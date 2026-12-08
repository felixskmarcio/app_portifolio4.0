import { ScrollTrigger } from "gsap/ScrollTrigger";
import { $, $$, supportsTopLayerExit, closeTopLayer } from "./util.js";
import { scrollToHash } from "./scroll.js";

// <meta name="theme-color"> acompanha o fundo dominante da seção. As cores vêm dos tokens
// (tokens.css é a fonte da verdade); antes eram 4 hex copiados aqui e podiam divergir.
const token = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/**
 * 2 · Troca de tema por seção: a 50% da viewport, o `data-theme` do body passa
 * a ser o da seção sob o centro da tela. Isso alimenta o que é FIXO (botão do
 * WhatsApp, mistura do cursor de tinta, theme-color) e transiciona em 0.6s.
 * A mesma passagem marca o link ativo da navegação (aria-current).
 */
export function initSections() {
  const meta = $('meta[name="theme-color"]');
  const links = $$("[data-nav-link]");
  const THEME_COLOR = {
    light: token("--sol-base3"),
    mid: token("--sol-base2"),
    dark: token("--sol-base03"),
    accent: token("--sol-orange-ink"),
  };

  const setActive = (key) =>
    links.forEach((a) => {
      if (a.dataset.navLink === key) a.setAttribute("aria-current", "location");
      else a.removeAttribute("aria-current");
    });

  const activate = (sec) => {
    const theme = sec.dataset.theme;
    document.body.dataset.theme = theme;
    if (meta) meta.content = THEME_COLOR[theme] ?? THEME_COLOR.light;
    if (sec.dataset.nav) setActive(sec.dataset.nav);
  };

  $$("main > section[data-theme], footer.strip[data-theme]").forEach((sec) => {
    ScrollTrigger.create({
      trigger: sec,
      start: "top 50%",
      end: "bottom 50%",
      onToggle: (self) => self.isActive && activate(sec),
    });
  });

  const first = $("main > section[data-theme]");
  if (first) activate(first);
}

/**
 * Menu mobile como <dialog> modal + âncoras suaves com Lenis.
 * O showModal() cuida sozinho de: página inerte, contenção de foco, Esc, gesto
 * "voltar" no mobile e devolução do foco a quem abriu — por isso não há mais
 * focus-trap, toggle de `inert`, trava de scroll por classe nem handler de Esc manuais.
 */
export function initNav({ lenis }) {
  const openBtn = $(".nav__toggle");
  const menu = $("#menu");
  const closeBtn = $(".menu__close", menu);
  const desktopMQ = window.matchMedia("(min-width: 62rem)");
  // foco a aplicar no destino DEPOIS que o dialog devolve o foco ao botão (navegação)
  let pendingFocus = null;

  const open = () => {
    if (menu.open) return;
    menu.showModal();
    openBtn.setAttribute("aria-expanded", "true");
    lenis?.stop();
  };
  // closeTopLayer anima a saída mesmo onde não há `overlay` (Safari/Firefox)
  const close = () => {
    if (menu.open && !menu.hasAttribute("data-closing")) closeTopLayer(menu);
  };

  openBtn.addEventListener("click", open);
  closeBtn.addEventListener("click", close);

  // qualquer fechamento (botão, Esc, gesto voltar, close()) religa o Lenis e
  // sincroniza o aria-expanded; se houver foco pendente (navegação), aplica-o
  // DEPOIS da devolução nativa de foco ao botão que abriu.
  menu.addEventListener("close", () => {
    openBtn.setAttribute("aria-expanded", "false");
    lenis?.start();
    if (pendingFocus) {
      const target = pendingFocus;
      pendingFocus = null;
      if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
      target.focus({ preventScroll: true });
    }
  });

  // Esc precisa animar a saída também onde falta `overlay` (Safari/Firefox):
  // intercepta o cancel e fecha pela via animada; onde há suporte, deixa o nativo agir.
  menu.addEventListener("cancel", (e) => {
    if (!supportsTopLayerExit() && e.cancelable) {
      e.preventDefault();
      close();
    }
  });

  // ao chegar no desktop o menu deixa de existir: fecha na hora
  desktopMQ.addEventListener("change", (e) => {
    if (e.matches && menu.open) menu.close();
  });

  // âncoras internas: rola suave com Lenis e fecha o menu
  document.addEventListener("click", (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a || a.classList.contains("skip-link")) return;
    const hash = a.getAttribute("href");
    if (hash === "#") return;

    const wasOpen = menu.open;
    // religa o Lenis ANTES de rolar: senão a rolagem não acontece com o menu aberto
    if (wasOpen) lenis?.start();

    if (!scrollToHash(lenis, hash)) {
      if (wasOpen) close();
      return;
    }
    e.preventDefault();
    history.pushState(null, "", hash);
    const target = document.getElementById(hash.slice(1));

    if (wasOpen) {
      // o dialog devolve o foco ao botão ao fechar; reaplicamos no destino no evento `close`
      pendingFocus = target;
      close();
    } else if (target) {
      // o preventDefault tira o foco-de-navegação nativo: sem isto o próximo Tab continuava
      // do link clicado em vez de da seção de destino
      if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
      target.focus({ preventScroll: true });
    }
  });
}
