"use client";
import { BajasJugador } from "./BajasJugador";
import EditorJugador from "../plantilla/EditorJugador";
import { cargarPlantilla, quitarJugadorDeTemporada } from "@/lib/server/acciones/jugadores";
import OtrosClubes from "./OtrosClubes";
import { sinConexion } from "@/lib/resultado";
import Link from "next/link";
import { startTransition, useCallback, useEffect, useState, ViewTransition } from "react";
import { useStudio } from "@/components/studio/StudioContext";
import { Button } from "@/components/ui/foundation/Button";
import { EmptyState, LoadingState } from "@/components/ui/foundation/States";
import {
  cargarFichaCompletaDeJugador,
  traerTemporadasJugador,
} from "@/lib/server/acciones/fichas-rfgf";
import type { FichaCompletaDeJugador } from "@/lib/server/consultas/fichas-rfgf";
import { CuadrosCifras, Resultado, fechaCorta } from "./comunes";
import { traerCifrasDelJugadorRfgf } from "@/lib/server/acciones/rfgf";
import styles from "./Fichas.module.css";
import { IdentidadJugador } from "./IdentidadJugador";
import { euros } from "@/lib/multas/modelo";

/** «34 años», a día de hoy; `null` sin fecha de nacimiento. */
function edad(nacimiento: string | null) {
  if (!nacimiento) return null;
  const nacio = new Date(nacimiento);
  if (Number.isNaN(nacio.getTime())) return null;
  const hoy = new Date();
  const cumplido =
    hoy.getMonth() > nacio.getMonth() ||
    (hoy.getMonth() === nacio.getMonth() && hoy.getDate() >= nacio.getDate());
  return `${hoy.getFullYear() - nacio.getFullYear() - (cumplido ? 0 : 1)} años`;
}

/**
 * Ficha de un jugador: sus datos, su temporada partido a partido, todas sus temporadas con las
 * cifras oficiales de la federación y los otros equipos en los que se le ha visto en actas.
 */
