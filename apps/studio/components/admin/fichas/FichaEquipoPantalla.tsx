"use client";
/* eslint-disable @next/next/no-img-element -- escudos de la media local */
import { sinConexion } from "@/lib/resultado";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useStudio } from "@/components/studio/StudioContext";
import { Button } from "@/components/ui/foundation/Button";
import { EmptyState, LoadingState } from "@/components/ui/foundation/States";
import { categoriaDe } from "@/lib/navigation/contexto";
import { cargarIdEquipoPropio } from "@/lib/server/acciones/equipos";
import { cargarFichaDeEquipo } from "@/lib/server/acciones/fichas-rfgf";
import type { FichaDeEquipo } from "@/lib/server/consultas/fichas-rfgf";
import { Resultado, fechaCorta } from "./comunes";
import styles from "./Fichas.module.css";
import { MarcaResultadoProvisional } from "../MarcaResultadoProvisional";
import { EstadoInterrupcion } from "../EstadoInterrupcion";
import DirectivaDelClub from "./DirectivaDelClub";
import EditorAspectoEquipo from "./EditorAspectoEquipo";

/**
 * Una lista larga, recortada a sus primeras filas con «Ver todos»: la ficha medía más de tres
 * pantallas por los partidos de otras temporadas y los 25 jugadores del rival.
 */
function Recortada<T>({
  filas,
  primeras,
  nombre,
  fila,
}: {
  filas: T[];
  primeras: number;
  nombre: string;
  fila: (f: T) => React.ReactNode;
}) {
  const [todas, setTodas] = useState(false);
  const vistas = todas ? filas : filas.slice(0, primeras);
  return (
    <>
      <ul className={styles.lista}>{vistas.map(fila)}</ul>
      {filas.length > primeras && (
        <button
          type="button"
          className={styles.verTodos}
          aria-expanded={todas}
          onClick={() => setTodas((v) => !v)}
        >
          {todas ? "Ver menos" : `Ver ${nombre} (${filas.length})`}
        </button>
      )}
    </>
  );
}

/** «Amarilla · negro · negras» con las bolitas de color delante. */
function Equipacion({ club }: { club: NonNullable<FichaDeEquipo["club"]> }) {
  const e = club.equipacion;
  const palabras = [e.camiseta, e.pantalon, e.medias].filter(Boolean);
  if (palabras.length === 0) return <>Sin equipación publicada</>;
  return (
    <>
      <span className={styles.colores} aria-hidden="true">
        {[e.color, e.color2].filter(Boolean).map((c) => (
          <span key={c} style={{ background: c! }} />
        ))}
      </span>
      Camiseta {e.camiseta?.toLowerCase() ?? "—"} · pantalón {e.pantalon?.toLowerCase() ?? "—"} ·
      medias {e.medias?.toLowerCase() ?? "—"}
    </>
  );
}

/**
 * Ficha de un equipo: de dónde es, sus colores y su campo (de la federación y de sus partidos),
 * qué tal le va esta temporada y todo lo que ha jugado contra el Santiso.
 */
