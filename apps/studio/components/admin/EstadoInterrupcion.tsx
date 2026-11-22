import { fechaPrevista } from "@/lib/jornada/fecha";
import type { RotuloInterrupcion } from "@/lib/jornada/interrupcion";
import styles from "./EstadoInterrupcion.module.css";

export function EstadoInterrupcion({
  rotulo,
  fecha,
}: {
  rotulo: RotuloInterrupcion;
  fecha?: string | null;
}) {
  const previsto = fechaPrevista(fecha);
  return (
    <span className={styles.estado}>
      <b className={styles.marca}>{rotulo}</b>
      {previsto && <small className={styles.previsto}>{previsto}</small>}
    </span>
  );
}
