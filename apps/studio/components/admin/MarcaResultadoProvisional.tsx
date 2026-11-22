import styles from "./MarcaResultadoProvisional.module.css";

export function MarcaResultadoProvisional() {
  return (
    <span className={styles.marca} title="Resultado provisional">
      <span aria-hidden="true">*</span>
      <span className={styles.oculto}> Resultado provisional</span>
    </span>
  );
}
