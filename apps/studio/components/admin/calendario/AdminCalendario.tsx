"use client";

import Link from "next/link";
import { useState } from "react";
import { useStudio, useUnsavedChanges } from "@/components/studio/StudioContext";
import { Button } from "@/components/ui/foundation/Button";
import { Chevron } from "@/components/ui/foundation/Chevron";
import { Select } from "@/components/ui/foundation/Fields";
import { FiltrosMovil, useEsMovil } from "@/components/ui/foundation/FiltrosMovil";
import { partidosRecientes } from "@/lib/calendario/partidos-recientes";
import { EmptyState, ErrorState, LoadingState, StateLink } from "@/components/ui/foundation/States";
import { borrarJornada } from "@/lib/server/acciones/calendario";
import SelectorCompeticion from "../SelectorCompeticion";
import RivalesLocales from "./RivalesLocales";
import Descansos from "./Descansos";
import DialogoJornadas from "./DialogoJornadas";
import FilaPartido, { CabeceraPartidos } from "./FilaPartido";
import NuevoPartido from "./NuevoPartido";
import { useCalendario } from "./useCalendario";
import styles from "./Calendario.module.css";

interface Props {
  showToast: (msg: string, type?: "success" | "error") => void;
  showConfirm: (msg: string, onConfirm: () => void) => void;
  categoria: string;
}

/** Nombre visible de una jornada: número y, si la tiene, su fase. */
const nombreJornada = (j: { numero: number; nombre_fase?: string | null }) =>
  `Jornada ${j.numero}${j.nombre_fase ? ` · ${j.nombre_fase}` : ""}`;

/**
 * «Amistosos y torneos» (antes Calendario): jornadas, partidos y descansos para crear lo que no
 * está en futgal.es; lo de la federación llega solo y se repasa en Federación. Las piezas viven
 * aparte; aquí solo se elige qué se ve y se reparte. Crear temporadas y competiciones ya no se
 * hace aquí: tienen su pantalla (Temporadas y Equipos) y se enlazan.
 */
