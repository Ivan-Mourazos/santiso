"use client";
import { diaCorto } from "@/lib/jornada/fecha";
import { MarcaBaja } from "./MarcaBaja";

import { DisciplinaPendiente } from "@/components/admin/liga/AvisosPartido";
import {
  startTransition,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  ViewTransition,
} from "react";
import { useStudio } from "@/components/studio/StudioContext";
import { Button } from "@/components/ui/foundation/Button";
import { Field, Select } from "@/components/ui/foundation/Fields";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/foundation/States";
import type { JugadorDto } from "@/lib/dto";
import { cambiarParametros } from "@/lib/navigation/contexto";
import {
  ETIQUETAS_POSICION,
  FILTRO_VACIO,
  compararPorDorsal,
  filtrarJugadores,
  nombreDePuesto,
  POSICIONES,
  type FiltroJugadores,
} from "@/lib/plantilla/modelo";
import {
  cargarCandidatosJugadores,
  cargarPlantilla,
  consultarSeniorAnterior,
  incorporarAlSeniorActual,
  incorporarJugadores,
  quitarJugadorDeTemporada,
} from "@/lib/server/acciones/jugadores";
import { useCompeticiones } from "@/lib/useCompeticiones";
import Link from "next/link";
import { lineaDe } from "@/lib/cartel2/tactica";
import type { Posicion } from "@santiso/domain";

import BarraTemporada from "./plantilla/BarraTemporada";
import EditorJugador from "./plantilla/EditorJugador";
import IncorporarDeTemporada, { type Elegido } from "./plantilla/IncorporarDeTemporada";
import PlantillaFrenteActas from "./plantilla/PlantillaFrenteActas";
import styles from "./plantilla/Plantilla.module.css";

interface AdminPlayersProps {
  showToast: (msg: string, type?: "success" | "error") => void;
  showConfirm: (msg: string, onConfirm: () => void) => void;
  categoria: string;
}

/** Qué tiene abierto el editor. `clave` cambia en cada apertura para montarlo de cero. */
type EstadoEditor = { clave: number; jugador: JugadorDto | null } | null;
type EstadoAnterior =
  | { estado: "cargando" | "error" }
  | { estado: "listo"; datos: Awaited<ReturnType<typeof consultarSeniorAnterior>> };

const nombrePosicion = (posicion: string | null) =>
  posicion ? (ETIQUETAS_POSICION[posicion as keyof typeof ETIQUETAS_POSICION] ?? posicion) : "—";

/** Fuera de la ficha, cada jugador sale por su apodo; el nombre completo, solo si no tiene. */
function apodo(j: { nombre: string; apodo: string | null }) {
  return j.apodo?.trim() || j.nombre;
}