export default function FichaJugadorPantalla({ jugadorId }: { jugadorId: string | null }) {
  const { acceso, showToast, params, showConfirm, navigate, setParams } = useStudio();
  const [estado, setEstado] = useState<{
    id: string;
    ficha: FichaCompletaDeJugador | null;
    error: string | null;
  } | null>(null);
  const pestana = params.get("vista") === "carrera" ? "carrera" : "actual";
  const setPestana = (vista: string) => setParams({ vista }, true);
  const [editor, setEditor] = useState<{
    jugadorId: string;
    plantilla: Awaited<ReturnType<typeof cargarPlantilla>>;
  } | null>(null);
  const [cargandoEditor, setCargandoEditor] = useState(false);
  const [trayendo, setTrayendo] = useState(false);
  const [trayendoCifras, setTrayendoCifras] = useState(false);
  const cargar = useCallback(async (id: string) => {
    const r = await cargarFichaCompletaDeJugador(id);
    setEstado({ id, ficha: r.ok ? r.datos : null, error: r.ok ? null : r.error });
  }, []);
  useEffect(() => {
    if (!jugadorId) return;
    let vigente = true;
    void cargarFichaCompletaDeJugador(jugadorId)
      .catch(sinConexion)
      .then((r) => {
        if (vigente)
          setEstado({ id: jugadorId, ficha: r.ok ? r.datos : null, error: r.ok ? null : r.error });
      });
    return () => {
      vigente = false;
    };
  }, [jugadorId]);

  if (!jugadorId)
    return (
      <div className={styles.ficha}>
        <EmptyState title="Elige un jugador en Plantilla." />
      </div>
    );
  if (!estado || estado.id !== jugadorId) return <LoadingState title="Cargando la ficha…" />;
  if (estado.error)
    return (
      <div className={styles.ficha}>
        <EmptyState title={estado.error} />
      </div>
    );
  const f = estado.ficha;
  if (!f)
    return (
      <div className={styles.ficha}>
        <EmptyState title="Ese jugador ya no está." />
      </div>
    );
  const j = f.jugador;
  const inscripcionReciente = j.inscripciones[0];
  const dorsal =
    inscripcionReciente &&
    !j.inscripciones.some(
      (i) =>
        i.temporada === inscripcionReciente.temporada && i.dorsal !== inscripcionReciente.dorsal,
    )
      ? inscripcionReciente.dorsal
      : null;
  const senior = f.actual.find((x) => x.categoria === "Senior")?.temporadaId;
  const plantilla = editor?.jugadorId === j.id ? editor.plantilla : null;
  const activa = plantilla?.filas.find((fila) => fila.jugador.id === j.id);
  const consultaVeteranos = params.get("origen") === "veteranos";
  const admin = acceso?.rol !== "tecnico" && !consultaVeteranos;
  const datosPersonales = [
    j.apodo ? j.nombre : null,
    edad(j.fechaNacimiento),
    j.posicionesConocidas.join(", "),
  ].filter(Boolean);

  async function editar() {
    if (!senior || cargandoEditor) return;
    setCargandoEditor(true);
    try {
      const datos = await cargarPlantilla("Senior", senior);
      if (!datos.temporada || !datos.filas.some((fila) => fila.jugador.id === j.id)) {
        showToast("El jugador ya no está inscrito en el Senior actual.", "error");
        return;
      }
      setEditor({ jugadorId: j.id, plantilla: datos });
    } catch {
      showToast("No se pudo cargar la inscripción.", "error");
    } finally {
      setCargandoEditor(false);
    }
  }

  async function traer() {
    setTrayendo(true);
    const r = await traerTemporadasJugador(jugadorId!).catch(sinConexion);
    setTrayendo(false);
    if (!r.ok) return showToast(r.error, "error");
    const { leidas, pendientes, avisos, errores } = r.datos;
    const mensaje = [
      leidas ? `Temporadas traídas: ${leidas}.` : "",
      pendientes ? `Pendientes: ${pendientes}.` : "",
      ...avisos,
      ...errores,
    ]
      .filter(Boolean)
      .join(" ");
    showToast(mensaje || "Sin temporadas nuevas.", errores.length ? "error" : "success");
    await cargar(jugadorId!);
  }

  /** Sus cifras de esta temporada, ya, sin esperar a que le toque en la pasada de la noche. */
  async function traerCifras() {
    setTrayendoCifras(true);
    const r = await traerCifrasDelJugadorRfgf(jugadorId!).catch(() => null);
    setTrayendoCifras(false);
    if (!r) return showToast("No se pudo hablar con la federación.", "error");
    if (!r.ok) return showToast(r.error, "error");
    showToast(
      r.datos
        ? "Cifras de esta temporada traídas de la federación."
        : "La federación aún no lo tiene en ningún acta de esta temporada.",
    );
    await cargar(jugadorId!);
  }

  return (
    <article className={styles.ficha} aria-label={`Ficha de ${j.nombre}`}>
      <header className={styles.cabeceraJugador}>
        <IdentidadJugador
          nombre={j.nombre}
          nombreVisible={j.apodo || j.nombre}
          fotoUrl={j.fotoUrl}
          dorsal={dorsal}
          completa
        >
          {datosPersonales.length > 0 && <p>{datosPersonales.join(" · ")}</p>}
          <div className={styles.chips}>
            {j.inscripciones.slice(0, 4).map((i) => (
              <span key={`${i.temporada}-${i.categoria}`} className={styles.chip}>
                {i.temporada} · {i.categoria}
                {i.dorsal !== null && i.dorsal !== dorsal ? ` · ${i.dorsal}` : ""}
              </span>
            ))}
          </div>
        </IdentidadJugador>
        {senior && !consultaVeteranos && (
          <Button
            variant="secondary"
            size="sm"
            className={styles.editarFicha}
            aria-label="Editar"
            title="Editar"
            disabled={cargandoEditor}
            aria-busy={cargandoEditor || undefined}
            onClick={() => void editar()}
          >
            <span aria-hidden="true" />
          </Button>
        )}
        {f.avisosDisciplina.map((d) => {
          // Una línea: la situación como marca y, del apercibido, solo la cuenta; el porqué
          // completo queda en el texto de ayuda.
          const situacion = d.situacion
            ? d.situacion.charAt(0).toLocaleUpperCase("es") + d.situacion.slice(1)
            : "";
          const detalle =
            d.situacion === "apercibido" ? `${d.enCiclo}/${d.ciclo} amarillas` : d.motivo.trim();
          return (
            <p
              key={d.competicionId}
              className={styles.avisoDisciplina}
              data-situacion={d.situacion ?? undefined}
              title={d.motivo}
            >
              <strong>⚑ {situacion}</strong>
              {detalle && <span>{detalle}</span>}
            </p>
          );
        })}
      </header>
      <BajasJugador key={jugadorId} jugadorId={jugadorId} />
      {!consultaVeteranos && activa && plantilla?.temporada && (
        <EditorJugador
          jugador={activa.jugador}
          destino={{
            temporadaId: plantilla.temporada.id,
            temporadaNombre: plantilla.temporada.nombre,
            categoria: "Senior",
          }}
          dorsalesOcupados={
            new Map(
              plantilla.filas.flatMap(({ jugador: j }) =>
                j.dorsal !== null && j.id !== jugadorId ? [[j.dorsal, j.nombre] as const] : [],
              ),
            )
          }
          onCerrar={() => setEditor(null)}
          onGuardado={() => {
            setEditor(null);
            void cargar(j.id);
            showToast("Cambios guardados");
          }}
          onQuitar={() => {
            setEditor(null);
            showConfirm(`¿Quitar a ${j.nombre} del Senior actual?`, async () => {
              const r = await quitarJugadorDeTemporada(activa.jugador.inscripcion_id);
              if (r.ok) navigate("/admin/jugadores");
              else showToast(r.error, "error");
            });
          }}
        />
      )}
      <div className={styles.carrilVista} role="group" aria-label="Vista de la ficha">
        {(
          [
            ["actual", "Esta temporada"],
            ["carrera", "Carrera"],
          ] as const
        ).map(([valor, etiqueta]) => (
          <button
            key={valor}
            type="button"
            aria-pressed={pestana === valor}
            onClick={() => startTransition(() => void setPestana(valor))}
          >
            {pestana === valor && (
              <ViewTransition
                name="indicador-ficha-jugador"
                share="indicador-subnav"
                default="none"
              >
                <span className={styles.carrilIndicador} aria-hidden="true" />
              </ViewTransition>
            )}
            <span>{etiqueta}</span>
          </button>
        ))}
      </div>
      {pestana === "carrera" && (
        <>
          <section className={styles.bloque} aria-label="En la federación">
            <h3>Toda su carrera en la federación</h3>
            <CuadrosCifras cifras={f.total} />
            {(f.porLeer > 0 || admin) && (
              <div className={styles.acciones}>
                {admin && (
                  <Button
                    variant="secondary"
                    size="sm"
                    pending={trayendoCifras}
                    pendingLabel="Trayendo…"
                    onClick={() => void traerCifras()}
                  >
                    Traer cifras de esta temporada
                  </Button>
                )}
                {f.porLeer > 0 && (
                  <p className={styles.nota}>
                    {f.porLeer} {f.porLeer === 1 ? "temporada" : "temporadas"} por leer de la
                    federación.
                  </p>
                )}
                {admin && f.porLeer > 0 && (
                  <Button
                    variant="secondary"
                    size="sm"
                    pending={trayendo}
                    pendingLabel="Trayendo…"
                    onClick={() => void traer()}
                  >
                    Traer lo que falte
                  </Button>
                )}
              </div>
            )}
          </section>

          {f.temporadas.length > 0 && (
            <section className={styles.bloque} aria-label="Temporadas">
              <h3>Temporadas</h3>
              <div className={styles.tablaCaja}>
                <table className={styles.tabla}>
                  <thead>
                    <tr>
                      <th scope="col">Competición</th>
                      <th scope="col" title="Jugados">
                        PJ
                      </th>
                      <th scope="col" title="Titular">
                        Tit
                      </th>
                      <th scope="col" title="Goles">
                        G
                      </th>
                      <th scope="col" title="Amarillas">
                        TA
                      </th>
                      <th scope="col" title="Rojas">
                        TR
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {f.temporadas.map((t) => [
                      <tr key={t.temporada} className={styles.filaTemporada}>
                        <td>{t.temporada}</td>
                        <td>{t.total.jugados}</td>
                        <td>{t.total.titular}</td>
                        <td>{t.total.goles}</td>
                        <td>{t.total.amarillas + t.total.doblesAmarillas}</td>
                        <td>{t.total.rojas}</td>
                      </tr>,
                      ...t.grupos.map((g) => (
                        <tr key={`${t.temporada}-${g.competicion}-${g.grupo}`}>
                          <td>
                            {g.competicion}
                            <br />
                            <small className={styles.nota}>
                              {/* Sin grupo (liga de grupo único) no queda un «·» colgando. */}
                              {[g.categoria, g.grupo].filter(Boolean).join(" · ")}
                            </small>
                          </td>
                          {g.cifras ? (
                            <>
                              <td>{g.cifras.jugados}</td>
                              <td>{g.cifras.titular}</td>
                              <td>{g.cifras.goles ?? "—"}</td>
                              <td>{g.cifras.amarillas + g.cifras.doblesAmarillas}</td>
                              <td>{g.cifras.rojas}</td>
                            </>
                          ) : (
                            <td colSpan={5}>Por leer</td>
                          )}
                        </tr>
                      )),
                    ])}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
      {pestana === "actual" && !f.actual.length && (
        <EmptyState title="Sin inscripción esta temporada." />
      )}
      {pestana === "actual" &&
        f.actual.map(({ temporadaId, categoria, ficha }) => (
          <section
            key={`${temporadaId}-${categoria}`}
            className={styles.bloque}
            aria-label={`Esta temporada · ${categoria}`}
          >
            <h3>Esta temporada · {categoria}</h3>
            {categoria === "Senior" && f.vestuario && !consultaVeteranos && (
              <Vestuario jugadorId={j.id} datos={f.vestuario} />
            )}
            {ficha.partidos.length > 0 && (
              <dl className={styles.resumenActual}>
                <div>
                  <dt>Jugados</dt>
                  <dd>{ficha.partidos.filter((p) => p.jugo).length}</dd>
                </div>
                <div>
                  <dt>Titular</dt>
                  <dd>{ficha.partidos.filter((p) => p.titular).length}</dd>
                </div>
                <div>
                  <dt>Goles</dt>
                  <dd>{ficha.partidos.reduce((n, p) => n + p.goles, 0)}</dd>
                </div>
              </dl>
            )}
            {ficha.partidos.length === 0 ? (
              <p className={styles.nota}>Todavía sin partidos con acta.</p>
            ) : (
              <ul className={styles.lista}>
                {ficha.partidos.map((p) => {
                  const r =
                    p.golesSantiso === null || p.golesRival === null
                      ? null
                      : p.golesSantiso > p.golesRival
                        ? "G"
                        : p.golesSantiso < p.golesRival
                          ? "P"
                          : "E";
                  const papel = !p.jugo ? "No jugó" : p.titular ? "Titular" : "Suplente";
                  const extras = [
                    p.goles ? `${p.goles} ${p.goles === 1 ? "gol" : "goles"}` : "",
                    p.amarillas ? "amarilla" : "",
                    p.rojas ? "roja" : "",
                  ].filter(Boolean);
                  return (
                    <li key={p.partidoId}>
                      <span>
                        {p.local ? "vs" : "en"} {p.rival}
                        <small>
                          J{p.jornada} · {fechaCorta(p.fecha)} · {papel}
                          {extras.length ? ` · ${extras.join(", ")}` : ""}
                        </small>
                      </span>
                      <span className={styles.marcador}>
                        {p.golesSantiso !== null && p.golesRival !== null
                          ? `${p.golesSantiso}–${p.golesRival}`
                          : "—"}
                        <Resultado r={r} />
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        ))}

      {pestana === "carrera" && (
        <>
          <OtrosClubes filas={f.otrosClubes} admin={admin} recargar={() => cargar(jugadorId!)} />

          {(f.clubesVistos.length > 0 || j.historial.length > 0) && (
            <section className={styles.bloque} aria-label="Otros equipos">
              <h3>Otros equipos</h3>
              {f.clubesVistos.length > 0 && (
                <ul className={styles.lista}>
                  {f.clubesVistos.map((c) => (
                    <li key={`${c.temporada}-${c.competicion}-${c.equipo}`}>
                      <span>
                        {c.equipoId ? (
                          <Link
                            href={`/admin/equipo?id=${encodeURIComponent(c.equipoId)}`}
                            transitionTypes={["nav-forward"]}
                          >
                            {c.equipo}
                          </Link>
                        ) : (
                          c.equipo
                        )}
                        <small>
                          {c.temporada} · {c.competicion} · visto en {c.alineaciones + c.eventos}{" "}
                          actas
                        </small>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {j.historial.length > 0 && (
                <ul className={styles.lista} aria-label="Historial apuntado">
                  {j.historial.map((linea) => (
                    <li key={linea}>
                      <span>{linea}</span>
                    </li>
                  ))}
                </ul>
              )}
              <p className={styles.nota}>
                La federación no publica los clubes anteriores de cada jugador: salen de las actas
                en las que se le ha visto y del historial apuntado en su ficha.
              </p>
            </section>
          )}
        </>
      )}
    </article>
  );
}

function Vestuario({
  jugadorId,
  datos: { asistencia, multas },
}: {
  jugadorId: string;
  datos: NonNullable<FichaCompletaDeJugador["vestuario"]>;
}) {
  return (
    <section className={styles.vestuario} aria-label="Vestuario">
      <h4>Vestuario</h4>
      <dl>
        <div>
          <dt>
            <Link href="/admin/adestramentos">Adestramentos</Link>
          </dt>
          <dd>
            <strong>{asistencia ? `${asistencia.porcentaje} %` : "—"}</strong>
            {asistencia && (
              <small>
                <abbr title="Tardanzas sin justificar">T</abbr> {asistencia.tardanzas} ·{" "}
                <abbr title="Faltas sin justificar">F</abbr> {asistencia.faltas}
              </small>
            )}
          </dd>
        </div>
        <div>
          <dt>
            <Link href={`/admin/multas?persona=jugador:${encodeURIComponent(jugadorId)}`}>
              Multas
            </Link>
          </dt>
          <dd>
            <strong>
              {multas
                ? multas.pendiente
                  ? `Pendiente ${euros(multas.pendiente)}`
                  : "Al día"
                : "—"}
            </strong>
            {multas && <small>Cobrado {euros(multas.cobrado)}</small>}
          </dd>
        </div>
      </dl>
    </section>
  );
}
