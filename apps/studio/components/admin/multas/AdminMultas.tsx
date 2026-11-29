"use client";

import { sinConexion } from "@/lib/resultado";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/foundation/Button";
import { Dialog } from "@/components/ui/foundation/Dialog";
import { Field, Select } from "@/components/ui/foundation/Fields";
import { useEsMovil } from "@/components/ui/foundation/FiltrosMovil";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/foundation/States";
import { Tabs } from "@/components/ui/foundation/Tabs";
import { hoyLocal } from "@/lib/jornada/semana";
import {
  centimosDe,
  euros,
  GRUPOS_MULTA,
  importeDeMulta,
  NOMBRE_GRUPO,
  opcionesDeTexto,
  OTRO_MOTIVO,
  resumirMultas,
  resumirBote,
  errorGasto,
  type GastoBote,
  unidadesDe,
  type ConceptoMulta,
  type Multa,
  type PantallaMultas,
} from "@/lib/multas/modelo";
import {
  cambiarPagoMulta,
  cobrarPendientesPersona,
  deshacerCobroPendientes,
  guardarGasto,
  borrarGasto,
  cargarPantallaMultas,
  guardarConcepto,
  ponerMulta,
  quitarMulta,
} from "@/lib/server/acciones/multas";
import styles from "./Multas.module.css";
import { ExportarMultas } from "./ExportarMultas";

interface Props {
  showToast: (
    msg: string,
    type?: "success" | "error",
    action?: { label: string; onClick: () => void },
  ) => void;
  showConfirm: (msg: string, onConfirm: () => void) => void;
}

const sinCeros = (centimos: number) => euros(centimos).replace(" €", "");
const fechaCorta = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;

/**
 * Multas internas del club: se ponen desde el móvil en dos toques (quién y por qué; el importe
 * sale de las normas), se cobran y se ve el bote. Datos privados del vestuario.
 */
export default function AdminMultas({ showToast, showConfirm }: Props) {
  const [pantalla, setPantalla] = useState<PantallaMultas | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pestana, setPestana] = useState("multas");

  const cargar = useCallback(async () => {
    const r = await cargarPantallaMultas();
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
        <h3>Multas · {pantalla.temporada.nombre}</h3>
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
              <Registro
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
              <Normas conceptos={pantalla.conceptos} recargar={cargar} showToast={showToast} />
            ),
          },
        ]}
      />
    </div>
  );
}

// ─── Multas: alta rápida y lista ────────────────────────────────────────────────────────────

