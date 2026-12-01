"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/foundation/Button";
import { Dialog } from "@/components/ui/foundation/Dialog";
import { Field, Textarea } from "@/components/ui/foundation/Fields";
import { centimosDe, euros, type Multa } from "@/lib/multas/modelo";
import { sinConexion } from "@/lib/resultado";
import { editarMultaPendiente } from "@/lib/server/acciones/multas";
import styles from "./Multas.module.css";

function datosEditables(multa: Multa) {
  return {
    fecha: multa.fecha,
    importe: euros(multa.importeCentimos).replace(" €", ""),
    nota: multa.nota ?? "",
    actualizadoEn: multa.actualizadoEn,
  };
}

export function DetalleMulta({
  multa,
  ocupada,
  recargar,
  alGuardar,
  cobrar,
  volverAPendiente,
  quitar,
}: {
  multa: Multa;
  ocupada: boolean;
  recargar: () => Promise<void>;
  alGuardar: () => void;
  cobrar: () => void;
  volverAPendiente: () => void;
  quitar: () => void;
}) {
  const [borrador, setBorrador] = useState(() => datosEditables(multa));
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [avisando, setAvisando] = useState(false);
  const cancelar = useRef<HTMLButtonElement>(null);
  const editable = !multa.pagadaEn && !multa.entrenamientoId;
  const actual = datosEditables(multa);
  const cambios =
    borrador.fecha !== actual.fecha ||
    borrador.importe !== actual.importe ||
    borrador.nota !== actual.nota;
  const cambioExterno = cambios && borrador.actualizadoEn !== actual.actualizadoEn;

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    const importeCentimos = centimosDe(borrador.importe);
    if (importeCentimos === null)
      return setError("Escribe un importe positivo con hasta dos decimales.");
    setError(null);
    setGuardando(true);
    try {
      const r = await editarMultaPendiente({
        id: multa.id,
        actualizadoEn: actual.actualizadoEn,
        fecha: borrador.fecha,
        nota: borrador.nota,
        importeCentimos,
      }).catch(sinConexion);
      if (!r.ok) {
        setError(r.error);
        if ("actual" in r) await recargar();
        return;
      }
      await recargar();
      alGuardar();
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className={styles.detalle}>
      <p className={styles.detalleImporte}>{euros(multa.importeCentimos)}</p>
      <dl>
        <div>
          <dt>Motivo</dt>
          <dd>{multa.concepto}</dd>
        </div>
        {!editable && (
          <div>
            <dt>Fecha</dt>
            <dd>{multa.fecha.split("-").reverse().join("/")}</dd>
          </div>
        )}
        <div>
          <dt>Estado</dt>
          <dd>
            {multa.pagadaEn
              ? `Pagada el ${multa.pagadaEn.split("-").reverse().join("/")}`
              : "Pendiente"}
          </dd>
        </div>
        {!editable && multa.nota && (
          <div>
            <dt>Nota</dt>
            <dd>{multa.nota}</dd>
          </div>
        )}
      </dl>
      {multa.entrenamientoId && (
        <div className={styles.origenEntreno}>
          <Link
            className={styles.chipEntreno}
            href={`/admin/adestramentos?entreno=${encodeURIComponent(multa.entrenamientoId)}`}
          >
            Entreno
          </Link>
          <p>Esta multa automática se corrige desde el entreno.</p>
        </div>
      )}
      {editable && (
        <form className={styles.alta} aria-label="Editar multa" onSubmit={(e) => void guardar(e)}>
          <div className={styles.importes}>
            <Field
              label="Fecha"
              type="date"
              required
              disabled={guardando}
              value={borrador.fecha}
              onChange={(e) => setBorrador({ ...borrador, fecha: e.target.value })}
            />
            <Field
              label="Importe (€)"
              inputMode="decimal"
              required
              disabled={guardando}
              value={borrador.importe}
              onChange={(e) => setBorrador({ ...borrador, importe: e.target.value })}
            />
          </div>
          <Textarea
            label="Nota (opcional)"
            rows={2}
            disabled={guardando}
            value={borrador.nota}
            onChange={(e) => setBorrador({ ...borrador, nota: e.target.value })}
          />
          {error && (
            <p className={styles.aviso} role="alert">
              {error}
            </p>
          )}
          {cambioExterno && (
            <div className={styles.aviso} role="status">
              <p>
                Guardado ahora: {actual.fecha} · {euros(multa.importeCentimos)} ·{" "}
                {actual.nota || "Sin nota"}
              </p>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setBorrador(actual);
                  setError(null);
                }}
              >
                Usar datos actuales
              </Button>
            </div>
          )}
          <Button type="submit" disabled={!cambios} pending={guardando}>
            Guardar cambios
          </Button>
        </form>
      )}
      <div className={styles.detalleAcciones}>
        {multa.pagadaEn ? (
          <Button variant="secondary" disabled={ocupada} onClick={() => setAvisando(true)}>
            Volver a pendiente
          </Button>
        ) : (
          <>
            <Button
              variant="secondary"
              disabled={ocupada || guardando || (editable && cambios)}
              onClick={cobrar}
            >
              Cobrar {euros(multa.importeCentimos)}
            </Button>
            <Button variant="danger" disabled={ocupada || guardando} onClick={quitar}>
              Quitar multa
            </Button>
          </>
        )}
      </div>
      <Dialog
        open={avisando}
        onClose={() => setAvisando(false)}
        title="Volver a pendiente"
        description={`La caja bajará ${euros(multa.importeCentimos)}.`}
        initialFocusRef={cancelar}
        mobilePresentation="sheet"
        footer={
          <>
            <Button ref={cancelar} variant="secondary" onClick={() => setAvisando(false)}>
              Cancelar
            </Button>
            <Button
              onClick={() => {
                setAvisando(false);
                volverAPendiente();
              }}
            >
              Confirmar
            </Button>
          </>
        }
      >
        {null}
      </Dialog>
    </div>
  );
}
