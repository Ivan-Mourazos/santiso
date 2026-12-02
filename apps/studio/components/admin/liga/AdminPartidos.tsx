"use client";

import FichaEquipo from "../clasificacion/FichaEquipo";
import { sinConexion } from "@/lib/resultado";
import Link from "next/link";
import { Fragment, useCallback, useEffect, useId, useRef, useState } from "react";
import { iniciales } from "@/lib/iniciales";
import { fechaPartido } from "@/lib/jornada/fecha";
import { rotuloInterrupcion } from "@/lib/jornada/interrupcion";
import { EstadoInterrupcion } from "../EstadoInterrupcion";
import { useStudio } from "@/components/studio/StudioContext";
import { compartirArchivos } from "@/components/admin/cartel/compartirArchivos";
import { Button } from "@/components/ui/foundation/Button";
import { Select } from "@/components/ui/foundation/Fields";
import { Toast } from "@/components/ui/foundation/Toast";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/foundation/States";
import { type CartelesDelPartido, preparaConvocatoria } from "@/lib/jornada/vestiario";
import {
  estadoPaso,
  PASOS,
  PASOS_DESPUES,
  type CartelGuardado,
  type PasoCartel,
} from "@/lib/cartel2/pasos";
import { cargarCartelesPartido } from "@/lib/server/acciones/carteles-guardados";
import { cargarPartidosLiga, ubicarPartido } from "@/lib/server/acciones/liga";
import { TraerPartidoRfgf } from "../federacion/TraerPartidoRfgf";
import type { PartidoDeLiga, PartidosDeLiga } from "@/lib/server/consultas/partidos-liga";
import { useCompeticiones } from "@/lib/useCompeticiones";
import { ICONO, NOMBRE_TIPO } from "../eventos-presentacion";
import styles from "./Partidos.module.css";

const EVENTO = {
  gol: { icono: ICONO.gol, nombre: NOMBRE_TIPO.gol },
  gol_propia: { icono: ICONO.gol, nombre: "Gol en propia puerta" },
  amarilla: { icono: ICONO.tarjeta_amarilla, nombre: NOMBRE_TIPO.tarjeta_amarilla },
  doble_amarilla: { icono: ICONO.tarjeta_amarilla + ICONO.tarjeta_roja, nombre: "Doble amarilla" },
  roja: { icono: ICONO.tarjeta_roja, nombre: NOMBRE_TIPO.tarjeta_roja },
} as const;

function Escudo({ url, nombre }: { url: string | null; nombre: string }) {
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element -- escudo del catálogo local
    <img className={styles.escudo} src={url} alt="" />
  ) : (
    <span className={`${styles.escudo} ${styles.sinEscudo}`} aria-hidden="true">
      {iniciales(nombre)}
    </span>
  );
}

function marcadorDe(p: PartidoDeLiga) {
  return !rotuloInterrupcion(p.estado, p.federacion) &&
    p.golesLocal !== null &&
    p.golesVisitante !== null
    ? `${p.golesLocal}–${p.golesVisitante}`
    : null;
}

function EquipoMarcador({ equipo }: { equipo: PartidoDeLiga["local"] }) {
  return (
    <span className={styles.equipo} data-propio={equipo.propio || undefined}>
      <Escudo url={equipo.escudoUrl} nombre={equipo.nombre} />
      <span>{equipo.nombre}</span>
    </span>
  );
}

function MarcadorPartido({ partido: p }: { partido: PartidoDeLiga }) {
  const resultado = marcadorDe(p);
  const hora = fechaPartido(p.fecha).hora;
  const rotulo = rotuloInterrupcion(p.estado, p.federacion);
  return (
    <span className={styles.cruce} data-marcador-partido="fila">
      <span className={styles.marcador}>
        <EquipoMarcador equipo={p.local} />
        {resultado && <strong className={styles.tantos}>{p.golesLocal}</strong>}
        <EquipoMarcador equipo={p.visitante} />
        {resultado && <strong className={styles.tantos}>{p.golesVisitante}</strong>}
      </span>
      {rotulo ? (
        <EstadoInterrupcion rotulo={rotulo} fecha={p.fecha} />
      ) : (
        <span
          className={styles.hora}
          data-final={Boolean(resultado) || undefined}
          data-provisional={Boolean(p.motivoProvisional) || undefined}
        >
          {p.motivoProvisional ? "Provisional" : resultado ? "Final" : hora || "—"}
        </span>
      )}
    </span>
  );
}