export default function FichaEquipoPantalla({ equipoId: pedido }: { equipoId: string | null }) {
  const { acceso, params } = useStudio();
  // Sin `id` (Más → UD Santiso, Plantilla): la ficha del equipo propio de la categoría.
  const categoria = categoriaDe(params);
  const [propio, setPropio] = useState<{ categoria: string; id: string | null } | null>(null);
  const equipoId = pedido ?? (propio?.categoria === categoria ? propio.id : null);
  const [estado, setEstado] = useState<{
    id: string;
    version: number;
    ficha: FichaDeEquipo | null;
    error: string | null;
  } | null>(null);
  const [version, setVersion] = useState(0);
  const [editando, setEditando] = useState(false);
  useEffect(() => {
    if (pedido) return;
    let vigente = true;
    void cargarIdEquipoPropio(categoria)
      .catch(() => null)
      .then((id) => {
        if (vigente) setPropio({ categoria, id });
      });
    return () => {
      vigente = false;
    };
  }, [pedido, categoria]);
  useEffect(() => {
    if (!equipoId) return;
    let vigente = true;
    void cargarFichaDeEquipo(equipoId)
      .catch(sinConexion)
      .then((r) => {
        if (!vigente) return;
        setEstado({
          id: equipoId,
          version,
          ficha: r.ok ? r.datos : null,
          error: r.ok ? null : r.error,
        });
      });
    return () => {
      vigente = false;
    };
  }, [equipoId, version]);

  if (!pedido && propio?.categoria !== categoria) return <LoadingState title="Cargando la ficha…" />;
  if (!equipoId) return <EmptyState title="Elige un equipo desde la clasificación o Partidos." />;
  // Al volver a cargar tras «Editar» se queda la ficha vieja a la vista, sin parpadeo.
  if (!estado || estado.id !== equipoId) return <LoadingState title="Cargando la ficha…" />;
  if (estado.error) return <EmptyState title={estado.error} />;
  const f = estado.ficha;
  if (!f) return <EmptyState title="Ese equipo ya no está." />;
  const club = f.club;
  const lugar = [club?.localidad, club?.provincia].filter(Boolean).join(", ");
  const t = f.contraSantiso.totales;

  return (
    <article className={styles.ficha} aria-label={`Ficha de ${f.equipo.nombre}`}>
      <header className={styles.cabecera}>
        {f.equipo.escudoUrl ? (
          <img className={styles.imagen} src={f.equipo.escudoUrl} alt="" />
        ) : (
          <span className={styles.sinImagen} aria-hidden="true" />
        )}
        <div className={styles.nombre}>
          <h2>{f.equipo.nombre}</h2>
          <p>{lugar || "Localidad sin datos de la federación"}</p>
          <div className={styles.chips}>
            <span className={`${styles.chip} ${styles.chipAcento}`}>{f.equipo.categoria}</span>
            {f.equipo.propio && <span className={styles.chip}>Nuestro</span>}
          </div>
          {/* Solo el administrador; el servidor lo vuelve a comprobar al guardar. */}
          {acceso?.rol !== "tecnico" && (
            <div className={styles.accionesCabecera}>
              <Button size="sm" variant="secondary" onClick={() => setEditando(true)}>
                Editar escudo y colores
              </Button>
            </div>
          )}
        </div>
      </header>
      {editando && (
        <EditorAspectoEquipo
          equipo={{
            id: f.equipo.id,
            nombre: f.equipo.nombre,
            escudoUrl: f.equipo.escudoUrl,
            escudo3d: f.equipo.escudo3d,
            color: f.equipo.color,
            color2: f.equipo.color2,
          }}
          onCerrar={() => setEditando(false)}
          onGuardado={() => {
            setEditando(false);
            setVersion((v) => v + 1);
          }}
        />
      )}
      {f.equipo.propio && <DirectivaDelClub categoria={f.equipo.categoria} />}
      {f.equipo.escudoPorRevisar && (
        <p className={styles.chip}>
          <Link href="/admin/escudos">Escudo pendiente de revisión en Escudos</Link>
        </p>
      )}

      <section className={styles.bloque} aria-label="Club">
        <h3>Club</h3>
        <dl className={styles.datos}>
          {club ? (
            <>
              <div>
                <dt>Equipación</dt>
                <dd>
                  <Equipacion club={club} />
                </dd>
              </div>
              {club.direccion && (
                <div>
                  <dt>Dirección</dt>
                  <dd>
                    {club.direccion}
                    {club.codigoPostal ? ` · ${club.codigoPostal}` : ""}
                  </dd>
                </div>
              )}
              {(club.fechaFundacion || club.fechaInscripcionFederacion) && (
                <div>
                  <dt>{club.fechaFundacion ? "Fundado" : "Inscrito"}</dt>
                  <dd>{fechaCorta(club.fechaFundacion ?? club.fechaInscripcionFederacion)}</dd>
                </div>
              )}
              {club.numeroEquipos !== null && (
                <div>
                  <dt>Equipos</dt>
                  <dd>{club.numeroEquipos} en la federación</dd>
                </div>
              )}
            </>
          ) : (
            <div>
              <dt>Federación</dt>
              <dd>Sin enlazar todavía con su club de la federación</dd>
            </div>
          )}
          <div>
            <dt>Campo</dt>
            <dd>
              {f.campoHabitual
                ? `${f.campoHabitual.nombre}${f.campoHabitual.poblacion ? ` · ${f.campoHabitual.poblacion}` : ""}`
                : "Sin partidos en casa apuntados"}
            </dd>
          </div>
        </dl>
      </section>

      {!f.equipo.propio && (
        <section className={`${styles.bloque} ${styles.enfrentamientos}`} aria-label="Contra el Santiso">
          <h3>Contra el Santiso</h3>
          {t.jugados === 0 ? (
            <p className={styles.nota}>Todavía no hay partidos contra el Santiso en el Studio.</p>
          ) : (
            <>
              <div className={styles.cuadros}>
                {(
                  [
                    ["Jugados", t.jugados],
                    ["Ganados", t.ganados],
                    ["Empatados", t.empatados],
                    ["Perdidos", t.perdidos],
                    ["Goles", `${t.golesFavor}–${t.golesContra}`],
                  ] as const
                ).map(([nombre, valor]) => (
                  <div key={nombre} className={styles.cuadro}>
                    <strong>{valor}</strong>
                    <span>{nombre}</span>
                  </div>
                ))}
              </div>
              <Recortada
                filas={f.contraSantiso.partidos}
                primeras={3}
                nombre="todos los partidos"
                fila={(p) => (
                  <li key={p.id}>
                    <span>
                      {p.local} – {p.visitante}
                      <small>
                        {p.temporada} · {p.competicion} · J{p.jornada}
                        {!p.rotulo && ` · ${fechaCorta(p.fecha)}`}
                      </small>
                    </span>
                    {p.rotulo ? (
                      <EstadoInterrupcion rotulo={p.rotulo} fecha={p.fecha} />
                    ) : (
                      <span className={styles.marcador}>
                        {p.golesLocal !== null && p.golesVisitante !== null
                          ? `${p.golesLocal}–${p.golesVisitante}`
                          : "—"}
                        {p.motivoProvisional && <MarcaResultadoProvisional />}
                        <Resultado r={p.resultado} />
                      </span>
                    )}
                  </li>
                )}
              />
            </>
          )}
        </section>
      )}

      {f.jugadoresVistos.length > 0 && (
        <section className={`${styles.bloque} ${styles.plantilla}`} aria-label="Jugadores vistos en actas">
          <h3>Plantilla · jugadores vistos en actas</h3>
          <Recortada
            filas={f.jugadoresVistos}
            primeras={5}
            nombre="todos los jugadores"
            fila={(j) => (
              <li key={j.persona}>
                <span>
                  {j.dorsal !== null ? `${j.dorsal} · ` : ""}
                  {j.persona}
                  <small>
                    {/* Sin alineaciones leídas solo se sabe de sus goles y tarjetas. */}
                    {j.partidos
                      ? `${j.partidos} ${j.partidos === 1 ? "partido" : "partidos"}`
                      : "En goles y tarjetas"}
                    {j.titular ? ` · ${j.titular} de titular` : ""}
                    {j.amarillas ? ` · ${j.amarillas} amarillas` : ""}
                    {j.rojas ? ` · ${j.rojas} rojas` : ""}
                  </small>
                </span>
                {j.goles > 0 && (
                  <span className={styles.marcador} aria-label={`${j.goles} goles`}>
                    {j.goles}
                  </span>
                )}
              </li>
            )}
          />
        </section>
      )}

      {f.temporada.map(({ competicionId, competicion, ficha }) => {
        const ultimos = ficha.jugados.slice(0, 5);
        const goleadores = ficha.goleadores.slice(0, 5);
        return (
          <section
            key={competicionId}
            className={`${styles.bloque} ${styles.temporadaEquipo}`}
            aria-label={competicion}
          >
            <h3>Esta temporada</h3>
            <h4>{competicion}</h4>
            {ultimos.length > 0 && (
              <ul className={styles.lista} aria-label="Últimos partidos">
                {ultimos.map((p) => {
                  const r = p.goles > p.golesRival ? "G" : p.goles < p.golesRival ? "P" : "E";
                  return (
                    <li key={p.id}>
                      <span>
                        <Link
                          href={`/admin/partidos?partido=${encodeURIComponent(p.id)}`}
                          transitionTypes={["nav-forward"]}
                        >
                          {p.casa ? "vs" : "en"} {p.rival}
                        </Link>
                        <small>
                          J{p.jornada} · {fechaCorta(p.fecha)}
                        </small>
                      </span>
                      <span className={styles.marcador}>
                        {p.goles}–{p.golesRival}
                        {p.motivoProvisional && <MarcaResultadoProvisional />}
                        <Resultado r={r} />
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
            {ficha.pendientes.slice(0, 1).map((p) => (
              <p key={p.id} className={styles.nota}>
                Próximo: J{p.jornada}{" "}
                <Link
                  href={`/admin/partidos?partido=${encodeURIComponent(p.id)}`}
                  transitionTypes={["nav-forward"]}
                >
                  {p.casa ? "vs" : "en"} {p.rival}
                </Link>{" "}
                · {fechaCorta(p.fecha)}
              </p>
            ))}
            {ficha.interrumpidos.length > 0 && (
              <ul className={styles.lista} aria-label="Partidos interrumpidos">
                {ficha.interrumpidos.map((p) => (
                  <li key={p.id}>
                    <span>
                      <Link
                        href={`/admin/partidos?partido=${encodeURIComponent(p.id)}`}
                        transitionTypes={["nav-forward"]}
                      >
                        {p.casa ? "vs" : "en"} {p.rival}
                      </Link>
                      <small>J{p.jornada}</small>
                    </span>
                    <EstadoInterrupcion rotulo={p.rotulo} fecha={p.fecha} />
                  </li>
                ))}
              </ul>
            )}
            {/* Con sus jugadores ya listados arriba, los goleadores no se repiten. */}
            {goleadores.length > 0 && f.jugadoresVistos.length === 0 && (
              <ul className={styles.lista} aria-label="Goleadores">
                {goleadores.map((g) => (
                  <li key={g.personaClave}>
                    <span>{g.persona}</span>
                    <span className={styles.marcador}>{g.goles}</span>
                  </li>
                ))}
              </ul>
            )}
            <p className={styles.nota}>
              Tarjetas de jugadores:{" "}
              {ficha.tarjetas.amarillas ||
                (ficha.actasLeidas && !ficha.actasPendientes ? "0" : "—")}{" "}
              amarillas ·{" "}
              {ficha.tarjetas.rojas || (ficha.actasLeidas && !ficha.actasPendientes ? "0" : "—")}{" "}
              rojas
              {(ficha.tarjetasTecnicos.amarillas > 0 || ficha.tarjetasTecnicos.rojas > 0) &&
                ` · Técnicos: ${ficha.tarjetasTecnicos.amarillas} amarillas · ${ficha.tarjetasTecnicos.rojas} rojas`}
            </p>
          </section>
        );
      })}
    </article>
  );
}
