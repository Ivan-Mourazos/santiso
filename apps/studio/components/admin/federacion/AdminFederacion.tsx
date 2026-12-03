"use client";

import Link from "next/link";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { ProblemasFederacion } from "./ProblemasFederacion";
import { useStudio } from "@/components/studio/StudioContext";
import { Button } from "@/components/ui/foundation/Button";
import { Field, Select } from "@/components/ui/foundation/Fields";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/foundation/States";
import {
  actualizarClasificacionRfgf,
  cargarEstadoHistoricoRfgf,
  cargarPantallaFederacion,
  comprobarRfgfAhora,
  guardarEnlaceRfgf,
  pedirPartidosHistoricosRfgf,
  reintentarActaRfgf,
  traerActaRfgf,
  traerCifrasDeJugadorRfgf,
  traerCifrasJugadoresRfgf,
  traerHorariosRfgf,
  traerJornadaRfgf,
  traerTemporadaHistoricaRfgf,
  type CompeticionRfgf,
} from "@/lib/server/acciones/rfgf";
import { sinConexion, type Resultado } from "@/lib/resultado";
import type { PartidoFederacion } from "@/lib/server/rfgf/estado";
import type { ResultadoClasificacionRfgf } from "@/lib/server/rfgf/demanda";
import TraerCalendario from "./TraerCalendario";
import s from "./Federacion.module.css";

type Pantalla = Extract<
  Awaited<ReturnType<typeof cargarPantallaFederacion>>,
  { ok: true }
>["datos"];

type Historico = Extract<
  Awaited<ReturnType<typeof cargarEstadoHistoricoRfgf>>,
  { ok: true }
>["datos"];