function ContextoPartido({ partido: p, id }: { partido: PartidoDeLiga; id?: string }) {
  const { dia, hora } = fechaPartido(p.fecha);
  return (
    <span className={styles.cuando} id={id}>
      {!rotuloInterrupcion(p.estado, p.federacion) && (
        <span>
          {dia}
          {hora && marcadorDe(p) ? ` · ${hora}` : ""}
        </span>
      )}
      <span>{p.campo ?? "Campo por confirmar"}</span>
    </span>
  );
}

async function archivosDePaso(paso: PasoCartel, guardados: CartelGuardado[]): Promise<File[]> {
  return Promise.all(
    guardados.map(async (g) => {
      const res = await fetch(g.url);
      if (!res.ok) throw new Error(`No se pudo descargar el cartel (HTTP ${res.status}).`);
      const blob = await res.blob();
      return new File([blob], `${paso}-${g.formato}.png`, { type: blob.type || "image/png" });
    }),
  );
}

function CompartirPaso({
  paso,
  guardados,
  compartiendo,
  onCompartir,
}: {
  paso: PasoCartel;
  guardados: CartelGuardado[];
  compartiendo: PasoCartel | null;
  onCompartir: (paso: PasoCartel, archivos: File[]) => void;
}) {
  const [archivosListos, setArchivosListos] = useState<File[] | "error" | null>(null);
  const [intento, setIntento] = useState(0);

  useEffect(() => {
    let vigente = true;
    // Preparar fuera del toque conserva la activación del usuario para navigator.share.
    void archivosDePaso(paso, guardados).then(
      (archivos) => {
        if (vigente) setArchivosListos(archivos);
      },
      () => {
        if (vigente) setArchivosListos("error");
      },
    );
    return () => {
      vigente = false;
    };
  }, [paso, guardados, intento]);

  return (
    <>
      <Button
        size="sm"
        pending={archivosListos === null || compartiendo === paso}
        pendingLabel={compartiendo === paso ? "Compartiendo…" : "Preparando…"}
        disabled={archivosListos === "error" || compartiendo !== null}
        aria-label={`Compartir ${PASOS[paso].nombre}`}
        onClick={() => {
          if (Array.isArray(archivosListos)) onCompartir(paso, archivosListos);
        }}
      >
        Compartir
      </Button>
      {archivosListos === "error" && (
        <div className={styles.nota}>
          <span role="alert">No se pudo preparar el cartel para compartir.</span>{" "}
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setArchivosListos(null);
              setIntento((n) => n + 1);
            }}
          >
            Reintentar
          </Button>
        </div>
      )}
    </>
  );
}

/** Dónde se hace el cartel de cada paso para un partido concreto. */
function enlaceDelPaso(paso: PasoCartel, partidoId: string, categoria: string) {
  const id = encodeURIComponent(partidoId);
  const cat = encodeURIComponent(categoria);
  if (paso === "convocatoria") return `/admin/convocatoria?categoria=${cat}&partido=${id}`;
  if (paso === "once") return `/admin/alineacion?categoria=${cat}&partido=${id}`;
  // Lo de después se hace junto, en el carrusel.
  const plantilla = paso === "resultado" || paso === "noso11" ? "despues" : paso;
  return `/admin/carteles?plantilla=${plantilla}&partido=${id}&categoria=${cat}`;
}

/**
 * Los carteles de un partido del Santiso: los guardados se comparten aquí mismo (con descarga
 * automática si el navegador no soporta compartir archivos) y cualquiera se puede hacer o rehacer.
 */
