"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/foundation/Button";
import { Dialog } from "@/components/ui/foundation/Dialog";
import { euros, type ConceptoMulta, type PantallaMultas } from "@/lib/multas/modelo";
import { sinConexion } from "@/lib/resultado";
import { vincularNormaAsistencia } from "@/lib/server/acciones/multas";
import styles from "./Adestramentos.module.css";

type Vinculos = PantallaMultas["vinculos"];
const TIPOS_NORMA = [
  { tipo: "tardeId", titulo: "Llegada tarde sin justificar" },
  { tipo: "faltaId", titulo: "Falta sin justificar" },
] as const;

interface VincularNormaDialogProps {
  open: boolean;
  onClose: () => void;
  conceptos: readonly ConceptoMulta[];
  vinculos: Vinculos;
  onVinculos: (nuevos: Vinculos) => void;
  onGuardado: () => void;
  onIrAMultas?: () => void;
  permitirDesvincular?: boolean;
}

export function VincularNormaDialog({
  open,
  onClose,
  conceptos,
  vinculos,
  onVinculos,
  onGuardado,
  onIrAMultas,
  permitirDesvincular = false,
}: VincularNormaDialogProps) {
  const activas = conceptos.filter((c) => c.activo && c.grupo === "adestramento");
  const [seleccion, setSeleccion] = useState(vinculos);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");
  const cambios = TIPOS_NORMA.filter(
    ({ tipo }) => seleccion[tipo] !== vinculos[tipo] && (seleccion[tipo] || permitirDesvincular),
  );
  const puedeElegir =
    activas.length > 0 || (permitirDesvincular && Boolean(vinculos.tardeId || vinculos.faltaId));

  async function guardar(e: FormEvent) {
    e.preventDefault();
    setOcupado(true);
    setError("");
    try {
      for (const { tipo } of cambios) {
        const resultado = await vincularNormaAsistencia(tipo, seleccion[tipo]).catch(sinConexion);
        if (!resultado.ok) return setError(resultado.error);
        onVinculos(resultado.datos);
      }
      onGuardado();
      onClose();
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Vincular norma de asistencia"
      description="Elige qué norma activa del catálogo se aplica al llegar tarde o faltar sin justificar."
      pending={ocupado}
      mobilePresentation="sheet"
    >
      {!puedeElegir ? (
        <div className={styles.vincularVacio}>
          <p>No hay normas activas de entrenamiento en el catálogo.</p>
          {onIrAMultas && (
            <Button
              variant="secondary"
              onClick={() => {
                onClose();
                onIrAMultas();
              }}
            >
              Abrir Multas › Normas
            </Button>
          )}
        </div>
      ) : (
        <form onSubmit={(e) => void guardar(e)} className={styles.vincularForm}>
          {TIPOS_NORMA.map(({ tipo, titulo }) => (
            <fieldset key={tipo} disabled={ocupado} className={styles.vincularGrupo}>
              <legend>{titulo}</legend>
              <div className={styles.vincularOpciones}>
                {activas.map((c) => (
                  <label key={c.id} className={styles.vincularOpcion}>
                    <input
                      type="radio"
                      name={tipo}
                      value={c.id}
                      checked={seleccion[tipo] === c.id}
                      onChange={() => setSeleccion({ ...seleccion, [tipo]: c.id })}
                    />
                    <span>{c.nombre}</span>
                    <strong>{c.importeCentimos ? euros(c.importeCentimos) : "—"}</strong>
                  </label>
                ))}
                {permitirDesvincular && (
                  <label className={styles.vincularOpcion}>
                    <input
                      type="radio"
                      name={tipo}
                      checked={seleccion[tipo] === null}
                      onChange={() => setSeleccion({ ...seleccion, [tipo]: null })}
                    />
                    <span>Sin vínculo</span>
                  </label>
                )}
              </div>
              {vinculos[tipo] && seleccion[tipo] === null && (
                <p className={styles.alertaError} role="status">
                  Al quitar el vínculo, dejarán de generarse estas multas automáticas.
                </p>
              )}
            </fieldset>
          ))}

          {error && (
            <p role="alert" className={styles.alertaError}>
              {error}
            </p>
          )}

          <div className={styles.vincularAcciones}>
            <Button type="submit" pending={ocupado} disabled={cambios.length === 0}>
              Guardar vínculo
            </Button>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
