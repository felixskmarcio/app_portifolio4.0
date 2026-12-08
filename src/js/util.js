export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export const reduceMQ = window.matchMedia("(prefers-reduced-motion: reduce)");
export const finePointerMQ = window.matchMedia("(hover: hover) and (pointer: fine)");
export const coarseMQ = window.matchMedia("(pointer: coarse)");

export const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
export const pad2 = (n) => String(n).padStart(2, "0");

/** Altura da barra fixa de navegação, em px (--nav-h = 3.5rem). */
export const navHeight = () => {
  const nav = $(".nav");
  return nav ? nav.getBoundingClientRect().height : 56;
};

/**
 * Devolve o controle à thread principal: entradas do usuário e frames passam na
 * frente do resto do trabalho. Serve para quebrar o boot em tarefas curtas (<50 ms)
 * em vez de uma única de ~250 ms num celular médio (TBT / INP).
 */
export const yieldToMain = () =>
  globalThis.scheduler?.yield ? globalThis.scheduler.yield() : new Promise((r) => setTimeout(r, 0));

/** rAF-debounce: agrupa chamadas repetidas no mesmo frame. */
export function rafThrottle(fn) {
  let raf = 0;
  return (...args) => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      fn(...args);
    });
  };
}

/**
 * Saída animada de elementos do top layer (<dialog>/popover).
 * Chrome/Edge animam a saída via a propriedade `overlay` + transição discreta de
 * `display`; Safari e Firefox ainda não. Onde não há suporte, marcamos [data-closing]
 * para disparar a transição de volta ao estado fechado e só chamamos close() quando as
 * animações assentam — assim o "wipe" de saída aparece também nesses navegadores.
 * (guia modern-web-guidance: animate-to-from-top-layer)
 */
let _canTransitionDisplay;
function canTransitionDisplay() {
  if (_canTransitionDisplay !== undefined) return _canTransitionDisplay;
  // precisa de document.body: avaliar preguiçosamente (não no topo do módulo)
  if (!window.CSS?.supports?.("transition-behavior", "allow-discrete") || !document.body) {
    return false;
  }
  const probe = document.createElement("div");
  // atalho proposital: navegadores que não parseiam allow-discrete descartam a
  // declaração inteira, então display:none vale na hora e a sonda devolve false.
  probe.style.cssText = "transition: display 1s allow-discrete !important; display: block;";
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display = "none";
  _canTransitionDisplay = getComputedStyle(probe).display === "block";
  probe.remove();
  return _canTransitionDisplay;
}

/** true quando a SAÍDA do top layer pode ser animada por CSS (Chrome/Edge). */
export const supportsTopLayerExit = () =>
  !!window.CSS?.supports?.("overlay", "auto") && canTransitionDisplay();

/** Fecha um <dialog> animando a saída em qualquer navegador moderno. */
export async function closeTopLayer(dialog) {
  if (supportsTopLayerExit()) {
    dialog.close(); // `overlay` mantém o dialog no top layer durante o transition
    return;
  }
  dialog.setAttribute("data-closing", "");
  const anims = dialog.getAnimations({ subtree: true });
  if (anims.length) {
    await Promise.race([
      Promise.allSettled(anims.map((a) => a.finished)),
      new Promise((r) => setTimeout(r, 2000)), // teto: animação que nunca termina
    ]);
  }
  if (!dialog.hasAttribute("data-closing")) return; // reaberto no meio do caminho
  dialog.removeAttribute("data-closing");
  dialog.close();
}