function CartelesDelPartidoLiga({
  partido: p,
  categoria,
}: {
  partido: PartidoDeLiga;
  categoria: string;
}) {
  const { acceso, showToast } = useStudio();
  const [carteles, setCarteles] = useState<{ id: string; deEste: CartelesDelPartido } | null>(null);
  const [compartiendo, setCompartiendo] = useState<PasoCartel | null>(null);
  // Si la búsqueda falla se dice, con «Reintentar»: antes se quedaba «Buscando…» para siempre.
  const [fallo, setFallo] = useState<{ id: string; error: string } | null>(null);
  const [intento, setIntento] = useState(0);
  useEffect(() => {
    let vigente = true;
    void cargarCartelesPartido([p.id])
      .catch(sinConexion)
      .then((r) => {
        if (!vigente) return;
        if (r.ok) setCarteles({ id: p.id, deEste: r.datos[p.id] ?? {} });
        else setFallo({ id: p.id, error: r.error });
      });
    return () => {
      vigente = false;
    };
  }, [p.id, intento]);

  async function compartir(paso: PasoCartel, files: File[]) {
    if (compartiendo) return;
    setCompartiendo(paso);
    try {
      const res = await compartirArchivos(files, PASOS[paso].nombre, "");
      if (res === "descargado") showToast("Cartel descargado");
    } catch {
      showToast("No se pudo compartir el cartel.", "error");
    } finally {
      setCompartiendo(null);
    }
  }

  const error = fallo?.id === p.id ? fallo.error : null;
  const jugado = marcadorDe(p) !== null;
  const antes: PasoCartel[] = preparaConvocatoria(categoria)
    ? ["partido", "convocatoria", "once"]
    : ["partido"];
  const deEste = carteles?.id === p.id ? carteles.deEste : null;
  // Jugado, primero lo de después; los técnicos solo hacen convocatoria y once. Ya jugado, la
  // convocatoria y el once no se hacen: solo se ven los carteles que se guardaron.
  const pasos = (jugado ? ([...PASOS_DESPUES, ...antes] as PasoCartel[]) : antes)
    .filter((paso) => acceso?.rol !== "tecnico" || paso === "convocatoria" || paso === "once")
    .filter(
      (paso) =>
        !jugado || (paso !== "convocatoria" && paso !== "once") || (deEste?.[paso] ?? []).length > 0,
    );
  if (deEste && pasos.length === 0) return null;
  return (
    <section className={styles.carteles} aria-label="Carteles del partido">
      <p className={styles.etiqueta}>Carteles</p>
      {!deEste && error ? (
        <p className={styles.nota} role="alert">
          {error}{" "}
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setFallo(null);
              setIntento((n) => n + 1);
            }}
          >
            Reintentar
          </Button>
        </p>
      ) : !deEste ? (
        <div role="status">
          <p className={`${styles.nota} ${styles.cartelesCarga}`}>Buscando los carteles guardados…</p>
          {pasos.slice(1).map((paso) => (
            <span key={paso} className={styles.cartelEsqueleto} aria-hidden="true" />
          ))}
        </div>
      ) : (
        <ul>
          {pasos.map((paso) => {
            const guardados = deEste[paso] ?? [];
            const estado = estadoPaso(guardados);
            return (
              <li key={paso} data-estado={estado}>
                <div>
                  <strong>{PASOS[paso].nombre}</strong>
                  {estado === "desactualizado" && <span>⚠ Con datos viejos</span>}
                </div>
                <div className={styles.accionesCartel}>
                  {guardados.length > 0 && (
                    <CompartirPaso
                      paso={paso}
                      guardados={guardados}
                      compartiendo={compartiendo}
                      onCompartir={(paso, archivos) => void compartir(paso, archivos)}
                    />
                  )}
                  {!(jugado && (paso === "convocatoria" || paso === "once")) && (
                    <Link
                      href={enlaceDelPaso(paso, p.id, categoria)}
                      transitionTypes={["nav-forward"]}
                      aria-label={`${guardados.length ? "Rehacer" : "Hacer"} ${PASOS[paso].nombre}`}
                      data-rehacer={guardados.length ? true : undefined}
                    >
                      {guardados.length ? "↻" : "Hacer"}
                    </Link>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** Goles o tarjetas del partido, en columnas de minuto, equipo y suceso. */
function Eventos({
  titulo,
  eventos,
  partido: p,
}: {
  titulo: string;
  eventos: PartidoDeLiga["eventos"];
  partido: PartidoDeLiga;
}) {
  if (eventos.length === 0) return null;
  return (
    <section className={styles.eventos} aria-label={titulo}>
      <p className={styles.etiqueta}>{titulo}</p>
      <ol>
        {eventos.map((e, i) => {
          const equipo = e.lado === "local" ? p.local : p.visitante;
          const evento = EVENTO[e.tipo];
          return (
            <li key={i} data-propio={equipo.propio || undefined}>
              <span className={styles.minuto}>{e.minuto !== null ? `${e.minuto}′` : "—"}</span>
              <span className={styles.lado}>
                <Escudo url={equipo.escudoUrl} nombre={equipo.nombre} />
                {equipo.nombre}
              </span>
              <span className={styles.suceso}>
                <span aria-hidden="true">{evento.icono}</span>
                <span>
                  {evento.nombre}
                  {e.persona ? ` · ${e.persona}` : ""}
                </span>
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function FilaPartido({
  partido: p,
  abierto,
  categoria,
  competicion,
  onAlternar,
  onCerrar,
  onNovedades,
  registrarBoton,
}: {
  partido: PartidoDeLiga;
  abierto: boolean;
  categoria: string;
  competicion: PartidosDeLiga["competicion"];
  onAlternar: () => void;
  onCerrar: () => void;
  onNovedades: () => Promise<void>;
  registrarBoton: (el: HTMLButtonElement | null) => void;
}) {
  const { acceso } = useStudio();
  const [equipoEnFicha, setEquipoEnFicha] = useState<PartidoDeLiga["local"] | null>(null);
  const contextoId = useId();
  const panelId = useId();
  const propio = p.local.propio || p.visitante.propio;
  const rotulo = rotuloInterrupcion(p.estado, p.federacion);
  const puedeTraer = competicion.enlazada && acceso?.rol !== "tecnico";
  const goles = p.eventos.filter((e) => e.tipo === "gol" || e.tipo === "gol_propia");
  const tarjetas = p.eventos.filter((e) => e.tipo !== "gol" && e.tipo !== "gol_propia");

  return (
    <article
      className={styles.item}
      data-propio={propio || undefined}
      data-abierto={abierto || undefined}
      data-id-partido={p.id}
    >
      <button
        ref={registrarBoton}
        type="button"
        className={styles.fila}
        data-propio={propio || undefined}
        data-id-partido={p.id}
        aria-expanded={abierto}
        aria-controls={panelId}
        onClick={onAlternar}
        aria-label={`${p.local.nombre} ${marcadorDe(p) ?? "contra"} ${p.visitante.nombre}${rotulo ? `, ${rotulo}` : p.motivoProvisional ? ", resultado provisional" : ""}`}
        aria-describedby={contextoId}
      >
        <span className={styles.filaCuerpo}>
          <MarcadorPartido partido={p} />
          <ContextoPartido partido={p} id={contextoId} />
        </span>
      </button>
      {abierto && (
        <section
          id={panelId}
          className={styles.detalle}
          data-detalle-partido={p.id}
          aria-label={`Detalle de ${p.local.nombre} contra ${p.visitante.nombre}`}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              onCerrar();
            }
          }}
        >
          <div className={styles.fichasEquipos}>
            {[p.local, p.visitante].map((equipo) => (
              <button
                type="button"
                aria-haspopup="dialog"
                key={equipo.id}
                className={styles.enlaceFicha}
                onClick={() => setEquipoEnFicha(equipo)}
                aria-label={`Ficha de ${equipo.nombre}`}
                data-propio={equipo.propio || undefined}
              >
                <Escudo url={equipo.escudoUrl} nombre={equipo.nombre} />
                <span>{equipo.nombre}</span>
              </button>
            ))}
          </div>
          {rotulo && p.federacion && (
            <small className={styles.arbitro}>
              {rotulo} según la federación. La federación no indica el motivo.
            </small>
          )}
          {p.origen && (
            <small className={styles.arbitro}>
              {p.origen === "federacion"
                ? "Marcador de la federación"
                : p.origen === "libreta"
                  ? `Libreta · ${p.marcadorLibreta?.join("–")}`
                  : "Marcador del Studio"}
            </small>
          )}
          {p.horaPendiente && <small className={styles.arbitro}>Hora por confirmar</small>}
          {p.campoPendiente && <small className={styles.arbitro}>Campo por confirmar</small>}
          {p.federacion && (p.golesLocal !== null || p.cobertura === "revisar") && (
            <small className={styles.arbitro}>
              {p.cobertura === "leida"
                ? p.eventos.length === 0 && p.golesLocal === 0 && p.golesVisitante === 0
                  ? "Sin goles ni tarjetas"
                  : "Acta leída"
                : p.cobertura === "revisar"
                  ? "Acta por revisar. Faltan datos del acta"
                  : "Faltan datos del acta"}
            </small>
          )}
          {p.arbitro && <small className={styles.arbitro}>Árbitro: {p.arbitro}</small>}
          {p.motivoProvisional && (
            <Toast kind="warning" message="Resultado provisional. Pendiente de acta completa." />
          )}
          {(propio || puedeTraer) && (
            <div className={styles.acciones}>
              {propio && categoria === "Senior" && (
                <Link
                  href={`/admin/directo?categoria=${encodeURIComponent(categoria)}&partido=${encodeURIComponent(p.id)}`}
                  transitionTypes={["nav-forward"]}
                >
                  Directo
                </Link>
              )}
              {puedeTraer && (
                <TraerPartidoRfgf
                  key={p.id}
                  partidoId={p.id}
                  competicionId={competicion.id}
                  onNovedades={onNovedades}
                  enDialogo
                />
              )}
            </div>
          )}
          {propio && <CartelesDelPartidoLiga key={p.id} partido={p} categoria={categoria} />}
          <Eventos titulo="Goles" eventos={goles} partido={p} />
          <Eventos titulo="Tarjetas" eventos={tarjetas} partido={p} />
          {p.enlaceActa && (
            <a className={styles.externo} href={p.enlaceActa} target="_blank" rel="noreferrer">
              Acta en futgal.es ↗
            </a>
          )}
        </section>
      )}
      {abierto && equipoEnFicha && (
        <FichaEquipo
          key={equipoEnFicha.id}
          equipo={equipoEnFicha}
          competicionId={competicion.id}
          onClose={() => setEquipoEnFicha(null)}
        />
      )}
    </article>
  );
}

/**
 * Liga → Partidos: abre en la jornada que toca. Todos los partidos en filas-tarjeta que se
 * despliegan en el sitio (una abierta a la vez); el nuestro, el primero.
 */
export default function AdminPartidos({ categoria }: { categoria: string }) {
  const { params, setParams } = useStudio();
  const pedida = Number(params.get("j")) || null;
  // Mientras se ubica el partido, el contexto por defecto no debe sobrescribir el del enlace.
  const partidoPedido = params.get("partido");
  const {
    selectedCompetitionId,
    setSelectedCompetitionId,
    competicionesEnCategoria,
    loadingCompeticiones,
    errorCompeticiones,
  } = useCompeticiones(categoria, true, !partidoPedido);
  const [datos, setDatos] = useState<PartidosDeLiga | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [abiertoId, setAbiertoId] = useState<string | null>(null);
  const botonesRef = useRef(new Map<string, HTMLButtonElement>());
  const generacion = useRef(0);

  const cargar = useCallback(async (competicionId: string, numero: number | null) => {
    const esta = ++generacion.current;
    const resultado = await cargarPartidosLiga(competicionId, numero);
    if (esta !== generacion.current) return;
    if (!resultado.ok) return setError(resultado.error);
    setDatos(resultado.datos);
    setError(null);
  }, []);
  useEffect(() => {
    if (!selectedCompetitionId) return;
    const id = window.setTimeout(() => void cargar(selectedCompetitionId, pedida), 0);
    return () => window.clearTimeout(id);
  }, [cargar, selectedCompetitionId, pedida]);

  // Primero se busca dónde está el partido pedido y se va a su competición y jornada.
  useEffect(() => {
    if (!partidoPedido) return;
    let vigente = true;
    void ubicarPartido(partidoPedido)
      .then((r) => {
        if (!vigente) return;
        if (!r.ok || !r.datos) return setParams({ partido: null }, true);
        setParams(
          {
            categoria: r.datos.categoria,
            temporada: r.datos.temporadaId,
            competicion: r.datos.competicionId,
            j: String(r.datos.numero),
            partido: partidoPedido,
          },
          true,
        );
      })
      .catch(() => vigente && setParams({ partido: null }, true));
    return () => {
      vigente = false;
    };
  }, [partidoPedido, setParams]);
  // Con su jornada cargada, se despliega ese partido y se quita del enlace (cerrar no lo reabre).
  useEffect(() => {
    if (!partidoPedido || !datos || datos.numero !== pedida ||
        datos.competicion.id !== selectedCompetitionId) return;
    const encontrado = datos.partidos.find((p) => p.id === partidoPedido);
    if (!encontrado) return;
    const id = window.setTimeout(() => {
      setAbiertoId(encontrado.id);
      setParams({ partido: null }, true);
      const boton = botonesRef.current.get(encontrado.id);
      boton?.scrollIntoView({ block: "nearest" });
      boton?.focus();
    }, 0);
    return () => window.clearTimeout(id);
  }, [partidoPedido, datos, pedida, selectedCompetitionId, setParams]);

  if (errorCompeticiones || error)
    return (
      <ErrorState
        title="No se pudieron cargar los partidos"
        detail={errorCompeticiones ?? error ?? ""}
        action={
          <Button
            onClick={() => selectedCompetitionId && void cargar(selectedCompetitionId, pedida)}
          >
            Reintentar
          </Button>
        }
      />
    );
  if (!loadingCompeticiones && competicionesEnCategoria.length === 0)
    return (
      <EmptyState
        title="No hay competiciones de esta categoría."
        detail="Créalas en Equipos o carga el calendario de la federación."
      />
    );
  if (!datos || datos.competicion.id !== selectedCompetitionId)
    return <LoadingState title="Cargando la jornada…" />;

  const numeros = datos.jornadas.map((j) => j.numero);
  const posicion = datos.numero === null ? -1 : numeros.indexOf(datos.numero);
  const fechaJornada = datos.jornadas[posicion]?.fecha ?? null;
  const ir = (numero: number | undefined) => {
    if (numero === undefined) return;
    setAbiertoId(null);
    setParams({ j: numero === datos.actual ? null : String(numero) });
  };
  // El nuestro, el primero; los demás por día y hora, y los que aún no tienen hora al final de
  // su día (antes salían en el orden de la federación: un «—» delante de las 12:00).
  const orden = (p: PartidoDeLiga) =>
    !p.fecha ? "~" : fechaPartido(p.fecha).hora ? p.fecha : `${p.fecha.slice(0, 10)}~`;
  const variosDias = new Set(datos.partidos.map((p) => fechaPartido(p.fecha).dia)).size > 1;
  const filas = [...datos.partidos].sort(
    (a, b) =>
      Number(b.local.propio || b.visitante.propio) - Number(a.local.propio || a.visitante.propio) ||
      (orden(a) < orden(b) ? -1 : orden(a) > orden(b) ? 1 : 0),
  );

  return (
    <div className={styles.pantalla}>
      {competicionesEnCategoria.length > 1 && (
        <Select
          label="Competición"
          value={selectedCompetitionId}
          onChange={(e) => {
            setAbiertoId(null);
            setSelectedCompetitionId(e.target.value);
          }}
        >
          {competicionesEnCategoria.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nombre}
            </option>
          ))}
        </Select>
      )}
      <nav className={styles.jornada} aria-label="Jornada">
        <button
          type="button"
          aria-label="Jornada anterior"
          disabled={posicion <= 0}
          onClick={() => ir(numeros[posicion - 1])}
        >
          ‹
        </button>
        <div>
          <strong>Jornada {datos.numero ?? "—"}</strong>
          <span>
            {fechaJornada ? fechaPartido(fechaJornada).dia : "Sin fecha"}
            {datos.numero !== datos.actual && datos.actual !== null && (
              <>
                {" · "}
                <button type="button" className={styles.volver} onClick={() => ir(datos.actual!)}>
                  Ir a la actual
                </button>
              </>
            )}
          </span>
        </div>
        <button
          type="button"
          aria-label="Jornada siguiente"
          disabled={posicion < 0 || posicion >= numeros.length - 1}
          onClick={() => ir(numeros[posicion + 1])}
        >
          ›
        </button>
      </nav>
      {filas.length > 0 ? (
        <div className={styles.lista} aria-label={`Partidos de la jornada ${datos.numero ?? ""}`}>
          {filas.map((p, i) => {
            // Jornada repartida en varios días: el día encima de cada grupo (la fila solo lleva
            // la hora). Con un solo día ya sale bajo «Jornada N».
            const dia = fechaPartido(p.fecha).dia;
            const nuevoDia =
              variosDias && (i === 0 || fechaPartido(filas[i - 1]!.fecha).dia !== dia);
            return (
              <Fragment key={p.id}>
                {nuevoDia && <h3 className={styles.dia}>{dia}</h3>}
                <FilaPartido
                  partido={p}
                  abierto={abiertoId === p.id}
                  categoria={categoria}
                  competicion={datos.competicion}
                  onAlternar={() => setAbiertoId((actual) => (actual === p.id ? null : p.id))}
                  onCerrar={() => {
                    setAbiertoId(null);
                    botonesRef.current.get(p.id)?.focus();
                  }}
                  onNovedades={() => cargar(selectedCompetitionId, datos.numero)}
                  registrarBoton={(el) => {
                    if (el) botonesRef.current.set(p.id, el);
                    else botonesRef.current.delete(p.id);
                  }}
                />
              </Fragment>
            );
          })}
        </div>
      ) : (
        <EmptyState title="Esta jornada no tiene partidos." />
      )}
    </div>
  );
}
