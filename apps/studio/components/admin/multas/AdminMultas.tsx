"use client";

import { sinConexion } from "@/lib/resultado";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/foundation/Button";
import { Dialog } from "@/components/ui/foundation/Dialog";
import { Field } from "@/components/ui/foundation/Fields";
import { useStudio } from "@/components/studio/StudioContext";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/foundation/States";
import { Tabs } from "@/components/ui/foundation/Tabs";
import { hoyLocal } from "@/lib/jornada/semana";
import {
  CATEGORIA_MULTAS,
  centimosDe,
  euros,
  resumirBote,
  errorGasto,
  type GastoBote,
  type PantallaMultas,
} from "@/lib/multas/modelo";
import { guardarGasto, borrarGasto, cargarPantallaMultas } from "@/lib/server/acciones/multas";
import styles from "./Multas.module.css";
import { ExportarMultas } from "./ExportarMultas";
import { NormasMultas } from "./NormasMultas";
import { RegistroMultas, type FeedbackMultas } from "./RegistroMultas";

const sinCeros = (centimos: number) => euros(centimos).replace(" €", "");

/**
 * Multas internas del club: se ponen desde el móvil en dos toques (quién y por qué; el importe
 * sale de las normas), se cobran y se ve el bote. Datos privados del vestuario.
 */
export default function AdminMultas({ showToast, showConfirm }: FeedbackMultas) {
  const { params } = useStudio();
  const persona = params.get("persona");
  const [pantalla, setPantalla] = useState<PantallaMultas | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pestana, setPestana] = useState("multas");

  const cargar = useCallback(async () => {
    const r = await cargarPantallaMultas().catch(sinConexion);
    if (!r.ok) return setError(r.error);
    setError(null);
    setPantalla(r.datos);
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => void cargar(), 0);
    return () => window.clearTimeout(id);
  }, [cargar]);

  if (error) {
    return (
      <ErrorState
        title="No se pudieron cargar las multas"
        detail={error}
        action={<Button onClick={() => void cargar()}>Reintentar</Button>}
      />
    );
  }
  if (!pantalla) return <LoadingState title="Cargando multas…" />;
  if (!pantalla.temporada) {
    return (
      <EmptyState
        title="No hay temporada activa."
        detail="Créala en Ajustes › Temporadas para empezar a apuntar multas."
      />
    );
  }

  return (
    <div className={styles.panel}>
      <header className={styles.cabecera}>
        <h3>
          Multas del {CATEGORIA_MULTAS} · {pantalla.temporada.nombre}
        </h3>
        <p>Registro interno del vestuario con informe descargable en PDF.</p>
      </header>
      <Tabs
        label="Multas"
        value={pestana}
        onValueChange={setPestana}
        items={[
          {
            value: "multas",
            label: "Multas",
            content: (
              <RegistroMultas
                key={persona}
                personaEnlazada={persona}
                pantalla={pantalla}
                recargar={cargar}
                showToast={showToast}
                showConfirm={showConfirm}
              />
            ),
          },
          {
            value: "resumen",
            label: "Bote",
            content: (
              <Resumen
                pantalla={pantalla}
                recargar={cargar}
                showToast={showToast}
                showConfirm={showConfirm}
              />
            ),
          },
          {
            value: "normas",
            label: "Normas",
            content: (
              <NormasMultas
                conceptos={pantalla.conceptos}
                recargar={cargar}
                showToast={showToast}
              />
            ),
          },
        ]}
      />
    </div>
  );
}

// ─── Bote ───────────────────────────────────────────────────────────────────────────────────

