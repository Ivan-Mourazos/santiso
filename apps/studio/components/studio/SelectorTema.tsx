"use client";

import { useState } from "react";
import styles from "./StudioShell.module.css";

const opciones = ["Sistema", "Claro", "Oscuro"] as const;

/** La hoja se monta al abrir Más, después de aplicar la preferencia inicial. */
export function SelectorTema() {
  const [tema, setTema] = useState(() => document.documentElement.dataset.tema ?? "sistema");

  function elegir(valor: string) {
    const raiz = document.documentElement;
    if (valor === "sistema") delete raiz.dataset.tema;
    else raiz.dataset.tema = valor;
    setTema(valor);
    try {
      if (valor === "sistema") localStorage.removeItem("studio-tema");
      else localStorage.setItem("studio-tema", valor);
    } catch {
      // La elección sigue activa durante esta visita si el navegador bloquea el almacenamiento.
    }
  }

  return (
    <fieldset className={styles.tema}>
      <legend>Tema</legend>
      <div className={styles.categories}>
        {opciones.map((opcion) => (
          <label key={opcion}>
            <input
              type="radio"
              name="tema"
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
