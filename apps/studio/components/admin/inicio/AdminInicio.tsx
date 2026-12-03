"use client";

import NuestrosPartidos from "./NuestrosPartidos";
import styles from "./Inicio.module.css";

/**
 * Portada del Studio: el aviso de la tarea pendiente, la ficha del partido de cada equipo y su
 * último resultado. El resto de pantallas está en la barra de abajo; aquí no se repite el menú.
 */
export default function AdminInicio() {
  return (
    <section className={styles.inicio} aria-label="Inicio">
      <NuestrosPartidos />
    </section>
  );
}