function Resumen({
  pantalla,
  recargar,
  showToast,
  showConfirm,
}: {
  pantalla: PantallaMultas;
  recargar: () => Promise<void>;
} & FeedbackMultas) {
  const resumen = resumirBote(pantalla.multas, pantalla.gastos);
  const [editar, setEditar] = useState<GastoBote | "nuevo" | null>(null);
  const [borrando, setBorrando] = useState(false);
  function borrar(gasto: GastoBote) {
    showConfirm(
      `¿Borrar el gasto «${gasto.concepto}» de ${euros(gasto.importeCentimos)}?`,
      async () => {
        setBorrando(true);
        try {
          const r = await borrarGasto(gasto.id).catch(sinConexion);
          if (!r.ok) return showToast(r.error, "error");
          await recargar();
          showToast("Gasto borrado");
        } finally {
          setBorrando(false);
        }
      },
    );
  }
  return (
    <div className={styles.seccion}>
      <p className={styles.cifra} data-negativa={resumen.cajaCentimos < 0}>
        <strong>{euros(resumen.cajaCentimos)}</strong>
        <span>En caja</span>
      </p>
      {resumen.cajaCentimos < 0 && (
        <p className={styles.negativo} role="status">
          Se ha gastado más de lo cobrado
        </p>
      )}
      <div className={styles.totales}>
        <div>
          <strong>{euros(resumen.cobradoCentimos)}</strong>
          <span>Cobrado</span>
        </div>
        <div>
          <strong>{euros(resumen.gastadoCentimos)}</strong>
          <span>Gastado</span>
        </div>
        <div>
          <strong>{euros(resumen.pendienteCentimos)}</strong>
          <span>Pendiente de cobrar</span>
        </div>
      </div>
      <div className={styles.filtros}>
        <Button onClick={() => setEditar("nuevo")}>Anotar gasto</Button>
        <ExportarMultas boteInicial />
      </div>
      <Dialog
        open={editar !== null}
        onClose={() => setEditar(null)}
        title={editar === "nuevo" ? "Anotar gasto" : "Editar gasto"}
        mobilePresentation="sheet"
      >
        {editar !== null && (
          <FormularioGasto
            key={editar === "nuevo" ? "nuevo" : editar.id}
            gasto={editar === "nuevo" ? null : editar}
            guardar={async () => {
              await recargar();
              setEditar(null);
              showToast("Gasto guardado");
            }}
          />
        )}
      </Dialog>
      <h4 className={styles.tituloGrupo}>Movimientos</h4>
      {resumen.movimientos.length === 0 ? (
        <p className={styles.vacio}>Todavía no hay movimientos esta temporada.</p>
      ) : (
        <ul className={styles.movimientos} aria-label="Movimientos">
          {resumen.movimientos.map((m) => (
            <li key={`${m.tipo}:${m.id}`}>
              <div className={styles.movimientoTexto}>
                <strong>{m.tipo === "cobro" ? m.persona : m.concepto}</strong>
                <span>
                  {m.fecha.split("-").reverse().join("/")} ·{" "}
                  {m.tipo === "cobro" ? `Cobro · ${m.concepto}` : "Gasto"}
                </span>
                {m.nota && <span>{m.nota}</span>}
              </div>
              <strong className={m.tipo === "gasto" ? styles.negativo : undefined}>
                {m.tipo === "cobro" ? "+" : ""}
                {euros(m.importeCentimos)}
              </strong>
              {m.tipo === "gasto" && (
                <div className={styles.movimientoAcciones}>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setEditar(pantalla.gastos.find((g) => g.id === m.id)!)}
                    aria-label={`Editar gasto: ${m.concepto}`}
                  >
                    Editar
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={borrando}
                    onClick={() => borrar(pantalla.gastos.find((g) => g.id === m.id)!)}
                    aria-label={`Borrar gasto: ${m.concepto}`}
                  >
                    Borrar
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <h4 className={styles.tituloGrupo}>Por persona</h4>
      {resumen.personas.length === 0 ? (
        <p className={styles.vacio}>Todavía no hay multas esta temporada.</p>
      ) : (
        <table className={styles.tabla} aria-label="Multas por persona">
          <thead>
            <tr>
              <th scope="col">Persona</th>
              <th scope="col">
                <abbr title="Número de multas">N.º</abbr>
              </th>
              <th scope="col">Debe</th>
              <th scope="col">Pagado</th>
            </tr>
          </thead>
          <tbody>
            {resumen.personas.map((p) => (
              <tr key={p.personaClave}>
                <th scope="row">{p.persona}</th>
                <td>{p.multas}</td>
                <td data-debe={p.pendienteCentimos > 0}>{euros(p.pendienteCentimos)}</td>
                <td>{euros(p.pagadoCentimos)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

// ─── Normas: catálogo de conceptos ──────────────────────────────────────────────────────────

function FormularioGasto({
  gasto,
  guardar,
}: {
  gasto: GastoBote | null;
  guardar: () => Promise<void>;
}) {
  const [importe, setImporte] = useState(gasto ? sinCeros(gasto.importeCentimos) : "");
  const [concepto, setConcepto] = useState(gasto?.concepto ?? "");
  const [fecha, setFecha] = useState(gasto?.fecha ?? hoyLocal());
  const [nota, setNota] = useState(gasto?.nota ?? "");
  const [error, setError] = useState<string | null>(null);
  const [ocupada, setOcupada] = useState(false);
  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    const entrada = {
      id: gasto?.id,
      actualizadoEn: gasto?.actualizadoEn,
      importeCentimos: centimosDe(importe) ?? 0,
      concepto,
      fecha,
      nota,
    };
    const fallo = errorGasto(entrada);
    if (fallo) return setError(fallo);
    setError(null);
    setOcupada(true);
    try {
      const r = await guardarGasto(entrada).catch(sinConexion);
      if (!r.ok) return setError(r.error);
      await guardar();
    } finally {
      setOcupada(false);
    }
  }
  return (
    <form className={styles.alta} aria-label="Gasto del bote" onSubmit={(e) => void enviar(e)}>
      <Field
        label="Importe (€)"
        inputMode="decimal"
        value={importe}
        onChange={(e) => setImporte(e.target.value)}
      />
      <Field label="Motivo" value={concepto} onChange={(e) => setConcepto(e.target.value)} />
      <Field label="Fecha" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
      <Field label="Nota (opcional)" value={nota} onChange={(e) => setNota(e.target.value)} />
      {error && (
        <p className={styles.negativo} role="alert">
          {error}
        </p>
      )}
      <Button type="submit" pending={ocupada} pendingLabel="Guardando…">
        Guardar gasto
      </Button>
    </form>
  );
}