const FECHA = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "numeric" });
const MOMENTO = new Intl.DateTimeFormat("es-ES", {
  weekday: "short",
  day: "numeric",
  month: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

function fecha(iso: string | null) {
  if (!iso) return "";
  const f = new Date(iso);
  return Number.isNaN(f.getTime()) ? "" : FECHA.format(f);
}
function momento(iso: string | null) {
  if (!iso) return "nunca";
  const f = new Date(iso);
  return Number.isNaN(f.getTime()) ? "—" : MOMENTO.format(f);
}

const ESTADO_JORNADA = {
  completa: "✓ Completa",
  incompleta: "⚠ Falta algo",
  por_jugar: "Por jugar",
} as const;

const ESTADO_ACTA: Record<PartidoFederacion["acta"]["estado"], string> = {
  guardada: "Acta guardada",
  resultado: "Resultado, goles y tarjetas",
  revisar: "⚠ Acta por revisar",
  error: "⚠ No se pudo traer",
  sin_acta: "Sin acta",
};

const ESTADO_GRUPO: Record<string, string> = {
  listo: "✓ Traída",
  pendiente: "Pendiente",
  error: "⚠ Con errores",
};

/** Una frase con lo que trajo una petición a la federación. */
function frase(r: {
  resultados?: number;
  actas?: number;
  horarios?: string[];
  jugadores?: number;
  paginas?: number;
  revisar?: string[];
  avisos?: string[];
  errores?: string[];
}) {
  if (r.errores?.length) return { error: r.errores.join(" · ") };
  const partes = [
    r.resultados ? `${r.resultados} resultado${r.resultados > 1 ? "s" : ""}` : "",
    r.actas ? `${r.actas} acta${r.actas > 1 ? "s" : ""}` : "",
    r.horarios?.length
      ? `${r.horarios.length} cambio${r.horarios.length > 1 ? "s" : ""} de horario`
      : "",
    r.jugadores ? `cifras de ${r.jugadores} jugador${r.jugadores > 1 ? "es" : ""}` : "",
    r.paginas ? `${r.paginas} página${r.paginas > 1 ? "s" : ""}` : "",
    r.revisar?.length ? `${r.revisar.length} por revisar` : "",
    ...(r.avisos ?? []),
  ].filter(Boolean);
  return partes.length ? `Traído: ${partes.join(" · ")}.` : "Nada nuevo en la federación.";
}

/** Una fila de «Volver a traer»: qué es, qué trae, cuándo se trajo y sus controles. */
function Opcion({
  titulo,
  texto,
  ultima,
  children,
}: {
  titulo: string;
  texto: string;
  ultima?: string;
  children: ReactNode;
}) {
  return (
    <div className={s.opcion}>
      <div>
        <strong>{titulo}</strong>
        <span>{texto}</span>
        {ultima && <small>Última vez: {ultima}</small>}
      </div>
      <div className={s.controles}>{children}</div>
    </div>
  );
}

interface PropsFederacion {
  categoria: string;
  showToast: (msg: string, type?: "success" | "error") => void;
}

export default function AdminFederacion({ categoria, showToast }: PropsFederacion) {
  const [pantalla, setPantalla] = useState<Pantalla | null>(null);
  const { params } = useStudio();
  // Al llegar desde crear una competición, viene elegida en la dirección.
  const [elegida, setElegida] = useState<string | null>(params.get("competicion"));
  const [historico, setHistorico] = useState<Historico | null>(null);
  const [clasificacion, setClasificacion] = useState<ResultadoClasificacionRfgf | null>(null);
  const [enlaces, setEnlaces] = useState<Record<string, string>>({});
  const [errorHistorico, setErrorHistorico] = useState<string | null>(null);
  // Lo elegido en los selectores de «Una jornada o un partido» y «Jugadores».
  const [jornadaElegida, setJornadaElegida] = useState<number | null>(null);
  const [partidoElegido, setPartidoElegido] = useState("");
  const [jugadorElegido, setJugadorElegido] = useState("");
  const [error, setError] = useState<string | null>(null);
  // Qué se está trayendo ahora mismo; nunca dos a la vez (la federación corta si se le pide mucho).
  const [trayendo, setTrayendo] = useState<string | null>(null);
  const turno = useRef(0);
  const leyendoHistorico = useRef(false);

  const cargarPantalla = useCallback(async () => {
    const esta = ++turno.current;
    const r = await cargarPantallaFederacion(categoria, elegida).catch(sinConexion);
    if (esta !== turno.current) return;
    if (!r.ok) return setError(r.error);
    setError(null);
    setPantalla(r.datos);
  }, [categoria, elegida]);

  const cargarHistorico = useCallback(async () => {
    if (leyendoHistorico.current) return;
    leyendoHistorico.current = true;
    setErrorHistorico(null);
    const r = await cargarEstadoHistoricoRfgf().catch(sinConexion);
    leyendoHistorico.current = false;
    if (r.ok) setHistorico(r.datos);
    else setErrorHistorico(r.error);
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => {
      setPantalla(null);
      setClasificacion(null);
      setJornadaElegida(null);
      setPartidoElegido("");
      setJugadorElegido("");
      void cargarPantalla();
    }, 0);
    return () => window.clearTimeout(id);
  }, [cargarPantalla]);

  /** Lanza una petición a la federación, avisa de lo que trajo y refresca lo que se ve. */
  async function traer<T>(
    clave: string,
    accion: () => Promise<Resultado<T>>,
    resumen: (datos: T) => string | { error: string },
  ) {
    if (trayendo) return;
    setTrayendo(clave);
    try {
      const r = await accion();
      if (!r.ok) return showToast(r.error, "error");
      const mensaje = resumen(r.datos);
      if (typeof mensaje === "string") showToast(mensaje);
      else showToast(mensaje.error, "error");
      await cargarPantalla();
    } catch {
      showToast("No se pudo hablar con la federación. Vuelve a intentarlo en un rato.", "error");
    } finally {
      setTrayendo(null);
    }
  }

  if (error) {
    return (
      <ErrorState
        title="No se pudo cargar la federación"
        detail={error}
        action={<Button onClick={() => void cargarPantalla()}>Reintentar</Button>}
      />
    );
  }
  if (!pantalla) return <LoadingState title="Cargando la federación…" />;
  const { competiciones: deCategoria, actualId, estado, jugadores, porDecidir } = pantalla;
  const actual = deCategoria.find((c) => c.competicionId === actualId);
  const escudos = (
    <Link href="/admin/escudos" className={s.accesoEscudos}>
      Escudos{porDecidir !== null && porDecidir > 0 && ` · ${porDecidir} por decidir`}
    </Link>
  );
  if (!actual) {
    return (
      <div className={s.panel}>
        {escudos}
        <EmptyState
          title={`${categoria} no tiene competiciones esta temporada.`}
          detail="Créalas en Equipos o al importar el calendario."
        />
      </div>
    );
  }

  const ocupado = trayendo !== null;
  const porRevisar = deCategoria.flatMap((c) => c.revisar);
  const jornadas = estado?.jornadas ?? [];
  const jugadas = jornadas.filter((j) => j.estado !== "por_jugar");
  const completas = jugadas.filter((j) => j.estado === "completa").length;
  const pendientes = jugadas.reduce((total, jornada) => total + jornada.pendientes, 0);
  const alDiaDestacado = Boolean(actual.enlace && (pendientes > 0 || porRevisar.length > 0));
  const contextoActas = new Map(
    jornadas.flatMap((j) =>
      j.encuentros.flatMap((p) =>
        p.acta.codActa
          ? [
              [
                p.acta.codActa,
                { jornada: j.numero, fecha: p.fecha ?? j.fecha, partidoId: p.id },
              ] as const,
            ]
          : [],
      ),
    ),
  );
  const comparacion = estado?.competicion.clasificacion ?? null;
  const sinPartidos = estado !== null && jornadas.every((j) => j.partidos === 0);
  // Por defecto, la última jornada jugada (la que más se suele querer repasar).
  const numeroJornada = jornadaElegida ?? jugadas.at(-1)?.numero ?? jornadas[0]?.numero ?? null;
  const jornadaActual = jornadas.find((j) => j.numero === numeroJornada) ?? null;
  const partidoActual = jornadaActual?.encuentros.find((p) => p.id === partidoElegido) ?? null;

  /** El campo del enlace de una competición y su botón de guardar. */
  const campoEnlace = (c: CompeticionRfgf) => (
    <div key={c.competicionId} className={s.enlace}>
      <Field
        label={`Enlace de ${c.nombre}`}
        type="url"
        inputMode="url"
        placeholder="https://www.futgal.es/pnfg/NPcd/NFG_VisCalendario_Vis?…"
        value={enlaces[c.competicionId] ?? c.enlace}
        onChange={(e) => setEnlaces({ ...enlaces, [c.competicionId]: e.target.value })}
        disabled={ocupado}
      />
      <Button
        variant="secondary"
        disabled={ocupado || (enlaces[c.competicionId] ?? c.enlace) === c.enlace}
        onClick={() =>
          void traer(
            `enlace:${c.competicionId}`,
            () => guardarEnlaceRfgf(c.competicionId, enlaces[c.competicionId] ?? c.enlace),
            () => {
              setEnlaces((actuales) => {
                const borradores = { ...actuales };
                delete borradores[c.competicionId];
                return borradores;
              });
              return "Enlace guardado";
            },
          )
        }
      >
        Guardar
      </Button>
    </div>
  );

  const incidencias = (
    <ProblemasFederacion
      actas={porRevisar}
      contexto={contextoActas}
      reintentando={trayendo?.startsWith("reintentar:") ? trayendo.slice(11) : null}
      ocupado={ocupado}
      onReintentar={(codActa) => {
        const acta = porRevisar.find((a) => a.codActa === codActa);
        if (!acta) return;
        const partidoId = acta.partidoId ?? contextoActas.get(codActa)?.partidoId;
        if (partidoId) {
          void traer(
            `reintentar:${codActa}`,
            () => traerActaRfgf(acta.competicionId, partidoId),
            frase,
          );
          return;
        }
        void traer(`reintentar:${codActa}`, () => reintentarActaRfgf(codActa), frase);
      }}
    />
  );

  return (
    <div className={s.panel}>
      {escudos}
      <header className={s.cabecera}>
        {deCategoria.length > 1 && (
          <Select
            label="Competición"
            value={actual.competicionId}
            disabled={ocupado}
            onChange={(e) => {
              ++turno.current;
              setElegida(e.target.value);
            }}
          >
            {deCategoria.map((c) => (
              <option key={c.competicionId} value={c.competicionId}>
                {c.nombre}
              </option>
            ))}
          </Select>
        )}
        <h2>{actual.nombre}</h2>
        {actual.enlace ? (
          <p className={s.nota}>
            Se mira sola cada noche desde las 21:00. Si algo no ha llegado o quieres repasarlo,
            vuelve a traerlo aquí.
          </p>
        ) : (
          <>
            <p className={s.aviso} role="status">
              Sin enlazar con la federación. Pega el enlace de su calendario en futgal.es y podrás
              traer sus equipos y partidos.
            </p>
            {campoEnlace(actual)}
          </>
        )}
        {estado && (
          <p className={s.cifras}>
            <strong>
              {completas}/{jugadas.length}
            </strong>{" "}
            jornadas jugadas completas · {jornadas.length - jugadas.length} por jugar
          </p>
        )}
      </header>

      {actual.enlace && (
        <section className={s.traer} aria-label="Volver a traer">
          <h3>Volver a traer</h3>
          <div className={s.progreso}>
            {ocupado && <progress aria-label="Actualizando datos de la federación" />}
          </div>
          <Opcion
            titulo="Ponerse al día"
            texto={
              pendientes > 0
                ? `${pendientes} ${pendientes === 1 ? "partido pendiente" : "partidos pendientes"}. Actualiza los datos de Senior y Veteranos.`
                : "Actualiza resultados, horarios, actas, clasificación y cifras de jugadores de Senior y Veteranos."
            }
            ultima={momento(actual.comprobadoEn)}
          >
            <Button
              variant={alDiaDestacado ? "primary" : "secondary"}
              pending={trayendo === "todo"}
              pendingLabel="Trayendo…"
              disabled={ocupado}
              onClick={() => void traer("todo", comprobarRfgfAhora, (texto) => texto)}
            >
              Ponerse al día
            </Button>
          </Opcion>
          {incidencias}
          {sinPartidos && (
            <TraerCalendario
              key={actual.competicionId + actual.enlace}
              competicionId={actual.competicionId}
              previa={pantalla.previa}
              bloqueado={ocupado && trayendo !== "calendario"}
              onOcupado={(si) => setTrayendo(si ? "calendario" : null)}
              onHecho={cargarPantalla}
              showToast={showToast}
            />
          )}
          <Opcion
            titulo="Horarios"
            texto="Día, hora y campo de todo lo que queda por jugar."
            ultima={momento(estado?.competicion.horariosEn ?? null)}
          >
            <Button
              variant="secondary"
              pending={trayendo === "horarios"}
              pendingLabel="Trayendo…"
              disabled={ocupado}
              onClick={() =>
                void traer("horarios", () => traerHorariosRfgf(actual.competicionId), frase)
              }
            >
              Traer horarios
            </Button>
          </Opcion>
          <Opcion
            titulo="Una jornada o un partido"
            texto="Marcadores, goles y tarjetas de una jornada entera, o el acta de un solo partido."
          >
            <Select
              label="Jornada"
              value={numeroJornada ?? ""}
              disabled={ocupado || jornadas.length === 0}
              onChange={(e) => {
                setJornadaElegida(Number(e.target.value));
                setPartidoElegido("");
              }}
            >
              {jornadas.map((j) => (
                <option key={j.numero} value={j.numero}>
                  Jornada {j.numero}
                  {j.fecha ? ` · ${fecha(j.fecha)}` : ""}
                  {j.estado === "incompleta" ? " · falta algo" : ""}
                </option>
              ))}
            </Select>
            <Select
              label="Partido"
              value={partidoElegido}
              disabled={ocupado || !jornadaActual}
              onChange={(e) => setPartidoElegido(e.target.value)}
            >
              <option value="">Toda la jornada</option>
              {jornadaActual?.encuentros.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.local} – {p.visitante}
                  {p.acta.estado === "revisar" || p.acta.estado === "error" ? " ⚠" : ""}
                </option>
              ))}
            </Select>
            <Button
              variant="secondary"
              pending={trayendo === "jornada-o-partido"}
              pendingLabel="Trayendo…"
              disabled={ocupado || numeroJornada === null}
              onClick={() =>
                void traer(
                  "jornada-o-partido",
                  () =>
                    partidoActual
                      ? traerActaRfgf(actual.competicionId, partidoActual.id)
                      : traerJornadaRfgf(actual.competicionId, numeroJornada!),
                  frase,
                )
              }
            >
              {partidoActual ? "Traer partido" : `Traer jornada ${numeroJornada ?? ""}`}
            </Button>
          </Opcion>
          <Opcion
            titulo="Clasificación"
            texto={
              comparacion
                ? comparacion.diferencias.length
                  ? `No cuadraba con la oficial (J${comparacion.jornada}) en ${comparacion.diferencias.length} equipo${comparacion.diferencias.length > 1 ? "s" : ""}.`
                  : `Cuadra con la oficial (J${comparacion.jornada}).`
                : "Se compara con la oficial; si no cuadra, se traen los resultados que falten."
            }
          >
            <Button
              variant="secondary"
              pending={trayendo === "clasificacion"}
              pendingLabel="Comparando…"
              disabled={ocupado}
              onClick={() =>
                void traer(
                  "clasificacion",
                  async () => {
                    const r = await actualizarClasificacionRfgf(actual.competicionId);
                    if (r.ok) setClasificacion(r.datos);
                    return r;
                  },
                  (c) =>
                    c.cuadra
                      ? "La clasificación coincide con la federación ✓"
                      : "La clasificación no coincide: mira el detalle.",
                )
              }
            >
              Comparar
            </Button>
          </Opcion>
          {clasificacion && !clasificacion.cuadra && (
            <div className={s.detalle} role="status">
              <strong>
                No coincide con la oficial
                {clasificacion.jornadaOficial ? ` (J${clasificacion.jornadaOficial})` : ""}:
              </strong>
              <ul>
                {clasificacion.diferencias.map((d, i) => (
                  <li key={d}>
                    {d}
                    {clasificacion.motivos[i] ? <em> — {clasificacion.motivos[i]}</em> : null}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <Opcion
            titulo="Jugadores"
            texto={`Cifras oficiales: partidos, goles y tarjetas. ${
              estado
                ? `${estado.jugadores.conCifras} de ${estado.jugadores.plantilla} con cifras. `
                : ""
            }Uno concreto, o los cuatro que llevan más tiempo sin mirarse.`}
            ultima={momento(estado?.jugadores.lecturaMasReciente ?? null)}
          >
            <Select
              label="Jugador"
              value={jugadorElegido}
              disabled={ocupado}
              onChange={(e) => setJugadorElegido(e.target.value)}
            >
              <option value="">Los cuatro siguientes</option>
              {jugadores.map((j) => (
                <option key={j.codigo} value={j.codigo}>
                  {j.nombre}
                </option>
              ))}
            </Select>
            <Button
              variant="secondary"
              pending={trayendo === "jugadores"}
              pendingLabel="Trayendo…"
              disabled={ocupado}
              onClick={() =>
                void traer(
                  "jugadores",
                  () =>
                    jugadorElegido
                      ? traerCifrasDeJugadorRfgf(actual.competicionId, jugadorElegido)
                      : traerCifrasJugadoresRfgf(actual.competicionId),
                  frase,
                )
              }
            >
              Traer cifras
            </Button>
          </Opcion>
        </section>
      )}

      {!actual.enlace && incidencias}

      <section aria-label="Jornadas">
        <details className={s.bloque}>
          <summary>
            <h3>Qué hay traído, jornada a jornada</h3>
          </summary>
          {!estado ? (
            <LoadingState title="Cargando jornadas…" />
          ) : (
            <ol className={s.jornadas}>
              {jornadas.map((j) => (
                <li key={j.numero}>
                  <details className={s.jornada} data-estado={j.estado}>
                    <summary>
                      <span className={s.numero}>J{j.numero}</span>
                      <span className={s.fecha}>{fecha(j.fecha) || "—"}</span>
                      <span className={s.resumen}>
                        {j.estado === "por_jugar"
                          ? `${j.partidos} partidos`
                          : `${j.conResultado}/${j.partidos} resultados · ${j.conActaTratada}/${j.partidos} actas`}
                      </span>
                      <span className={s.estado}>{ESTADO_JORNADA[j.estado]}</span>
                    </summary>
                    <ul className={s.partidos}>
                      {j.encuentros.map((p) => (
                        <li key={p.id} data-propio={p.propio}>
                          <span className={s.cruce}>
                            {p.local} – {p.visitante}
                          </span>
                          <strong className={s.marcador}>
                            {p.marcador ? `${p.marcador[0]}–${p.marcador[1]}` : "—"}
                          </strong>
                          <span className={s.acta} data-acta={p.acta.estado}>
                            {ESTADO_ACTA[p.acta.estado]}
                            {p.acta.aviso ? ` · ${p.acta.aviso}` : ""}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </details>
                </li>
              ))}
            </ol>
          )}
        </details>
      </section>

      <section aria-label="Temporadas pasadas">
        <details
          className={s.bloque}
          onToggle={(e) => {
            if (e.currentTarget.open && !historico && !errorHistorico) void cargarHistorico();
          }}
        >
          <summary>
            <h3>Temporadas pasadas</h3>
          </summary>
          <p className={s.nota}>
            Las cifras de los jugadores de temporadas anteriores se repasan solas, poco a poco. Los
            partidos del Santiso de cada temporada se traen solo si los pides: tardan unas horas,
            para no saturar a la federación, y se guardan aparte del calendario actual.
          </p>
          {errorHistorico ? (
            <ErrorState
              title="No se pudieron cargar las temporadas pasadas"
              detail={errorHistorico}
              action={<Button onClick={() => void cargarHistorico()}>Reintentar</Button>}
            />
          ) : !historico ? (
            <LoadingState title="Cargando temporadas pasadas…" />
          ) : historico.length === 0 ? (
            <p className={s.nota}>Sin temporadas pasadas.</p>
          ) : (
            <ul className={s.historico}>
              {historico.map((g) => (
                <li key={g.codGrupo}>
                  <div>
                    <strong>
                      {g.temporada} · {g.categoria}
                    </strong>
                    <span>
                      {g.competicion} · {g.grupo}
                    </span>
                    <small>
                      {ESTADO_GRUPO[g.estado] ?? g.estado} · {g.conCifras} jugadores con cifras
                      {g.intentos ? ` · ${g.intentos} intentos` : ""}
                    </small>
                  </div>
                  <div className={s.archivo}>
                    <span>Partidos del Santiso: {g.archivoPartidos.texto}</span>
                    {g.archivoPartidos.estado === "no_pedido" ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={ocupado}
                        aria-label={`Traer partidos: ${g.temporada} · ${g.competicion}`}
                        onClick={() =>
                          void traer(
                            `partidos:${g.codGrupo}`,
                            async () => {
                              const r = await pedirPartidosHistoricosRfgf(g.codGrupo);
                              await cargarHistorico();
                              return r;
                            },
                            () =>
                              "Pedidos. Se irán trayendo poco a poco, unas horas por temporada.",
                          )
                        }
                      >
                        Traer partidos
                      </Button>
                    ) : (
                      <Link
                        href={`/admin/archivo?categoria=${encodeURIComponent(g.categoria)}`}
                        aria-label={`Ver en Archivo: ${g.temporada} · ${g.competicion}`}
                      >
                        Ver en Archivo
                      </Link>
                    )}
                  </div>
                  {g.estado !== "listo" && (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={ocupado}
                      pending={trayendo === `grupo:${g.codGrupo}`}
                      pendingLabel="Trayendo…"
                      aria-label={`Adelantar cifras de jugadores: ${g.temporada} · ${g.competicion}`}
                      onClick={() =>
                        void traer(
                          `grupo:${g.codGrupo}`,
                          async () => {
                            const r = await traerTemporadaHistoricaRfgf(g.codGrupo);
                            await cargarHistorico();
                            return r;
                          },
                          frase,
                        )
                      }
                    >
                      Adelantar cifras
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </details>
      </section>

      <details className={s.bloque}>
        <summary>Enlaces con la federación</summary>
        <p className={s.nota}>
          Pega una vez el enlace del calendario de cada competición en futgal.es.
        </p>
        {deCategoria.filter((c) => c.enlace || c !== actual).map(campoEnlace)}
      </details>
    </div>
  );
}
