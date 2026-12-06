import type { MarcaDisponibilidad } from "@/lib/bajas/modelo";
import styles from "./liga/AvisosPartido.module.css";
export function MarcaBaja({ marca }: { marca?: MarcaDisponibilidad }) {
  if (!marca) return null;
  return (
    <span className={styles.marca} data-duda={marca.duda}>
      <span aria-hidden="true">{marca.duda ? "△" : "⊗"}</span> {marca.duda && "Duda · "}
      {marca.texto}
    </span>
  );
}