export default function AdminCalendario({ showToast, showConfirm, categoria }: Props) {
  const c = useCalendario(categoria);
  const movil = useEsMovil();
  const [anterioresEn, setAnterioresEn] = useState<string | null>(null);
  const claveAnteriores = `${categoria}/${c.selectedSeasonId}/${c.selectedCompetitionId}`;
  const anterioresAbiertos = anterioresEn === claveAnteriores;
  const recientes = partidosRecientes(c.partidos);
  const partidosVisibles = movil && !anterioresAbiertos ? recientes.actuales : c.partidos;
  const { setParams, acceso } = useStudio();
  const [dialogo, setDialogo] = useState<"jornadas" | "rivales" | null>(null);
  /** Solo en móvil: lo que se usa una vez al año (crear o borrar jornadas) queda plegado. */
  const [gestion, setGestion] = useState(false);
  useUnsavedChanges(c.partidos.some(c.conCambios));

  const competicion = c.competicionesEnCategoria.find((x) => x.id === c.selectedCompetitionId);
  const jornada = c.jornadas.find((j) => j.id === c.selectedJornada);
  const indiceJornada = c.jornadas.findIndex((j) => j.id === c.selectedJornada);

  function borrarLaJornada() {
    if (!jornada) return;
    showConfirm(
      `¿Eliminar la ${nombreJornada(jornada)} con todos sus partidos? La clasificación se recalculará.`,
      async () => {
        const resultado = await borrarJornada(jornada.id);
        if (!resultado.ok) return showToast(resultado.error, "error");
        await c.cargarJornadas();
        showToast("Jornada borrada");
      },
    );
  }

  if (!c.contextoListo && !c.errorCompeticiones) {
    return <LoadingState title="Cargando contexto deportivo…" />;
  }
  if (c.errorCompeticiones) {
    return (
      <ErrorState
        title="No se pudieron cargar las competiciones"
        detail={c.errorCompeticiones}
        action={<Button onClick={() => void c.loadCompeticiones()}>Reintentar</Button>}
      />
    );
  }

  return (
    <div className={styles.panel}>
      <section className={styles.bloque} aria-label="Qué se ve">
        <div className={styles.selectores}>
          <FiltrosMovil
            resumen={[
              c.temporadas.find((t) => t.id === c.selectedSeasonId)?.nombre ?? "Temporada",
              competicion?.nombre ?? "Sin competición",
            ].join(" · ")}
          >
            {/* Con una sola temporada no hay nada que elegir. */}
            {c.temporadas.length > 1 && (
              <Select
                label="Temporada"
                value={c.selectedSeasonId}
                onChange={(e) =>
                  setParams({ temporada: e.target.value, competicion: null, jornada: null })
                }
              >
                {c.temporadas.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.nombre}
                    {t.activa ? " (activa)" : ""}
                  </option>
                ))}
              </Select>
            )}
            {c.competicionesEnCategoria.length === 0 ? (
              <Select label="Competición" value="" disabled>
                <option value="">Sin competiciones</option>
              </Select>
            ) : (
              <SelectorCompeticion
                competiciones={c.competicionesEnCategoria}
                value={c.selectedCompetitionId}
                onChange={c.setSelectedCompetitionId}
                onFijada={c.loadCompeticiones}
              />
            )}
            {c.vista === "jornada" && (
              <Select
                label="Jornada"
                value={c.selectedJornada ?? ""}
                onChange={(e) => c.setSelectedJornada(e.target.value || null)}
                disabled={c.jornadas.length === 0}
              >
                {c.jornadas.length === 0 && <option value="">Sin jornadas</option>}
                {c.jornadas.map((j) => (
                  <option key={j.id} value={j.id}>
                    {nombreJornada(j)}
                  </option>
                ))}
              </Select>
            )}
          </FiltrosMovil>
          {/* Solo en móvil: pasar de jornada con un toque, sin abrir los filtros. */}
          {c.vista === "jornada" && jornada && (
            <div className={styles.pasoJornada} role="group" aria-label="Cambiar de jornada">
              <Button
                variant="secondary"
                aria-label="Jornada anterior"
                disabled={indiceJornada <= 0}
                onClick={() => c.setSelectedJornada(c.jornadas[indiceJornada - 1]?.id ?? null)}
              >
                <Chevron dir="izq" />
              </Button>
              <strong>{nombreJornada(jornada)}</strong>
              <Button
                variant="secondary"
                aria-label="Jornada siguiente"
                disabled={indiceJornada >= c.jornadas.length - 1}
                onClick={() => c.setSelectedJornada(c.jornadas[indiceJornada + 1]?.id ?? null)}
              >
                <Chevron dir="der" />
              </Button>
            </div>
          )}
          {/* Para corregir horas y campos de toda la temporada sin ir jornada a jornada. */}
          <div className={styles.vistas} role="group" aria-label="Qué partidos">
            <div className={styles.segmento}>
              <button
                type="button"
                aria-pressed={c.vista === "jornada"}
                onClick={() => c.setVista("jornada")}
              >
                Por jornada
              </button>
              <button
                type="button"
                aria-pressed={c.vista === "santiso"}
                aria-label="Partidos del Santiso"
                onClick={() => c.setVista("santiso")}
              >
                Del Santiso
              </button>
            </div>
            <button
              type="button"
              className={styles.masGestion}
              aria-expanded={gestion}
              aria-label={gestion ? "Ocultar gestión de jornadas" : "Gestión de jornadas"}
              onClick={() => setGestion((actual) => !actual)}
            >
              ⋯
            </button>
          </div>
        </div>

        <div className={styles.acciones} data-mas={gestion}>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setDialogo("jornadas")}
            disabled={!c.selectedCompetitionId || c.competicionEnlazada}
          >
            Jornadas…
          </Button>
          {jornada && !c.competicionEnlazada && c.vista === "jornada" && (
            <Button size="sm" variant="danger" onClick={borrarLaJornada}>
              Borrar jornada
            </Button>
          )}
          {competicion && c.competicionLocal && (
            <Button size="sm" variant="secondary" onClick={() => setDialogo("rivales")}>Rivales…</Button>
          )}
          {acceso?.rol !== "tecnico" && <p className={styles.nota}>
            <Link href="/admin/temporadas">Gestionar temporadas</Link> ·{" "}
            <Link href={`/admin/equipos?categoria=${encodeURIComponent(categoria)}`}>
              Gestionar competiciones
            </Link>
          </p>}
        </div>
      </section>

      {dialogo === "rivales" && competicion && c.competicionLocal && (
        <RivalesLocales competicion={competicion} categoria={categoria} cerrar={() => setDialogo(null)}
          actualizado={() => { void c.cargarBase(); showToast("Rivales actualizados"); }} />
      )}
      {c.competicionesEnCategoria.length === 0 ? (
        <EmptyState
          title={`${categoria} no tiene competiciones en esta temporada.`}
          detail={acceso?.rol === "tecnico" ? "El administrador puede añadir una competición." : "Puedes crearlas en Equipos o traerlas desde Federación."}
        />
      ) : c.cargando && c.jornadas.length === 0 ? (
        <LoadingState title="Cargando jornadas…" />
      ) : c.competicionEnlazada ? (
        <EmptyState
          title="Competición federada"
          detail={acceso?.rol === "tecnico" ? "Consulta sus partidos en Liga." : "Consulta sus partidos en Liga y actualiza sus datos en Federación."}
          action={acceso?.rol === "tecnico" ? (
            <StateLink href={`/admin/partidos?competicion=${encodeURIComponent(c.selectedCompetitionId ?? "")}&categoria=${encodeURIComponent(categoria)}`}>Ver partidos en Liga</StateLink>
          ) : (
            <StateLink href={`/admin/federacion?competicion=${encodeURIComponent(c.selectedCompetitionId ?? "")}&categoria=${encodeURIComponent(categoria)}`}>
              Abrir Federación
            </StateLink>
          )}
        />
      ) : c.vista === "santiso" ? (
        <section className={styles.bloque} aria-label="Partidos del Santiso">
          <h3 className={styles.titulo}>Partidos del Santiso{!movil && " · toda la temporada"}</h3>
          {movil && recientes.anteriores.length > 0 && (
            <Button
              size="sm"
              variant="secondary"
              aria-expanded={anterioresAbiertos}
              aria-controls="partidos-santiso-lista"
              onClick={() => setAnterioresEn(anterioresAbiertos ? null : claveAnteriores)}
            >
              {anterioresAbiertos
                ? "Ocultar anteriores"
                : `Ver anteriores (${recientes.anteriores.length})`}
            </Button>
          )}
          <p className={`${styles.nota} ${styles.vacio}`}>
            Corrige aquí fecha, hora y campo de cada partido; cada fila se guarda con su botón.
          </p>
          {c.partidos.length === 0 ? (
            <p className={`${styles.nota} ${styles.vacio}`}>
              El Santiso no tiene partidos en esta competición.
            </p>
          ) : (
            <div id="partidos-santiso-lista" className={`${styles.partidos} ${styles.vacio}`}>
              <CabeceraPartidos conContexto />
              {partidosVisibles.map((p) => {
                const suJornada = c.jornadas.find((j) => j.id === p.jornada_id);
                return (
                  <FilaPartido
                    key={p.id}
                    contexto={suJornada ? nombreJornada(suJornada) : undefined}
                    partido={p}
                    local={c.nombreEquipo(p.equipo_local_id)}
                    visitante={c.nombreEquipo(p.equipo_visitante_id)}
                    escudoLocal={c.escudoEquipo(p.equipo_local_id)}
                    escudoVisitante={c.escudoEquipo(p.equipo_visitante_id)}
                    campos={c.campos}
                    conCambios={c.conCambios(p)}
                    onEditar={(cambio) => c.editarPartido(p.id, cambio)}
                    onRecargar={c.cargarPartidos}
                    showToast={showToast}
                    showConfirm={showConfirm}
                  />
                );
              })}
            </div>
          )}
        </section>
      ) : !jornada ? (
        <EmptyState
          title="Esta competición todavía no tiene jornadas."
          detail="Créalas en «Jornadas…», de una en una o todas de golpe."
          action={<Button onClick={() => setDialogo("jornadas")}>Crear jornadas</Button>}
        />
      ) : (
        <>
          <section
            className={styles.bloque}
            aria-label={`Partidos de la ${nombreJornada(jornada)}`}
          >
            <h3 className={styles.titulo}>
              Partidos · <strong className={styles.fase}>{nombreJornada(jornada)}</strong>
            </h3>
            {c.partidos.length === 0 ? (
              <p className={styles.nota}>No hay partidos registrados en esta jornada.</p>
            ) : (
              <div className={styles.partidos}>
                <CabeceraPartidos />
                {c.partidos.map((p) => (
                  <FilaPartido
                    key={p.id}
                    partido={p}
                    local={c.nombreEquipo(p.equipo_local_id)}
                    visitante={c.nombreEquipo(p.equipo_visitante_id)}
                    escudoLocal={c.escudoEquipo(p.equipo_local_id)}
                    escudoVisitante={c.escudoEquipo(p.equipo_visitante_id)}
                    campos={c.campos}
                    conCambios={c.conCambios(p)}
                    onEditar={(cambio) => c.editarPartido(p.id, cambio)}
                    onRecargar={c.cargarPartidos}
                    showToast={showToast}
                    showConfirm={showConfirm}
                  />
                ))}
              </div>
            )}
          </section>

          <NuevoPartido
            key={`partido-${jornada.id}`}
            jornadaId={jornada.id}
            equipos={c.equipos}
            campos={c.campos}
            partidos={c.partidos}
            ocupados={c.ocupados}
            onCreado={() => c.cargarPartidos()}
            showToast={showToast}
          />

          <Descansos
            key={`descanso-${jornada.id}`}
            jornadaId={jornada.id}
            equipos={c.equipos}
            descansos={c.descansos}
            ocupados={c.ocupados}
            nombreEquipo={c.nombreEquipo}
            onCambiado={c.cargarDescansos}
            showToast={showToast}
            showConfirm={showConfirm}
          />
        </>
      )}

      {dialogo === "jornadas" && competicion && !c.competicionEnlazada && (
        <DialogoJornadas
          competicionId={competicion.id}
          competicion={competicion.nombre}
          onCerrar={() => setDialogo(null)}
          onCreadas={c.cargarJornadas}
          showToast={showToast}
        />
      )}
    </div>
  );
}
