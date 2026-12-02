/**
 * Rival del cartel: nombre con sugerencias de los equipos de la categoría y escudo a mano.
 * Lo usa el formulario de Resultado (antes vivía en el del cartel de partido suelto, retirado).
 */

import { FileTrigger } from "@/components/ui/foundation/FileTrigger";
import { Field } from "@/components/ui/foundation/Fields";
import { Collapsible } from "@/components/ui/foundation/Collapsible";
import styles from "./Formularios.module.css";

export const RivalSelector = ({
  rivalNombre,
  rivalEscudoUrl,
  equipos,
  categoria,
  handleRivalSelect,
  handleRivalFile,
  onNameChange,
}: {
  rivalNombre: string;
  rivalEscudoUrl?: string;
  equipos: { id: string; nombre: string; escudo_url: string; categoria?: string }[];
  categoria: string;
  handleRivalSelect: (nombre: string) => void;
  handleRivalFile: (file: File) => void;
  onNameChange?: (name: string) => void;
}) => {
  const filtered =
    equipos?.filter((eq) => {
      const isSantiso = eq.nombre?.toLowerCase().includes("santiso");
      const matchesCat = !eq.categoria || eq.categoria === categoria;
      return !isSantiso && matchesCat;
    }) || [];

  return (
    <>
      <div className={styles.campo}>
        <Field
          label="Rival"
          list="equipos-rival-list"
          placeholder="Escribe el nombre del rival…"
          value={rivalNombre}
          onChange={(e) => {
            const val = e.target.value;
            if (onNameChange) {
              onNameChange(val);
            } else {
              handleRivalSelect(val);
            }
            const matchEq = filtered.find((eq) => eq.nombre.toLowerCase() === val.toLowerCase());
            if (matchEq) handleRivalSelect(matchEq.nombre);
          }}
        />
        <datalist id="equipos-rival-list">
          {filtered.map((eq) => (
            <option key={eq.id} value={eq.nombre} />
          ))}
        </datalist>
      </div>
      <Collapsible titulo="Escudo del rival">
        <div className={styles.campo}>
          <span className={styles.etiqueta}>Escudo del rival</span>
          <div className={styles.escudo}>
            <FileTrigger
                accept="image/*"
                onChange={(e) => {
                  if (e.target.files?.[0]) handleRivalFile(e.target.files[0]);
                }}>
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12" />
              </svg>
              Subir escudo
            </FileTrigger>
            {rivalEscudoUrl && (
              // eslint-disable-next-line @next/next/no-img-element -- media local servida por el route handler
              <img className={styles.escudoImagen} src={rivalEscudoUrl} alt="Escudo del rival" />
            )}
          </div>
        </div>
      </Collapsible>
    </>
  );
};
