"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/foundation/Button";
import { Dialog } from "@/components/ui/foundation/Dialog";
import { euros, type ConceptoMulta } from "@/lib/multas/modelo";
import { sinConexion } from "@/lib/resultado";
import { vincularNormaAsistencia } from "@/lib/server/acciones/multas";
import styles from "./Adestramentos.module.css";

interface VincularNormaDialogProps {
  open: boolean;
  onClose: () => void;
  conceptos: readonly ConceptoMulta[];
  vinculos: { tardeId: string | null; faltaId: string | null };
  onVinculos: (nuevos: { tardeId: string | null; faltaId: string | null }) => void;
  onGuardado: () => void;
  onIrAMultas: () => void;
}

export function VincularNormaDialog({
  open,
  onClose,
  conceptos,
  vinculos,
  onVinculos,
  onGuardado,
  onIrAMultas,
}: VincularNormaDialogProps) {
  const activas = conceptos.filter((c) => c.activo);
  const [tardeId, setTardeId] = useState<string>(
    activas.some((c) => c.id === vinculos.tardeId) ? (vinculos.tardeId ?? "") : "",
  );
  const [faltaId, setFaltaId] = useState<string>(
    activas.some((c) => c.id === vinculos.faltaId) ? (vinculos.faltaId ?? "") : "",
  );
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");

  async function guardar(e: FormEvent) {
    e.preventDefault();
    setOcupado(true);
    setError("");
    try {
      const nuevoTarde = tardeId || null;
      const nuevoFalta = faltaId || null;
      if (nuevoTarde && nuevoTarde !== vinculos.tardeId) {
        const r1 = await vincularNormaAsistencia("tardeId", nuevoTarde).catch(sinConexion);
        if (!r1.ok) {
          setError(r1.error);
          return;
        }
        onVinculos(r1.datos);
      }
      if (nuevoFalta && nuevoFalta !== vinculos.faltaId) {
        const r2 = await vincularNormaAsistencia("faltaId", nuevoFalta).catch(sinConexion);
        if (!r2.ok) {
          setError(r2.error);
          return;
        }
        onVinculos(r2.datos);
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
      {activas.length === 0 ? (
        <div className={styles.vincularVacio}>
          <p>No hay normas activas de entrenamiento en el catálogo.</p>
          <Button
            variant="secondary"
            onClick={() => {
              onClose();
              onIrAMultas();
            }}
          >
            Abrir Multas › Normas
          </Button>
        </div>
      ) : (
        <form onSubmit={(e) => void guardar(e)} className={styles.vincularForm}>
          <fieldset disabled={ocupado} className={styles.vincularGrupo}>
            <legend>Llegada tarde sin justificar</legend>
            <div className={styles.vincularOpciones}>
              {activas.map((c) => (
                <label key={c.id} className={styles.vincularOpcion}>
                  <input
                    type="radio"
                    name="norma-tarde"
                    value={c.id}
                    checked={tardeId === c.id}
                    onChange={() => setTardeId(c.id)}
                  />
                  <span>{c.nombre}</span>
                  <strong>{c.importeCentimos ? euros(c.importeCentimos) : "—"}</strong>
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset disabled={ocupado} className={styles.vincularGrupo}>
            <legend>Falta sin justificar</legend>
            <div className={styles.vincularOpciones}>
              {activas.map((c) => (
                <label key={c.id} className={styles.vincularOpcion}>
                  <input
                    type="radio"
                    name="norma-falta"
                    value={c.id}
                    checked={faltaId === c.id}
                    onChange={() => setFaltaId(c.id)}
                  />
                  <span>{c.nombre}</span>
                  <strong>{c.importeCentimos ? euros(c.importeCentimos) : "—"}</strong>
                </label>
              ))}
            </div>
          </fieldset>

          {error && (
            <p role="alert" className={styles.alertaError}>
              {error}
            </p>
          )}

          <div className={styles.vincularAcciones}>
            <Button
              type="submit"
              pending={ocupado}
              disabled={
                (!tardeId || tardeId === vinculos.tardeId) &&
                (!faltaId || faltaId === vinculos.faltaId)
              }
            >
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
