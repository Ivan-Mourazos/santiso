"use client";

import { useCallback } from "react";

/**
 * Píldora deslizante de un carril de pestañas. Devuelve la `ref` del carril: mide la pestaña
 * elegida (`elegida`, un selector) y deja su posición y ancho en `--pildora-x` y `--pildora-w`,
 * con `data-pildora` puesto; el CSS dibuja la píldora como `::before` del carril y la transición
 * hace el deslizamiento. Sirve en cualquier navegador (el anclaje CSS no se anima en Safari).
 * Vigila los atributos de selección, así que da igual quién cambie la pestaña.
 */
export function usePildora(elegida: string) {
  return useCallback(
    (el: HTMLElement | null) => {
      if (!el) return;
      const medir = () => {
        const actual = el.querySelector<HTMLElement>(elegida);
        if (!actual) {
          el.removeAttribute("data-pildora");
          return;
        }
        el.style.setProperty("--pildora-x", `${actual.offsetLeft}px`);
        el.style.setProperty("--pildora-w", `${actual.offsetWidth}px`);
        el.setAttribute("data-pildora", "");
      };
      medir();
      const cambios = new MutationObserver(medir);
      cambios.observe(el, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ["aria-current", "aria-pressed", "aria-selected"],
      });
      const tamano = new ResizeObserver(medir);
      tamano.observe(el);
      for (const hijo of el.children) tamano.observe(hijo);
      return () => {
        cambios.disconnect();
        tamano.disconnect();
      };
    },
    [elegida],
  );
}