export default function AdminPlayers({ showToast, showConfirm, categoria }: AdminPlayersProps) {
  const { params, setParams } = useStudio();
  // La temporada que se consulta sale de la URL (`?temporada=`); sin ella, la activa.
  const {
    temporadas,
    selectedSeasonId: temporadaId,
    loadingCompeticiones,
    errorCompeticiones,
    loadCompeticiones,
  } = useCompeticiones(undefined, true);
  const temporadaNombre = temporadas.find((t) => t.id === temporadaId)?.nombre ?? "";

  const [datos, setDatos] = useState<Awaited<ReturnType<typeof cargarPlantilla>> | null>(null);
  const jugadores = useMemo(() => datos?.filas.map((f) => f.jugador) ?? [], [datos]);
  const porId = useMemo(() => new Map(datos?.filas.map((f) => [f.jugador.id, f])), [datos]);
  const competicion = params.get("torneo") || undefined;
  const orden = params.get("orden") || "Línea";
  const editable =
    categoria === "Senior" && temporadas.some((t) => t.id === temporadaId && t.activa);

  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [candidatos, setCandidatos] = useState<{ origen: string; jugadores: JugadorDto[] } | null>(
    null,
  );
  const [cargandoCandidatos, setCargandoCandidatos] = useState(false);
  const [estadoAnterior, setEstadoAnterior] = useState<EstadoAnterior | null>(null);
  const anterior = estadoAnterior?.estado === "listo" ? estadoAnterior.datos : null;
  const [incorporando, setIncorporando] = useState(false);
  const [otrasCategorias, setOtrasCategorias] = useState(false);
  const [filtro, setFiltro] = useState<FiltroJugadores>({
    ...FILTRO_VACIO,
    texto: params.get("buscar") ?? "",
    posicion: params.get("puesto") ?? "",
    soloSinFoto: params.has("sinfoto"),
  });
  const [masFiltros, setMasFiltros] = useState(false);
  const [editor, setEditor] = useState<EstadoEditor>(null);

  // Cada carga lleva un número: si llega tarde la respuesta de una carga anterior, se descarta.
  const generacion = useRef(0);

  async function cargarAnterior() {
    if (estadoAnterior?.estado === "cargando") return;
    setEstadoAnterior({ estado: "cargando" });
    try {
      const datos = await consultarSeniorAnterior();
      setEstadoAnterior({ estado: "listo", datos });
    } catch (error) {
      console.error(error);
      setEstadoAnterior({ estado: "error" });
    }
  }

  const fetchJugadores = useCallback(async () => {
    if (!temporadaId) return;
    const esta = ++generacion.current;
    setCargando(true);
    try {
      const lista = await cargarPlantilla(categoria, temporadaId, competicion);
      if (esta !== generacion.current) return;
      setDatos(lista);
      setErrorCarga(null);
    } catch (err) {
      console.error(err);
      if (esta === generacion.current) {
        setErrorCarga(
          "No se pudo cargar la plantilla. Comprueba la conexión e inténtalo de nuevo.",
        );
      }
    } finally {
      if (esta === generacion.current) setCargando(false);
    }
  }, [categoria, temporadaId, competicion]);

  const fetchCandidatos = useCallback(
    async (todasLasCategorias: boolean) => {
      if (!temporadaId) return;
      setCargandoCandidatos(true);
      try {
        const r = await cargarCandidatosJugadores(categoria, temporadaId, !todasLasCategorias);
        setCandidatos(r.origen ? { origen: r.origen.nombre, jugadores: r.jugadores } : null);
      } catch (err) {
        // Un fallo aquí no bloquea la pantalla: solo desaparece el botón de incorporar.
        console.error(err);
        setCandidatos(null);
      } finally {
        setCargandoCandidatos(false);
      }
    },
    [categoria, temporadaId],
  );

  useEffect(() => {
    const id = window.setTimeout(() => {
      void fetchJugadores();
    }, 0);
    return () => window.clearTimeout(id);
  }, [fetchJugadores]);

  useEffect(() => {
    if (!editable) return;
    const id = window.setTimeout(() => void fetchCandidatos(false), 0);
    return () => window.clearTimeout(id);
  }, [editable, fetchCandidatos]);

  const linea = (j: JugadorDto) => lineaDe(j.posicion as Posicion | null) ?? "—";
  const visibles = filtrarJugadores(jugadores, filtro).sort((a, b) => {
    if (orden === "Dorsal") return compararPorDorsal(a, b);
    const lineas = ["POR", "DEF", "MED", "DEL", "—"];
    if (orden === "Línea") return lineas.indexOf(linea(a)) - lineas.indexOf(linea(b));
    if (orden === "Tarjetas") {
      const total = (j: JugadorDto) => {
        const cifras = porId.get(j.id)?.cifras;
        return cifras?.amarillas == null && cifras?.rojas == null
          ? -1
          : (cifras?.amarillas ?? 0) + (cifras?.rojas ?? 0);
      };
      return total(b) - total(a);
    }
    const clave = ({ PJ: "partidosJugados", Goles: "goles", Tarjetas: "amarillas" } as const)[
      orden as "PJ" | "Goles" | "Tarjetas"
    ];
    return clave
      ? (porId.get(b.id)?.cifras?.[clave] ?? -1) - (porId.get(a.id)?.cifras?.[clave] ?? -1)
      : 0;
  });
  useEffect(() => {
    if (!datos) return;
    const id = sessionStorage.getItem("plantilla-fila");
    const fila = id ? document.getElementById(`fila-${id}`) : null;
    if (fila) {
      const main = fila.closest("main");
      const scroll =
        main && main.scrollHeight > main.clientHeight ? main : document.scrollingElement;
      const altura = Number(sessionStorage.getItem("plantilla-altura"));
      scroll?.scrollBy({ top: fila.getBoundingClientRect().top - altura, behavior: "instant" });
    }
    sessionStorage.removeItem("plantilla-fila");
    sessionStorage.removeItem("plantilla-altura");
  }, [datos]);
  const dorsalesOcupados = useMemo(() => {
    const mapa = new Map<number, string>();
    for (const j of jugadores) if (j.dorsal !== null) mapa.set(j.dorsal, j.nombre);
    return mapa;
  }, [jugadores]);
  const candidatosDialogo = useMemo(
    () =>
      (candidatos?.jugadores ?? []).map((j) => ({
        clave: j.inscripcion_id,
        nombre: apodo(j),
        detalle: [j.categoria !== categoria ? j.categoria : null, j.posicion]
          .filter(Boolean)
          .join(" · "),
        foto_url: j.foto_url,
        dorsal: j.dorsal,
      })),
    [candidatos, categoria],
  );
  const hayCandidatos = (candidatos?.jugadores.length ?? 0) > 0;

  const abrirEditor = (jugador: JugadorDto | null) => setEditor({ clave: Date.now(), jugador });

  async function handleIncorporar(elegidos: Elegido[]) {
    const porClave = new Map((candidatos?.jugadores ?? []).map((j) => [j.inscripcion_id, j]));
    const resultado = await incorporarJugadores({
      temporadaId,
      categoria,
      jugadores: elegidos.flatMap((e) => {
        const jugador = porClave.get(e.clave);
        return jugador
          ? [{ jugadorId: jugador.id, desdeInscripcionId: e.clave, dorsal: e.dorsal }]
          : [];
      }),
    });
    if (!resultado.ok) {
      showToast(resultado.error, "error");
      return;
    }
    showToast(`${resultado.datos} jugador(es) añadidos a ${temporadaNombre}`);
    setIncorporando(false);
    setOtrasCategorias(false);
    void fetchJugadores();
    void fetchCandidatos(false);
  }

  function handleQuitar(jugador: JugadorDto) {
    showConfirm(
      `¿Quitar a ${jugador.nombre} de la plantilla de ${temporadaNombre}? Sus partidos y sus otras temporadas no se tocan.`,
      async () => {
        const resultado = await quitarJugadorDeTemporada(jugador.inscripcion_id);
        if (!resultado.ok) {
          showToast(resultado.error, "error");
          return;
        }
        showToast(`${jugador.nombre} ya no está en ${temporadaNombre}`);
        void fetchJugadores();
        void fetchCandidatos(false);
      },
    );
  }

  const listo = Boolean(temporadaId) && !errorCompeticiones && !errorCarga;

  let contenido: React.ReactNode;
  if (errorCompeticiones) {
    contenido = (
      <ErrorState
        title="No se pudieron cargar las temporadas"
        detail={errorCompeticiones}
        action={<Button onClick={() => void loadCompeticiones()}>Reintentar</Button>}
      />
    );
  } else if (!loadingCompeticiones && temporadas.length === 0) {
    contenido = (
      <EmptyState
        title="Todavía no hay ninguna temporada."
        detail="Crea la temporada en Más › Club › Temporadas."
      />
    );
  } else if (errorCarga) {
    contenido = (
      <ErrorState
        title="No se pudo cargar la plantilla"
        detail={errorCarga}
        action={<Button onClick={() => void fetchJugadores()}>Reintentar</Button>}
      />
    );
  } else if (!temporadaId || (cargando && jugadores.length === 0)) {
    contenido = <LoadingState title="Cargando jugadores…" />;
  } else if (jugadores.length === 0) {
    contenido = (
      <EmptyState
        title={`Todavía no hay jugadores en ${categoria} ${temporadaNombre}.`}
        detail={
          hayCandidatos
            ? `Trae a quien sigue de ${candidatos?.origen} y da de alta a los nuevos.`
            : "Da de alta a los jugadores de esta temporada."
        }
        action={
          editable && (
            <div className={styles.acciones}>
              {hayCandidatos && (
                <Button onClick={() => setIncorporando(true)}>
                  Añadir de {candidatos?.origen}
                </Button>
              )}
              <Button variant="secondary" onClick={() => abrirEditor(null)}>
                Añadir jugador
              </Button>
            </div>
          )
        }
      />
    );
  } else {
    contenido = (
      <>
        {datos?.filas.some((f) => f.baja) && (
          <section className={styles.bajasActuales} aria-label="Bajas actuales">
            <h3>Bajas actuales</h3>
            {datos.filas.map(
              ({ jugador, baja }) =>
                baja && (
                  <Link
                    key={jugador.id}
                    href={`/admin/jugador?id=${encodeURIComponent(jugador.id)}&origen=${categoria === "Senior" ? "equipo" : "veteranos"}`}
                  >
                    <span>
                      <strong>{apodo(jugador)}</strong> <MarcaBaja marca={baja} />
                    </span>
                    {baja.nota && <span className={styles.notaBaja}>{baja.nota}</span>}
                    <small>
                      desde {diaCorto(baja.desde, "fecha")} · {baja.dias}{" "}
                      {baja.dias === 1 ? "día" : "días"}
                      {baja.hasta && (
                        <>
                          {" "}
                          · {baja.lesion ? "vuelta prevista" : "hasta"}{" "}
                          {diaCorto(baja.hasta, "fecha")}
                        </>
                      )}
                    </small>
                    {baja.superada && (
                      <small className={styles.previstaSuperada}>Vuelta prevista superada</small>
                    )}
                  </Link>
                ),
            )}
          </section>
        )}
        <div
          className={styles.herramientas}
          role="search"
          aria-label="Filtrar la plantilla"
          data-mas={masFiltros}
        >
          <div className={styles.busquedaFila}>
            <Field
              label="Buscar"
              type="search"
              placeholder="Nombre, apodo o dorsal"
              value={filtro.texto}
              onChange={(e) => setFiltro((f) => ({ ...f, texto: e.target.value }))}
            />
            {listo && editable && (
              <Button
                size="sm"
                className={styles.altaMovil}
                aria-label="Añadir jugador"
                onClick={() => abrirEditor(null)}
              >
                + Jugador
              </Button>
            )}
          </div>
          <div className={styles.filtroExtra}>
            <Select
              label="Posición"
              value={filtro.posicion}
              onChange={(e) => setFiltro((f) => ({ ...f, posicion: e.target.value }))}
            >
              <option value="">Todas</option>
              {POSICIONES.map((p) => (
                <option key={p} value={p}>
                  {ETIQUETAS_POSICION[p]}
                </option>
              ))}
            </Select>
          </div>
          {(datos?.competiciones.length ?? 0) > 1 && (
            <div className={styles.filtroExtra}>
              <Select
                label="Competición"
                value={competicion ?? ""}
                onChange={(e) => setParams({ torneo: e.target.value || null }, true)}
              >
                <option value="">Todas</option>
                {datos?.competiciones.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.nombre}
                  </option>
                ))}
              </Select>
            </div>
          )}
          <label className={`${styles.casilla} ${styles.filtroExtra}`}>
            <input
              type="checkbox"
              className={styles.check}
              checked={filtro.soloSinFoto}
              onChange={(e) => setFiltro((f) => ({ ...f, soloSinFoto: e.target.checked }))}
            />
            Solo sin foto
          </label>
          <div className={styles.barraOrden}>
            <div className={styles.orden} role="group" aria-label="Orden de plantilla">
              {["Línea", "PJ", "Goles", "Tarjetas", "Dorsal"].map((o) => (
                <button
                  key={o}
                  type="button"
                  aria-pressed={orden === o}
                  onClick={() => startTransition(() => void setParams({ orden: o }, true))}
                >
                  {orden === o && (
                    <ViewTransition
                      name="indicador-orden-plantilla"
                      share="indicador-subnav"
                      default="none"
                    >
                      <span className={styles.ordenIndicador} aria-hidden="true" />
                    </ViewTransition>
                  )}
                  <span>{o}</span>
                </button>
              ))}
            </div>
            <div className={styles.resumenFiltros}>
              <p className={styles.contador} role="status">
                {visibles.length === jugadores.length
                  ? `${jugadores.length} jugadores`
                  : `${visibles.length} de ${jugadores.length} jugadores`}
              </p>
              {/* Ficha del club: Directiva de la temporada, escudo y colores. */}
              <Link
                className={styles.fichaEquipo}
                href={`/admin/equipo?categoria=${encodeURIComponent(categoria)}`}
                transitionTypes={["nav-forward"]}
              >
                UD Santiso
              </Link>
              {/* Solo en móvil: temporada, competición y filtros extra se pliegan para empezar antes. */}
              <button
                type="button"
                className={styles.masFiltros}
                aria-expanded={masFiltros}
                onClick={() => setMasFiltros((v) => !v)}
              >
                {masFiltros ? "Menos filtros" : "Más filtros"}
              </button>
            </div>
          </div>
        </div>
        {visibles.length === 0 ? (
          <EmptyState
            title="Ningún jugador coincide con la búsqueda."
            action={
              <Button variant="secondary" onClick={() => setFiltro(FILTRO_VACIO)}>
                Quitar filtros
              </Button>
            }
          />
        ) : (
          <div className={styles.tablaSuperficie}>
            <table
              className={styles.fantasy}
              aria-label={`Plantilla ${categoria} ${temporadaNombre}`}
            >
              <caption>Según actas</caption>
              <thead>
                <tr>
                  <th>
                    <abbr title="Dorsal">#</abbr>
                  </th>
                  <th>Jugador</th>
                  <th>PJ</th>
                  <th>G</th>
                  <th>TA</th>
                  <th className={orden === "Tarjetas" ? undefined : styles.amplia}>TR</th>
                  <th className={styles.amplia}>Conv.</th>
                  <th className={styles.amplia}>G. propia</th>
                </tr>
              </thead>
              <tbody>
                {visibles.map((j) => {
                  const f = porId.get(j.id);
                  const estado =
                    f?.disciplina.find(
                      (d) => d.situacion === "expulsado" || d.situacion === "sancionado",
                    ) ?? f?.disciplina.find((d) => d.situacion);
                  return (
                    <tr key={j.id}>
                      <td className={styles.dorsal} data-linea={linea(j)}>
                        {j.dorsal ?? "—"}
                      </td>
                      <td>
                        <Link
                          className={styles.filaFantasy}
                          href={`/admin/jugador?id=${encodeURIComponent(j.id)}&origen=${categoria === "Senior" ? "equipo" : "veteranos"}`}
                          onClick={(event) => {
                            const url = new URL(location.href);
                            url.search = cambiarParametros(url.searchParams, {
                              buscar: filtro.texto.trim(),
                              puesto: filtro.posicion,
                              sinfoto: filtro.soloSinFoto ? "1" : null,
                            }).toString();
                            history.replaceState(history.state, "", url);
                            sessionStorage.setItem("plantilla-fila", j.id);
                            sessionStorage.setItem(
                              "plantilla-altura",
                              String(event.currentTarget.getBoundingClientRect().top),
                            );
                          }}
                          id={`fila-${j.id}`}
                          aria-label={`Ver ficha de ${apodo(j)}`}
                          transitionTypes={["nav-forward"]}
                        >
                          <span>
                            <strong>{apodo(j)}</strong>{" "}
                            {j.capitania === 1 && <b aria-label="Capitán">Ⓒ</b>}{" "}
                            <MarcaBaja marca={f?.baja} corta />
                            <span className={styles.detalleJugador}>
                              <small title={nombrePosicion(j.posicion)}>
                                {nombreDePuesto(j.posicion)}
                              </small>
                              {estado && (
                                <small data-estado={estado.situacion} title={estado.motivo}>
                                  ⚑ {estado.situacion}
                                  {estado.situacion === "apercibido" &&
                                    ` ${estado.enCiclo}/${estado.ciclo}`}
                                </small>
                              )}
                            </span>
                          </span>
                        </Link>
                      </td>
                      <td>
                        {f?.cifras?.partidosJugados ?? "—"}
                        {f?.cifras?.titularidades != null &&
                          (f.cifras.partidosJugados ?? 0) > 0 && (
                            <small>{f.cifras.titularidades} tit.</small>
                          )}
                      </td>
                      <td>{f?.cifras?.goles ?? "—"}</td>
                      <td>{f?.cifras?.amarillas ?? "—"}</td>
                      <td className={orden === "Tarjetas" ? undefined : styles.amplia}>
                        {f?.cifras?.rojas ?? "—"}
                      </td>
                      <td className={styles.amplia}>{f?.cifras?.convocados ?? "—"}</td>
                      <td className={styles.amplia}>{f?.cifras?.golesPropia ?? "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </>
    );
  }

  return (
    <div
      className={styles.panel}
      data-mas={masFiltros}
      data-con-jugadores={jugadores.length > 0 || undefined}
    >
      <div className={styles.cabecera}>
        <div>
          <h3>Plantilla {categoria}</h3>
          <p>Jugadores, dorsales, posiciones y fotos de la temporada elegida.</p>
        </div>
        <div className={styles.temporada}>
          <BarraTemporada
            soloConsulta
            temporadas={temporadas}
            seleccionada={temporadaId}
            onCambiar={(id) => setParams({ temporada: id, torneo: null })}
          />
        </div>
        {listo && editable && jugadores.length > 0 && (
          <div className={styles.acciones}>
            {hayCandidatos && (
              <Button variant="secondary" size="sm" onClick={() => setIncorporando(true)}>
                Añadir de {candidatos?.origen}
              </Button>
            )}
            <Button
              size="sm"
              className={styles.altaEscritorio}
              aria-label="Añadir jugador"
              onClick={() => abrirEditor(null)}
            >
              + Jugador
            </Button>
          </div>
        )}
      </div>

      {editable && (
        <details
          className={styles.temporadaAnterior}
          onToggle={(e) => {
            if (e.currentTarget.open) void cargarAnterior();
          }}
        >
          <summary>Temporada anterior</summary>
          {estadoAnterior?.estado === "error" ? (
            <ErrorState
              title="No se pudo consultar la temporada anterior"
              detail="Comprueba la conexión e inténtalo de nuevo."
              action={<Button onClick={() => void cargarAnterior()}>Reintentar</Button>}
            />
          ) : !estadoAnterior || estadoAnterior.estado === "cargando" ? (
            <p role="status">Cargando temporada anterior…</p>
          ) : anterior ? (
            <section aria-label={anterior.curso}>
              <h4>{anterior.curso}</h4>
              {anterior.personas.length === 0 && (
                <p>Sin inscripciones ni convocatorias registradas.</p>
              )}
              {anterior.personas.map((j) => (
                <p key={j.id}>
                  <Link href={`/admin/jugador?id=${encodeURIComponent(j.id)}&origen=equipo`}>
                    {j.nombre}
                  </Link>{" "}
                  {j.inscrito ? (
                    "Ya inscrito"
                  ) : (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={async () => {
                        const r = await incorporarAlSeniorActual(j.id);
                        if (!r.ok) return showToast(r.error, "error");
                        await Promise.all([
                          cargarAnterior(),
                          fetchJugadores(),
                          fetchCandidatos(false),
                        ]);
                      }}
                    >
                      Incorporar al Senior actual
                    </Button>
                  )}
                </p>
              ))}
            </section>
          ) : (
            <p>No hay datos de la temporada anterior.</p>
          )}
        </details>
      )}
      {listo && editable && (
        <PlantillaFrenteActas categoria={categoria} onAnadido={() => void fetchJugadores()} />
      )}
      {listo && datos?.disciplinaPendiente && <DisciplinaPendiente enPanel />}
      {contenido}

      {listo && !!datos?.sinInscripcion.length && (
        <section
          className={`${styles.tablaSuperficie} ${styles.actasSinInscripcion}`}
          aria-labelledby="actas-sin-inscripcion"
        >
          <h4 id="actas-sin-inscripcion">Con actas y sin inscripción</h4>
          <table className={styles.fantasy} aria-labelledby="actas-sin-inscripcion">
            <thead>
              <tr>
                <th scope="col">Jugador</th>
                <th scope="col">PJ</th>
                <th scope="col">G</th>
                <th scope="col">TA</th>
                <th scope="col">TR</th>
                <th scope="col" className={styles.amplia}>
                  Conv.
                </th>
                <th scope="col" className={styles.amplia}>
                  G. propia
                </th>
              </tr>
            </thead>
            <tbody>
              {datos.sinInscripcion.map((j) => (
                <tr key={j.jugadorId}>
                  <td>
                    <Link
                      className={styles.filaFantasy}
                      href={`/admin/jugador?id=${encodeURIComponent(j.jugadorId)}&origen=${categoria === "Senior" ? "equipo" : "veteranos"}`}
                      aria-label={`Ver ficha de ${apodo(j)}`}
                      transitionTypes={["nav-forward"]}
                    >
                      <strong>{apodo(j)}</strong>
                    </Link>
                  </td>
                  <td>
                    {j.partidosJugados || "—"}
                    {j.titularidades > 0 && <small>{j.titularidades} tit.</small>}
                  </td>
                  <td>{j.goles || "—"}</td>
                  <td>{j.amarillas || "—"}</td>
                  <td>{j.rojas || "—"}</td>
                  <td className={styles.amplia}>{j.convocados || "—"}</td>
                  <td className={styles.amplia}>{j.golesPropia || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {candidatos && (
        <IncorporarDeTemporada
          open={incorporando}
          onClose={() => {
            setIncorporando(false);
            if (otrasCategorias) {
              setOtrasCategorias(false);
              void fetchCandidatos(false);
            }
          }}
          origen={candidatos.origen}
          cargando={cargandoCandidatos}
          conDorsal
          otrasCategorias={{
            activo: otrasCategorias,
            onCambiar: (activo) => {
              setOtrasCategorias(activo);
              void fetchCandidatos(activo);
            },
          }}
          candidatos={candidatosDialogo}
          onConfirmar={handleIncorporar}
        />
      )}

      {editor && (
        <EditorJugador
          key={editor.clave}
          jugador={editor.jugador}
          destino={{ temporadaId, temporadaNombre, categoria }}
          dorsalesOcupados={dorsalesOcupados}
          onCerrar={() => setEditor(null)}
          onQuitar={
            editor.jugador
              ? () => {
                  const j = editor.jugador!;
                  setEditor(null);
                  handleQuitar(j);
                }
              : undefined
          }
          onGuardado={(guardado, alta) => {
            setEditor(null);
            showToast(
              alta ? `${guardado.nombre} añadido a ${temporadaNombre}` : "Cambios guardados",
            );
            void fetchJugadores();
            void fetchCandidatos(false);
          }}
        />
      )}
    </div>
  );
}
