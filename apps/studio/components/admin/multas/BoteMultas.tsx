"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/foundation/Button";
import { Dialog } from "@/components/ui/foundation/Dialog";
import { Field } from "@/components/ui/foundation/Fields";
import { hoyLocal } from "@/lib/jornada/semana";
import {
  centimosDe,
  errorGasto,
  euros,
  resumirBote,
  type GastoBote,
  type PantallaMultas,
} from "@/lib/multas/modelo";
import { sinConexion } from "@/lib/resultado";
import { borrarGasto, guardarGasto } from "@/lib/server/acciones/multas";
import { ExportarMultas } from "./ExportarMultas";
import styles from "./Multas.module.css";

const FILTROS = { todos: "Todos", gasto: "Gastos", cobro: "Cobros" } as const;
const fechaVisible = (fecha: string) => fecha.split("-").reverse().join("/");

export function BoteMultas({
  pantalla,
  recargar,
  showToast,
}: {
  pantalla: PantallaMultas;
  recargar: () => Promise<void>;
  showToast: (mensaje: string) => void;
}) {
  const [filtro, setFiltro] = useState<keyof typeof FILTROS>("todos");
  const [edicion, setEdicion] = useState<GastoBote | "nuevo" | null>(null);
  const resumen = resumirBote(pantalla.multas, pantalla.gastos);
  const movimientos = resumen.movimientos.filter((m) => filtro === "todos" || m.tipo === filtro);
  const gastos = new Map(pantalla.gastos.map((gasto) => [gasto.id, gasto]));
  const hayCobros = pantalla.multas.some((multa) => multa.pagadaEn);
  const hayPendientes = pantalla.multas.some((multa) => !multa.pagadaEn);
  const hayGastos = gastos.size > 0;

  return (
    <div className={styles.seccion}>
      <section className={styles.bote} aria-label="Saldo del bote">
        <p className={styles.caja} data-negativa={resumen.cajaCentimos < 0}>
          <span>En caja</span>
          <strong>{hayCobros || hayGastos ? euros(resumen.cajaCentimos) : "—"}</strong>
        </p>
        {resumen.cajaCentimos < 0 && (
          <p className={styles.negativo} role="status">
            Se ha gastado más de lo cobrado
          </p>
        )}
        <dl className={styles.totales}>
          <div>
            <dt>Cobrado</dt>
            <dd>{hayCobros ? euros(resumen.cobradoCentimos) : "—"}</dd>
          </div>
          <div>
            <dt>Gastado</dt>
            <dd>{hayGastos ? euros(resumen.gastadoCentimos) : "—"}</dd>
          </div>
          <div>
            <dt>Pendiente</dt>
            <dd>{hayPendientes ? euros(resumen.pendienteCentimos) : "—"}</dd>
          </div>
        </dl>
        <div className={styles.filtros}>
          <Button aria-haspopup="dialog" onClick={() => setEdicion("nuevo")}>
            Anotar gasto
          </Button>
          <ExportarMultas boteInicial />
        </div>
      </section>
      <section aria-label="Movimientos del bote" className={styles.carrilMovimientos}>
        <h4 className={styles.tituloGrupo}>Movimientos</h4>
        <div className={styles.segmento} role="group" aria-label="Qué movimientos se ven">
          {(Object.keys(FILTROS) as (keyof typeof FILTROS)[]).map((tipo) => (
            <button
              key={tipo}
              type="button"
              aria-pressed={filtro === tipo}
              onClick={() => setFiltro(tipo)}
            >
              {FILTROS[tipo]}
            </button>
          ))}
        </div>
        {movimientos.length ? (
          <ul className={styles.movimientos} aria-label="Movimientos">
            {movimientos.map((movimiento) => {
              const { id, tipo, fecha, concepto, persona, nota, importeCentimos } = movimiento;
              const gasto = tipo === "gasto" ? gastos.get(id) : undefined;
              const contenido = (
                <>
                  <span className={styles.movimientoTexto}>
                    <strong>{gasto ? concepto : persona}</strong>
                    <span>
                      {fechaVisible(fecha)} · {gasto ? "Gasto" : `Cobro · ${concepto}`}
                    </span>
                    {nota && <span>{nota}</span>}
                  </span>
                  <strong className={`${styles.importe} ${gasto ? styles.negativo : ""}`}>
                    {gasto ? "" : "+"}
                    {euros(importeCentimos)}
                  </strong>
                </>
              );
              return (
                <li key={`${tipo}:${id}`}>
                  {gasto ? (
                    <button
                      type="button"
                      className={styles.movimiento}
                      aria-haspopup="dialog"
                      aria-label={`Editar gasto: ${concepto} · ${euros(gasto.importeCentimos)}`}
                      onClick={() => setEdicion(gasto)}
                    >
                      {contenido}
                    </button>
                  ) : (
                    <div className={styles.movimiento}>{contenido}</div>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className={styles.vacio}>
            {filtro === "todos"
              ? "Todavía no hay movimientos esta temporada."
              : `Todavía no hay ${FILTROS[filtro].toLowerCase()} esta temporada.`}
          </p>
        )}
      </section>
      {edicion && (
        <EditorGasto
          gasto={edicion === "nuevo" ? null : edicion}
          cerrar={() => setEdicion(null)}
          recargar={recargar}
          alTerminar={async (mensaje) => {
            await recargar();
            setEdicion(null);
            showToast(mensaje);
          }}
        />
      )}
    </div>
  );
}

function campos(gasto: GastoBote | null) {
  return {
    importe: gasto ? euros(gasto.importeCentimos).replace(" €", "") : "",
    concepto: gasto?.concepto ?? "",
    fecha: gasto?.fecha ?? hoyLocal(),
    nota: gasto?.nota ?? "",
  };
}

function EditorGasto({
  gasto,
  cerrar,
  recargar,
  alTerminar,
}: {
  gasto: GastoBote | null;
  cerrar: () => void;
  recargar: () => Promise<void>;
  alTerminar: (mensaje: string) => Promise<void>;
}) {
  const [borrador, setBorrador] = useState(() => campos(gasto));
  const [version, setVersion] = useState(gasto?.actualizadoEn);
  const [conflicto, setConflicto] = useState<{ actual: GastoBote | null } | null>(null);
  const [error, setError] = useState("");
  const [ocupada, setOcupada] = useState<"guardando" | "borrando" | null>(null);
  const [confirmarBorrado, setConfirmarBorrado] = useState(false);
  const actual = conflicto?.actual;

  async function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (ocupada || conflicto || confirmarBorrado) return;
    const entrada = {
      id: gasto?.id,
      actualizadoEn: version,
      importeCentimos: centimosDe(borrador.importe) ?? 0,
      concepto: borrador.concepto,
      fecha: borrador.fecha,
      nota: borrador.nota,
    };
    const fallo = errorGasto(entrada);
    if (fallo) return setError(fallo);
    await mutar("guardando", () => guardarGasto(entrada), "Gasto guardado");
  }

  async function mutar(
    operacion: "guardando" | "borrando",
    ejecutar: () => ReturnType<typeof guardarGasto>,
    mensaje: string,
  ) {
    setError("");
    setOcupada(operacion);
    try {
      const resultado = await ejecutar().catch(sinConexion);
      if (!resultado.ok) {
        setError(resultado.error);
        if ("actual" in resultado) {
          setConflicto({ actual: resultado.actual });
          setConfirmarBorrado(false);
          await recargar();
        }
        return;
      }
      await alTerminar(mensaje);
    } finally {
      setOcupada(null);
    }
  }

  function borrar() {
    if (!gasto || !version || ocupada || conflicto) return;
    void mutar(
      "borrando",
      () => borrarGasto({ id: gasto.id, actualizadoEn: version }),
      "Gasto borrado",
    );
  }

  function revisar(actual: GastoBote, cargar: boolean) {
    setVersion(actual.actualizadoEn);
    if (cargar) setBorrador(campos(actual));
    setConflicto(null);
    setError("");
  }

  return (
    <Dialog
      open
      onClose={cerrar}
      title={gasto ? "Editar gasto" : "Anotar gasto"}
      pending={ocupada !== null}
      mobilePresentation="sheet"
    >
      <form className={styles.alta} aria-label="Gasto del bote" onSubmit={(e) => void enviar(e)}>
        <Field
          label="Importe (€)"
          inputMode="decimal"
          value={borrador.importe}
          onChange={(e) => setBorrador({ ...borrador, importe: e.target.value })}
          disabled={Boolean(ocupada)}
        />
        <Field
          label="Motivo"
          value={borrador.concepto}
          onChange={(e) => setBorrador({ ...borrador, concepto: e.target.value })}
          disabled={Boolean(ocupada)}
        />
        <Field
          label="Fecha"
          type="date"
          value={borrador.fecha}
          onChange={(e) => setBorrador({ ...borrador, fecha: e.target.value })}
          disabled={Boolean(ocupada)}
        />
        <Field
          label="Nota (opcional)"
          value={borrador.nota}
          onChange={(e) => setBorrador({ ...borrador, nota: e.target.value })}
          disabled={Boolean(ocupada)}
        />
        {error && (
          <p className={styles.negativo} role="alert">
            {error}
          </p>
        )}
        {conflicto && (
          <div className={styles.aviso}>
            {actual ? (
              <>
                <p>
                  <strong>Gasto actual</strong>
                </p>
                <p>
                  {actual.concepto} · {euros(actual.importeCentimos)} · {fechaVisible(actual.fecha)}
                  {actual.nota && ` · ${actual.nota}`}
                </p>
                <div className={styles.filtros}>
                  <Button variant="secondary" onClick={() => revisar(actual, true)}>
                    Cargar gasto actual
                  </Button>
                  <Button variant="secondary" onClick={() => revisar(actual, false)}>
                    Conservar mi borrador
                  </Button>
                </div>
              </>
            ) : (
              <p>Este gasto ya no está disponible en el bote.</p>
            )}
          </div>
        )}
        {confirmarBorrado ? (
          <div className={styles.aviso}>
            <p>¿Borrar este gasto del bote?</p>
            <div className={styles.filtros}>
              <Button
                variant="secondary"
                disabled={Boolean(ocupada)}
                onClick={() => setConfirmarBorrado(false)}
              >
                Cancelar
              </Button>
              <Button
                variant="danger"
                pending={ocupada === "borrando"}
                pendingLabel="Borrando…"
                onClick={borrar}
              >
                Confirmar borrado
              </Button>
            </div>
          </div>
        ) : (
          <div className={styles.filtros}>
            <Button
              type="submit"
              pending={ocupada === "guardando"}
              pendingLabel="Guardando…"
              disabled={Boolean(conflicto)}
            >
              Guardar gasto
            </Button>
            {gasto && (
              <Button
                variant="danger"
                disabled={Boolean(ocupada || conflicto)}
                onClick={() => setConfirmarBorrado(true)}
              >
                Borrar gasto
              </Button>
            )}
          </div>
        )}
      </form>
    </Dialog>
  );
}
