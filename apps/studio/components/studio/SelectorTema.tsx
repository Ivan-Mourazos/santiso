"use client";

import { useId, useSyncExternalStore } from "react";
import styles from "./StudioShell.module.css";

const opciones = ["Sistema", "Claro", "Oscuro"] as const;

function observarTema(actualizar: () => void) {
  const observador = new MutationObserver(actualizar);
  observador.observe(document.documentElement, { attributes: true, attributeFilter: ["data-tema"] });
  return () => observador.disconnect();
}

function leerTema() {
  return document.documentElement.dataset.tema ?? "sistema";
}

export function SelectorTema({ lateral = false }: { lateral?: boolean }) {
  const grupo = useId();
  const tema = useSyncExternalStore(observarTema, leerTema, () => "sistema");

  function elegir(valor: string) {
    const raiz = document.documentElement;
    if (valor === "sistema") delete raiz.dataset.tema;
    else raiz.dataset.tema = valor;
    try {
      if (valor === "sistema") localStorage.removeItem("santiso-tema");
      else localStorage.setItem("santiso-tema", valor);
    } catch {
      // La elección sigue activa durante esta visita si el navegador bloquea el almacenamiento.
    }
  }

  return (
    <fieldset className={styles.tema} aria-label={lateral ? "Tema" : undefined}>
      {!lateral && <legend>Tema</legend>}
      <div className={styles.categories}>
        {opciones.map((opcion) => (
          <label key={opcion}>
            <input
              type="radio"
              name={grupo}
              value={opcion.toLowerCase()}
              checked={tema === opcion.toLowerCase()}
              onChange={(e) => elegir(e.target.value)}
            />
            {opcion}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
