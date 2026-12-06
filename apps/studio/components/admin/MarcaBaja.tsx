import type { MarcaDisponibilidad } from "@/lib/bajas/modelo";
import styles from "./liga/AvisosPartido.module.css";

/**
 * Píldora de baja. `corta` (tablas): solo la zona o el tipo («⊗ Rodilla»), con el texto entero
 * en el título y para el lector de pantalla, para que la fila no crezca.
 */
export function MarcaBaja({ marca, corta = false }: { marca?: MarcaDisponibilidad; corta?: boolean }) {
  if (!marca) return null;
  const completo = `${marca.duda ? "Duda · " : ""}${marca.texto}`;
  const visible = corta ? (marca.texto.split(" · ").at(-1) ?? marca.texto) : completo;
  return (
    <span
      className={styles.marca}
      data-duda={marca.duda}
      title={corta ? completo : undefined}
      aria-label={corta ? completo : undefined}
    >
      <span aria-hidden="true">{marca.duda ? "△" : "⊗"}</span> {visible}
    </span>
  );
}