function Registro({
  pantalla,
  recargar,
  showToast,
  showConfirm,
}: {
  pantalla: PantallaMultas;
  recargar: () => Promise<void>;
} & Props) {
  const [personaClave, setPersonaClave] = useState("");
  const [conceptoId, setConceptoId] = useState("");
  /** Motivo escrito a mano, cuando no está en las normas. */
  const [motivo, setMotivo] = useState("");
  const libre = conceptoId === OTRO_MOTIVO;
  const [unidades, setUnidades] = useState("1");
  /** Opciones marcadas del concepto («Medias 1ª», «Peto»…): cada una es una unidad. */
  const [elegidas, setElegidas] = useState<string[]>([]);
  /** Importe escrito a mano; `null` = el de las normas. */
  const [aMano, setAMano] = useState<string | null>(null);
  const [fecha, setFecha] = useState(() => hoyLocal());
  const [nota, setNota] = useState("");
  const [ocupada, setOcupada] = useState(false);
  const [cobrando, setCobrando] = useState<string | null>(null);
  // En móvil la lista va primero y el alta se abre en una hoja; en escritorio siguen juntas.
  const movil = useEsMovil();
  const [alta, setAlta] = useState(false);
  const [soloPendientes, setSoloPendientes] = useState(true);
  // La multa abierta en la hoja de detalle (para quitarla o deshacer el cobro).
  const [abiertaId, setAbiertaId] = useState<string | null>(null);
  // Las personas desplegadas en la lista.
  const [desplegadas, setDesplegadas] = useState<Set<string>>(() => new Set());
  const alternar = (clave: string) =>
    setDesplegadas((antes) => {
      const despues = new Set(antes);
      if (!despues.delete(clave)) despues.add(clave);
      return despues;
    });
  const abierta = pantalla.multas.find((m) => m.id === abiertaId) ?? null;

  const persona = pantalla.personas.find((p) => p.clave === personaClave);
  const concepto = pantalla.conceptos.find((c) => c.id === conceptoId);
  const segunNormas = concepto
    ? importeDeMulta(
        concepto,
        unidadesDe(concepto, Number(unidades), elegidas),
        Boolean(persona?.adestrador),
      )
    : null;

  const jugadores = pantalla.personas.filter((p) => p.tipo === "jugador");
  const tecnicos = pantalla.personas.filter((p) => p.tipo === "staff");
  const activos = pantalla.conceptos.filter((c) => c.activo);

  // Una fila por persona: con 60 multas la lista medía casi 4000 px en el móvil.
  const porPersona = useMemo(() => {
    const grupos = new Map<
      string,
      { persona: string; multas: Multa[]; pendientes: number; pendiente: number; cobrado: number }
    >();
    for (const m of pantalla.multas) {
      if (soloPendientes && m.pagadaEn) continue;
      const g = grupos.get(m.personaClave) ?? {
        persona: m.persona,
        multas: [],
        pendientes: 0,
        pendiente: 0,
        cobrado: 0,
      };
      g.multas.push(m);
      if (m.pagadaEn) g.cobrado += m.importeCentimos;
      else {
        g.pendientes++;
        g.pendiente += m.importeCentimos;
      }
      grupos.set(m.personaClave, g);
    }
    return [...grupos.entries()].sort(
      (a, b) => b[1].pendiente - a[1].pendiente || a[1].persona.localeCompare(b[1].persona, "es"),
    );
  }, [pantalla.multas, soloPendientes]);

  async function poner(e: React.FormEvent) {
    e.preventDefault();
    if (!personaClave) return showToast("Elige a quién.", "error");
    if (!conceptoId) return showToast("Elige el motivo de la multa.", "error");
    if (libre && !motivo.trim()) return showToast("Escribe el motivo de la multa.", "error");
    if (libre && aMano === null) return showToast("Escribe el importe de la multa.", "error");
    const importe = aMano === null ? null : centimosDe(aMano);
    if (aMano !== null && importe === null) return showToast("El importe no es válido.", "error");
    setOcupada(true);
    try {
      const r = await ponerMulta({
        personaClave,
        conceptoId,
        motivo,
        unidades: Number(unidades) || 1,
        opciones: elegidas,
        importeCentimos: importe,
        fecha,
        nota,
      });
      if (!r.ok) return showToast(r.error, "error");
      await recargar();
      showToast("Multa apuntada");
      // Se queda el motivo y la fecha: lo normal es apuntar a varios seguidos por lo mismo.
      setPersonaClave("");
      setElegidas([]);
      setAMano(null);
      setNota("");
    } finally {
      setOcupada(false);
    }
  }

  /** Cobrar avisa con «Deshacer»: un toque de más no obliga a buscar la multa en «Todas». */
  async function cobrar(multa: Multa) {
    const pagar = !multa.pagadaEn;
    const r = await cambiarPagoMulta(multa.id, pagar);
    if (!r.ok) return showToast(r.error, "error");
    await recargar();
    showToast(
      pagar
        ? `Cobrada: ${multa.persona}, ${euros(multa.importeCentimos)}`
        : "Multa otra vez pendiente",
      "success",
      {
        label: "Deshacer",
        onClick: () =>
          void cambiarPagoMulta(multa.id, !pagar)
            .catch(sinConexion)
            .then((x) => (x.ok ? recargar() : showToast(x.error, "error"))),
      },
    );
  }

  /** Todas las pendientes de una persona de una vez, con «Deshacer» para todas. */
  async function cobrarTodo(clave: string, persona: string) {
    setCobrando(clave);
    try {
      const r = await cobrarPendientesPersona(clave).catch(sinConexion);
      if (!r.ok) return showToast(r.error, "error");
      await recargar();
      if (!r.datos.ids.length) return showToast(`${persona} ya está al día.`);
      showToast(`Cobrado a ${persona}: ${euros(r.datos.importeCentimos)}`, "success", {
        label: "Deshacer",
        onClick: () =>
          void deshacerCobroPendientes(r.datos)
            .catch(sinConexion)
            .then((x) => (x.ok ? recargar() : showToast(x.error, "error"))),
      });
    } finally {
      setCobrando(null);
    }
  }

  function quitar(multa: Multa) {
    showConfirm(`¿Quitar la multa de ${multa.persona} (${multa.concepto})?`, async () => {
      const r = await quitarMulta(multa.id);
      if (!r.ok) return showToast(r.error, "error");
      setAbiertaId(null);
      await recargar();
      showToast("Multa quitada");
    });
  }

  const formulario = (
    <form className={styles.alta} onSubmit={(e) => void poner(e)} aria-label="Nueva multa">
      <Select
        label="A quién"
        value={personaClave}
        onChange={(e) => {
          setPersonaClave(e.target.value);
          setAMano(null);
        }}
      >
        <option value="">Elegir…</option>
        {jugadores.length > 0 && (
          <optgroup label="Jugadores">
            {jugadores.map((p) => (
              <option key={p.clave} value={p.clave}>
                {p.nombre} · {p.detalle}
              </option>
            ))}
          </optgroup>
        )}
        {tecnicos.length > 0 && (
          <optgroup label="Cuerpo técnico (pagan el doble)">
            {tecnicos.map((p) => (
              <option key={p.clave} value={p.clave}>
                {p.nombre} · {p.detalle}
              </option>
            ))}
          </optgroup>
        )}
      </Select>
      <Select
        label="Motivo"
        value={conceptoId}
        onChange={(e) => {
          setConceptoId(e.target.value);
          setAMano(null);
          setUnidades("1");
          setElegidas([]);
        }}
      >
        <option value="">Elegir…</option>
        {GRUPOS_MULTA.map((grupo) => (
          <optgroup key={grupo} label={NOMBRE_GRUPO[grupo]}>
            {activos
              .filter((c) => c.grupo === grupo)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre} — {euros(c.importeCentimos)}
                </option>
              ))}
          </optgroup>
        ))}
        <option value={OTRO_MOTIVO}>Otro motivo (escribirlo)…</option>
      </Select>
      {libre && (
        <Field
          label="Motivo de la multa"
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          placeholder="Non poñer bote no bar…"
        />
      )}
      {concepto?.porUnidad && concepto.opciones.length > 0 && (
        <fieldset className={styles.opciones}>
          <legend>Qué falta ({euros(concepto.importeCentimos)} cada una)</legend>
          {concepto.opciones.map((opcion) => {
            const marcada = elegidas.includes(opcion);
            return (
              <Button
                key={opcion}
                size="sm"
                variant={marcada ? "primary" : "secondary"}
                aria-pressed={marcada}
                onClick={() => {
                  setAMano(null);
                  setElegidas(
                    marcada ? elegidas.filter((o) => o !== opcion) : [...elegidas, opcion],
                  );
                }}
              >
                {opcion}
              </Button>
            );
          })}
        </fieldset>
      )}
      <div className={styles.importes}>
        {concepto?.porUnidad && concepto.opciones.length === 0 && (
          <Field
            label="Unidades"
            type="number"
            min={1}
            inputMode="numeric"
            value={unidades}
            onChange={(e) => {
              setUnidades(e.target.value);
              setAMano(null);
            }}
          />
        )}
        <Field
          label="Importe (€)"
          inputMode="decimal"
          value={aMano ?? (segunNormas === null ? "" : sinCeros(segunNormas))}
          onChange={(e) => setAMano(e.target.value)}
          hint={
            persona?.adestrador && aMano === null && concepto
              ? "Cuerpo técnico: el doble."
              : undefined
          }
        />
        <Field label="Fecha" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
      </div>
      <Field
        label="Nota (opcional)"
        value={nota}
        onChange={(e) => setNota(e.target.value)}
        placeholder="Partido contra…, detalle…"
      />
      <Button type="submit" pending={ocupada} pendingLabel="Apuntando…">
        Poner multa
      </Button>
    </form>
  );

  const nueva = movil ? (
    <>
      <div className={styles.nueva}>
        <Button onClick={() => setAlta(true)}>Nueva multa</Button>
      </div>
      <Dialog
        open={alta}
        onClose={() => setAlta(false)}
        title="Nueva multa"
        mobilePresentation="sheet"
      >
        {formulario}
      </Dialog>
    </>
  ) : (
    formulario
  );

  const sinCobrar = pantalla.multas.filter((m) => !m.pagadaEn);
  const pendienteCentimos = resumirMultas(pantalla.multas).pendienteCentimos;

  return (
    <div className={styles.seccion}>
      <div className={styles.multasListado}>
        {sinCobrar.length > 0 && (
          <p className={styles.cifra}>
            <strong>{euros(pendienteCentimos)}</strong>
            <span>
              pendiente de cobrar · {sinCobrar.length} {sinCobrar.length === 1 ? "multa" : "multas"}
            </span>
          </p>
        )}

        <div className={styles.filtros}>
          <div className={styles.segmento} role="group" aria-label="Qué multas se ven">
            <button
              type="button"
              aria-pressed={soloPendientes}
              onClick={() => setSoloPendientes(true)}
            >
              Pendientes
            </button>
            <button
              type="button"
              aria-pressed={!soloPendientes}
              onClick={() => setSoloPendientes(false)}
            >
              Todas
            </button>
          </div>
          <ExportarMultas estadoInicial={soloPendientes ? "pendientes" : "todas"} />
        </div>

        {porPersona.length === 0 ? (
          <p className={styles.vacio}>
            {pantalla.multas.length === 0
              ? "Todavía no hay multas esta temporada."
              : "No hay multas con ese filtro."}
          </p>
        ) : (
          <ul className={styles.grupos} aria-label="Multas por persona">
            {porPersona.map(([clave, g]) => (
              <li key={clave}>
                <div className={styles.grupoPersona}>
                  <button
                    type="button"
                    className={styles.cabeceraGrupo}
                    aria-expanded={desplegadas.has(clave)}
                    onClick={() => alternar(clave)}
                  >
                    <span className={styles.quien}>
                      <strong>{g.persona}</strong>
                      <span>
                        {g.multas.length} {g.multas.length === 1 ? "multa" : "multas"}
                      </span>
                    </span>
                    <span className={styles.importe}>
                      {soloPendientes
                        ? euros(g.pendiente)
                        : g.pendiente > 0
                          ? `Pendiente ${euros(g.pendiente)}`
                          : "Al día"}
                    </span>
                  </button>
                  {desplegadas.has(clave) && (!soloPendientes || g.pendientes > 1) && (
                    <div className={styles.cobrarTodo}>
                      {!soloPendientes && (
                        <span className={styles.nota}>Cobrado {euros(g.cobrado)}</span>
                      )}
                      {g.pendientes > 1 && (
                        <Button
                          size="sm"
                          disabled={cobrando !== null && cobrando !== clave}
                          pending={cobrando === clave}
                          pendingLabel="Cobrando…"
                          onClick={() => void cobrarTodo(clave, g.persona)}
                        >
                          Cobrar todo ({euros(g.pendiente)})
                        </Button>
                      )}
                    </div>
                  )}
                  {desplegadas.has(clave) && (
                    <ul className={styles.lista} aria-label={`Multas de ${g.persona}`}>
                      {g.multas.map((m) => (
                        <li key={m.id} data-pagada={Boolean(m.pagadaEn)}>
                          <button
                            type="button"
                            className={styles.quien}
                            aria-haspopup="dialog"
                            aria-label={`Ver la multa de ${m.persona}: ${m.concepto}`}
                            onClick={() => setAbiertaId(m.id)}
                          >
                            <strong>{m.concepto}</strong>
                            <span>
                              {fechaCorta(m.fecha)}
                              {m.nota ? ` · ${m.nota}` : ""}
                            </span>
                          </button>
                          <span className={styles.importe}>{euros(m.importeCentimos)}</span>
                          <div className={styles.accionesFila}>
                            <Button
                              size="sm"
                              disabled={cobrando === clave}
                              variant={m.pagadaEn ? "ghost" : "secondary"}
                              aria-pressed={Boolean(m.pagadaEn)}
                              aria-label={
                                m.pagadaEn
                                  ? `Pagada: ${m.persona}, ${m.concepto}. Volver a pendiente`
                                  : `Cobrar a ${m.persona}: ${m.concepto}`
                              }
                              onClick={() => void cobrar(m)}
                            >
                              {m.pagadaEn ? `Pagada ${fechaCorta(m.pagadaEn)}` : "Cobrar"}
                            </Button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
      {!movil && (
        <section className={styles.altaLateral} aria-labelledby="multas-alta">
          <h4 id="multas-alta">Nueva multa</h4>
          {nueva}
        </section>
      )}
      {movil && nueva}

      <Dialog
        open={abierta !== null}
        onClose={() => setAbiertaId(null)}
        title={abierta ? abierta.persona : "Multa"}
        closeLabel="Cerrar multa"
        mobilePresentation="sheet"
      >
        {abierta && (
          <div className={styles.detalle}>
            <p className={styles.detalleImporte}>{euros(abierta.importeCentimos)}</p>
            <dl>
              <div>
                <dt>Motivo</dt>
                <dd>{abierta.concepto}</dd>
              </div>
              <div>
                <dt>Fecha</dt>
                <dd>{fechaCorta(abierta.fecha)}</dd>
              </div>
              <div>
                <dt>Estado</dt>
                <dd>
                  {abierta.pagadaEn ? `Pagada el ${fechaCorta(abierta.pagadaEn)}` : "Pendiente"}
                </dd>
              </div>
              {abierta.nota && (
                <div>
                  <dt>Nota</dt>
                  <dd>{abierta.nota}</dd>
                </div>
              )}
            </dl>
            <div className={styles.detalleAcciones}>
              <Button variant="secondary" onClick={() => void cobrar(abierta)}>
                {abierta.pagadaEn ? "Volver a pendiente" : "Cobrar"}
              </Button>
              <Button
                variant="danger"
                aria-label={`Quitar la multa de ${abierta.persona}: ${abierta.concepto}`}
                onClick={() => quitar(abierta)}
              >
                Quitar multa
              </Button>
            </div>
          </div>
        )}
      </Dialog>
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
} & Props) {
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

function Normas({
  conceptos,
  recargar,
  showToast,
}: {
  conceptos: ConceptoMulta[];
  recargar: () => Promise<void>;
  showToast: Props["showToast"];
}) {
  return (
    <div className={styles.seccion}>
      <p className={styles.nota}>
        Cambiar una norma no cambia las multas ya puestas. El cuerpo técnico paga el doble.
      </p>
      {GRUPOS_MULTA.map((grupo) => (
        <section key={grupo} aria-label={NOMBRE_GRUPO[grupo]}>
          <h4 className={styles.tituloGrupo}>{NOMBRE_GRUPO[grupo]}</h4>
          <ul className={styles.normas}>
            {conceptos
              .filter((c) => c.grupo === grupo)
              .map((c) => (
                <FilaConcepto key={c.id} concepto={c} recargar={recargar} showToast={showToast} />
              ))}
            <FilaConcepto
              key={`nuevo-${grupo}-${conceptos.length}`}
              concepto={{
                id: "",
                nombre: "",
                grupo,
                importeCentimos: 0,
                porUnidad: false,
                opciones: [],
                activo: true,
              }}
              recargar={recargar}
              showToast={showToast}
            />
          </ul>
        </section>
      ))}
    </div>
  );
}

function FilaConcepto({
  concepto,
  recargar,
  showToast,
}: {
  concepto: ConceptoMulta;
  recargar: () => Promise<void>;
  showToast: Props["showToast"];
}) {
  const nuevo = concepto.id === "";
  const inicial = {
    nombre: concepto.nombre,
    importe: nuevo ? "" : sinCeros(concepto.importeCentimos),
    porUnidad: concepto.porUnidad,
    opciones: concepto.opciones.join(", "),
    activo: concepto.activo,
  };
  const [borrador, setBorrador] = useState(inicial);
  const [ocupada, setOcupada] = useState(false);
  const sucio = JSON.stringify(borrador) !== JSON.stringify(inicial);
  const etiqueta = nuevo ? `nuevo concepto de ${NOMBRE_GRUPO[concepto.grupo]}` : concepto.nombre;

  async function guardar() {
    const importeCentimos = centimosDe(borrador.importe);
    if (importeCentimos === null) return showToast("El importe no es válido.", "error");
    setOcupada(true);
    try {
      const r = await guardarConcepto({
        id: concepto.id || undefined,
        nombre: borrador.nombre,
        grupo: concepto.grupo,
        importeCentimos,
        porUnidad: borrador.porUnidad,
        opciones: opcionesDeTexto(borrador.opciones),
        activo: borrador.activo,
      });
      if (!r.ok) return showToast(r.error, "error");
      await recargar();
      showToast(nuevo ? "Concepto añadido" : "Norma guardada");
    } finally {
      setOcupada(false);
    }
  }

  return (
    <li data-inactivo={!borrador.activo}>
      <input
        className={styles.normaNombre}
        aria-label={`Nombre: ${etiqueta}`}
        placeholder={nuevo ? "Añadir concepto…" : undefined}
        value={borrador.nombre}
        onChange={(e) => setBorrador({ ...borrador, nombre: e.target.value })}
      />
      <input
        className={styles.normaImporte}
        aria-label={`Importe en euros: ${etiqueta}`}
        inputMode="decimal"
        placeholder="€"
        value={borrador.importe}
        onChange={(e) => setBorrador({ ...borrador, importe: e.target.value })}
      />
      <label className={styles.casilla}>
        <input
          type="checkbox"
          checked={borrador.porUnidad}
          onChange={(e) => setBorrador({ ...borrador, porUnidad: e.target.checked })}
        />
        por unidad
      </label>
      {borrador.porUnidad && (
        <input
          className={styles.normaOpciones}
          aria-label={`Opciones para marcar, separadas por comas: ${etiqueta}`}
          placeholder="Opciones para marcar, separadas por comas (Medias 1ª, Peto…)"
          value={borrador.opciones}
          onChange={(e) => setBorrador({ ...borrador, opciones: e.target.value })}
        />
      )}
      {!nuevo && (
        <label className={styles.casilla}>
          <input
            type="checkbox"
            checked={borrador.activo}
            onChange={(e) => setBorrador({ ...borrador, activo: e.target.checked })}
          />
          en uso
        </label>
      )}
      <Button
        size="sm"
        variant={sucio ? "primary" : "secondary"}
        disabled={!sucio || !borrador.nombre.trim()}
        pending={ocupada}
        pendingLabel="…"
        aria-label={`${nuevo ? "Añadir" : "Guardar"}: ${etiqueta}`}
        onClick={() => void guardar()}
      >
        {nuevo ? "Añadir" : "Guardar"}
      </Button>
    </li>
  );
}
