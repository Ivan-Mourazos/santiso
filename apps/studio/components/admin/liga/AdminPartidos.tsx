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
import { Button } from "@/components/ui/foundation/Button";
import { Dialog } from "@/components/ui/foundation/Dialog";
import { Select } from "@/components/ui/foundation/Fields";
import { Toast } from "@/components/ui/foundation/Toast";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/foundation/States";
import { agruparPartidosJornada, textoMinuto } from "@/lib/liga/partidos-orden";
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
              <span className={styles.minuto}>{textoMinuto(e.minuto)}</span>
              <span className={styles.lado}>
                <Escudo url={equipo.escudoUrl} nombre={equipo.nombre} />
                {equipo.nombre}
              </span>
              <span className={styles.suceso}>
                <span aria-hidden="true">{evento.icono}</span>
                <span>
                  {evento.nombre}
                  {e.persona &&
                    (e.jugadorId ? (
                      <>
                        {" "}
                        ·{" "}
                        <Link href={`/admin/jugador?id=${encodeURIComponent(e.jugadorId)}`}>
                          {e.persona}
                        </Link>
                      </>
                    ) : (
                      ` · ${e.persona}`
                    ))}
                  {e.tecnico && " · Técnico"}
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
  const senior = competicion.categoria === "Senior";
  const puedeAbrirDirecto = propio && senior;
  const puedeTraer = senior && competicion.enlazada && acceso?.rol !== "tecnico";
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
            if (e.key === "Escape" && !equipoEnFicha) {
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
          {(puedeAbrirDirecto || puedeTraer) && (
            <div className={styles.acciones}>
              {puedeAbrirDirecto && (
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
          {p.bajasPrevias && (p.bajasPrevias.pendientes || p.bajasPrevias.avisos.length > 0) && (
            <section className={styles.eventos} aria-label="Bajas de la previa">
              <h4 className={styles.etiqueta}>Bajas de la previa</h4>
              {p.bajasPrevias.pendientes && (
                <p className={styles.arbitro}>Pendiente de confirmar por actas incompletas.</p>
              )}
              {p.bajasPrevias.avisos.map((aviso) => (
                <span key={aviso.id} className={styles.arbitro}>
                  {aviso.persona} · {aviso.equipo} · {aviso.motivo}
                </span>
              ))}
            </section>
          )}
          <Eventos titulo="Goles" eventos={goles} partido={p} />
          <Eventos titulo="Tarjetas" eventos={tarjetas} partido={p} />
          {p.alineaciones && (
            <details className={styles.alineaciones}>
              <summary>Alineaciones</summary>
              {[p.local, p.visitante].map((equipo, i) => {
                const jugadores = i === 0 ? p.alineaciones!.local : p.alineaciones!.visitante;
                if (!jugadores.length) return null;
                return (
                  <section key={equipo.id} aria-label={equipo.nombre}>
                    <h4>{equipo.nombre}</h4>
                    <ul>
                      {jugadores.map((j, indice) => (
                        <li key={indice}>
                          <span>{j.dorsal ?? "—"}</span>{" "}
                          {j.jugadorId ? (
                            <Link href={`/admin/jugador?id=${encodeURIComponent(j.jugadorId)}`}>
                              {j.persona}
                            </Link>
                          ) : (
                            j.persona
                          )}
                          {j.titular && " · Titular"}
                        </li>
                      ))}
                    </ul>
                  </section>
                );
              })}
            </details>
          )}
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
  const competicionPedida = params.get("competicion");
  const temporadaPedida = params.get("temporada");
  const categoriaPedida = params.get("categoria");
  const jornadaAntigua = params.get("jornada");
  const numeroUrl = Number(params.get("j") ?? jornadaAntigua);
  const pedida = Number.isSafeInteger(numeroUrl) && numeroUrl > 0 ? numeroUrl : null;
  const partidoPedido = params.get("partido");
  const {
    selectedCompetitionId,
    selectedSeasonId,
    setSelectedCompetitionId,
    competicionesEnCategoria,
    loadingCompeticiones,
    errorCompeticiones,
    loadCompeticiones,
  } = useCompeticiones(categoria, true, false);
  const [datos, setDatos] = useState<PartidosDeLiga | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [intento, setIntento] = useState(0);
  const [selectorAbierto, setSelectorAbierto] = useState(false);
  const botonesRef = useRef(new Map<string, HTMLButtonElement>());
  const generacion = useRef(0);

  const cargar = useCallback(async (competicionId: string, numero: number | null) => {
    const esta = ++generacion.current;
    const resultado = await cargarPartidosLiga(competicionId, numero).catch(sinConexion);
    if (esta !== generacion.current) return;
    if (!resultado.ok) return setError(resultado.error);
    setDatos(resultado.datos);
    setError(resultado.datos ? null : "No se encontró la competición.");
  }, []);

  const datosValidos =
    datos?.competicion.id === selectedCompetitionId &&
    (pedida === null ||
      datos.numero === pedida ||
      !datos.jornadas.some((j) => j.numero === pedida));
  const contextoCompleto = Boolean(
    categoriaPedida === categoria &&
    competicionPedida &&
    competicionPedida === selectedCompetitionId &&
    pedida !== null,
  );
  const buscarUbicacion = Boolean(
    partidoPedido &&
    (!contextoCompleto || (datosValidos && !datos.partidos.some((p) => p.id === partidoPedido))),
  );

  useEffect(() => {
    if (!selectedCompetitionId || buscarUbicacion || datosValidos) return;
    const peticion = generacion;
    const id = window.setTimeout(() => void cargar(selectedCompetitionId, pedida), 0);
    return () => {
      window.clearTimeout(id);
      peticion.current++;
    };
  }, [cargar, selectedCompetitionId, pedida, buscarUbicacion, datosValidos, intento]);

  useEffect(() => {
    if (loadingCompeticiones || !buscarUbicacion || !partidoPedido) return;
    let vigente = true;
    void ubicarPartido(partidoPedido)
      .catch(sinConexion)
      .then((r) => {
        if (!vigente) return;
        if (!r.ok || !r.datos) {
          setError(r.ok ? "No se encontró el partido." : r.error);
          return;
        }
        const destino = r.datos;
        setError(null);
        setParams(
          {
            categoria: destino.categoria,
            temporada: destino.temporadaId,
            competicion: destino.competicionId,
            j: String(destino.numero),
            jornada: null,
            partido: partidoPedido,
          },
          true,
          true,
        );
      });
    return () => {
      vigente = false;
    };
  }, [buscarUbicacion, partidoPedido, loadingCompeticiones, setParams, intento]);

  useEffect(() => {
    if (!datosValidos || buscarUbicacion) return;
    const numero = datos.numero === null ? null : String(datos.numero);
    const temporada = temporadaPedida ? selectedSeasonId : null;
    if (
      categoriaPedida !== categoria ||
      competicionPedida !== selectedCompetitionId ||
      (numero === null ? pedida !== null : String(pedida) !== numero) ||
      jornadaAntigua ||
      temporadaPedida !== temporada
    ) {
      setParams(
        {
          categoria,
          competicion: selectedCompetitionId,
          temporada,
          j: numero,
          jornada: null,
          partido: partidoPedido,
        },
        true,
        true,
      );
    }
  }, [
    datosValidos,
    datos,
    buscarUbicacion,
    pedida,
    categoria,
    categoriaPedida,
    competicionPedida,
    selectedCompetitionId,
    temporadaPedida,
    selectedSeasonId,
    jornadaAntigua,
    partidoPedido,
    setParams,
  ]);

  const abiertoId = datosValidos && !buscarUbicacion ? partidoPedido : null;
  useEffect(() => {
    if (!abiertoId) return;
    const boton = botonesRef.current.get(abiertoId);
    boton?.focus({ preventScroll: true });
    boton?.scrollIntoView({ block: "nearest" });
  }, [abiertoId]);

  if (errorCompeticiones || error)
    return (
      <ErrorState
        title="No se pudieron cargar los partidos"
        detail={errorCompeticiones ?? error ?? ""}
        action={
          <Button
            onClick={() => {
              if (errorCompeticiones) void loadCompeticiones();
              setError(null);
              setIntento((i) => i + 1);
            }}
          >
            Reintentar
          </Button>
        }
      />
    );
  if (!loadingCompeticiones && !buscarUbicacion && competicionesEnCategoria.length === 0)
    return (
      <EmptyState
        title="No hay competiciones de esta categoría."
        detail="Créalas en Equipos o carga el calendario de la federación."
      />
    );
  if (!datos || datos.competicion.id !== selectedCompetitionId || buscarUbicacion)
    return <LoadingState title="Cargando la jornada…" />;

  const numeros = datos.jornadas.map((j) => j.numero);
  const posicion = datos.numero === null ? -1 : numeros.indexOf(datos.numero);
  const fechaJornada = datos.jornadas[posicion]?.fecha ?? null;
  const ir = (numero: number | undefined) => {
    if (numero === undefined) return;
    setParams({ j: String(numero), jornada: null, partido: null }, false, true);
  };
  const { propios, gruposResto } = agruparPartidosJornada(datos.partidos);
  const renderFila = (p: PartidoDeLiga) => (
    <FilaPartido
      key={p.id}
      partido={p}
      abierto={abiertoId === p.id}
      categoria={categoria}
      competicion={datos.competicion}
      onAlternar={() =>
        setParams(
          {
            categoria,
            competicion: selectedCompetitionId,
            j: datos.numero === null ? null : String(datos.numero),
            jornada: null,
            partido: abiertoId === p.id ? null : p.id,
          },
          false,
          true,
        )
      }
      onCerrar={() => {
        setParams({ partido: null }, false, true);
        botonesRef.current.get(p.id)?.focus();
      }}
      onNovedades={() => cargar(selectedCompetitionId, datos.numero)}
      registrarBoton={(el) => {
        if (el) botonesRef.current.set(p.id, el);
        else botonesRef.current.delete(p.id);
      }}
    />
  );

  return (
    <div className={styles.pantalla}>
      {competicionesEnCategoria.length > 1 && (
        <Select
          label="Competición"
          value={selectedCompetitionId}
          onChange={(e) => setSelectedCompetitionId(e.target.value)}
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
          <button
            type="button"
            className={styles.selectorJornada}
            aria-haspopup="dialog"
            disabled={numeros.length === 0}
            onClick={() => setSelectorAbierto(true)}
          >
            Jornada {datos.numero ?? "—"} <span aria-hidden="true">⌄</span>
          </button>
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
      <Dialog
        open={selectorAbierto}
        title="Saltar a jornada"
        closeLabel="Cerrar selector de jornada"
        mobilePresentation="sheet"
        lightDismiss
        onClose={() => setSelectorAbierto(false)}
      >
        <ul className={styles.opcionesJornada}>
          {datos.jornadas.map((j) => (
            <li key={j.numero}>
              <button
                type="button"
                aria-current={j.numero === datos.numero ? "true" : undefined}
                onClick={() => {
                  setSelectorAbierto(false);
                  ir(j.numero);
                }}
              >
                <span>Jornada {j.numero}</span>
                {j.fecha && <small>{fechaPartido(j.fecha).dia}</small>}
              </button>
            </li>
          ))}
        </ul>
      </Dialog>
      {!datosValidos ? (
        <LoadingState title="Cargando la jornada…" />
      ) : datos.partidos.length > 0 ? (
        <div className={styles.lista} aria-label={`Partidos de la jornada ${datos.numero ?? ""}`}>
          {propios.map(renderFila)}
          {gruposResto.map(({ dia, partidos }) => (
            <Fragment key={dia ?? "resto"}>
              {dia && <h3 className={styles.dia}>{dia}</h3>}
              {partidos.map(renderFila)}
            </Fragment>
          ))}
        </div>
      ) : (
        <EmptyState title="Esta jornada no tiene partidos." />
      )}
    </div>
  );
}
