"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/foundation/Button";
import { Field, Select } from "@/components/ui/foundation/Fields";
import { FiltrosMovil } from "@/components/ui/foundation/FiltrosMovil";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/foundation/States";
import { Tabs } from "@/components/ui/foundation/Tabs";
import type { Disciplina, Goleador } from "@/lib/liga/tablas";
import { cargarLiga, guardarCicloAmarillas } from "@/lib/server/acciones/liga";
import { useStudio } from "@/components/studio/StudioContext";
import type { PantallaLiga } from "@/lib/server/consultas/liga";
import { useCompeticiones } from "@/lib/useCompeticiones";
import { DisciplinaPendiente } from "./AvisosPartido";
import { ICONO, NOMBRE_TIPO } from "../eventos-presentacion";
import styles from "./Liga.module.css";

interface Props {
  categoria: string;
  showToast: (msg: string, type?: "success" | "error") => void;
}

const SITUACION = {
  expulsado: "Expulsado",
  sancionado: "Sancionado",
  apercibido: "Apercibido",
} as const;

function Goleadores({ filas, propios }: { filas: Goleador[]; propios: Set<string> }) {
  if (filas.length === 0) return <p className={styles.vacio}>Todavía no hay goles cargados.</p>;
  return (
    <ol className={styles.lista} aria-label="Goleadores de la liga">
      {filas.map((g) => (
        <li
          key={`${g.equipoId}-${g.personaClave}`}
          className={styles.fila}
          data-propio={propios.has(g.equipoId)}
        >
          <span className={styles.puesto}>{g.puesto}</span>
          <span className={styles.quien}>
            <strong>{g.persona}</strong>
            <small>{g.equipo}</small>
          </span>
          <span className={styles.cifra} aria-label={`${g.goles} goles`}>
            <span aria-hidden="true">{ICONO.gol}</span>
            {g.goles}
          </span>
        </li>
      ))}
    </ol>
  );
}

function Tarjetas({
  filas,
  propios,
  ciclo,
}: {
  ciclo: number;
  filas: Disciplina[];
  propios: Set<string>;
}) {
  if (filas.length === 0) return <p className={styles.vacio}>Todavía no hay tarjetas cargadas.</p>;
  return (
    <ul className={styles.lista} aria-label="Tarjetas de la liga">
      {filas.map((d) => (
        <li
          key={`${d.equipoId}-${d.personaClave}`}
          className={styles.fila}
          data-propio={propios.has(d.equipoId)}
          data-situacion={d.situacion ?? undefined}
        >
          <span className={styles.quien}>
            <strong>{d.persona}</strong>
            <small>{d.equipo}</small>
            {d.situacion && (
              <small className={styles.motivo}>
                <b>{SITUACION[d.situacion]}.</b> {d.motivo}
              </small>
            )}
          </span>
          <span className={styles.tarjetas}>
            <span aria-label={`${NOMBRE_TIPO.tarjeta_amarilla}: ${d.enCiclo} de ${ciclo}`}>
              <span aria-hidden="true">{ICONO.tarjeta_amarilla}</span>
              {d.enCiclo}/{ciclo}
            </span>
            {d.expulsiones > 0 && (
              <span aria-label={`${d.expulsiones} expulsiones`}>
                <span aria-hidden="true">{ICONO.tarjeta_roja}</span>
                {d.expulsiones}
              </span>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Goleadores y tarjetas de toda la liga, de todos los equipos. Salen de las actas que la
 * sincronización con la federación va cargando sola; aquí solo se consultan. Lo que falte se
 * trae en Federación, que es donde está «Ponerse al día».
 */
export default function AdminLiga({ categoria, showToast }: Props) {
  const {
    selectedCompetitionId,
    competicionesEnCategoria,
    loadingCompeticiones,
    errorCompeticiones,
    loadCompeticiones,
  } = useCompeticiones(categoria, true);
  const { acceso, params, setParams } = useStudio();
  const puedeGestionar = categoria === "Senior" && acceso?.rol !== "tecnico";
  const [pantalla, setPantalla] = useState<PantallaLiga | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  const pestana = params.get("vista") === "tarjetas" ? "tarjetas" : "goleadores";
  const soloAvisos = params.get("avisos") === "1";
  const [ciclo, setCiclo] = useState("");
  const [guardando, setGuardando] = useState(false);
  const generacion = useRef(0);

  const cargar = useCallback(async (competicionId: string) => {
    const esta = ++generacion.current;
    setCargando(true);
    setError(null);
    try {
      const resultado = await cargarLiga(competicionId);
      if (esta !== generacion.current) return;
      if (!resultado.ok) {
        setError(resultado.error);
        return;
      }
      setPantalla(resultado.datos);
      setCiclo(String(resultado.datos.ciclo));
    } catch {
      if (esta === generacion.current) setError("No se pudieron cargar los datos de la liga.");
    } finally {
      if (esta === generacion.current) setCargando(false);
    }
  }, []);
  useEffect(() => {
    if (selectedCompetitionId) void cargar(selectedCompetitionId);
  }, [selectedCompetitionId, cargar]);

  async function guardarCiclo() {
    if (!selectedCompetitionId || guardando) return;
    setGuardando(true);
    try {
      const resultado = await guardarCicloAmarillas(selectedCompetitionId, Number(ciclo));
      if (!resultado.ok) {
        showToast(resultado.error, "error");
        return;
      }
      showToast("Ciclo de amarillas guardado");
      await cargar(selectedCompetitionId);
    } finally {
      setGuardando(false);
    }
  }

  if (loadingCompeticiones) return <LoadingState title="Cargando competiciones…" />;
  if (errorCompeticiones)
    return (
      <ErrorState
        title={errorCompeticiones}
        action={<Button onClick={() => void loadCompeticiones()}>Reintentar</Button>}
      />
    );
  if (competicionesEnCategoria.length === 0)
    return <EmptyState title={`${categoria} no tiene competiciones esta temporada.`} />;

  const propios = new Set(pantalla?.propios ?? []);
  const equipos = pantalla?.equipos ?? [];
  const equipoElegido = equipos.find((e) => e.id === params.get("equipo"));
  const soloRival = equipoElegido?.id ?? "";
  const tarjetas = (pantalla?.disciplina ?? []).filter(
    (d) => !soloRival || d.equipoId === soloRival,
  );
  const avisos = tarjetas.filter((d) => d.situacion);

  return (
    <div className={styles.panel}>
      <div className={styles.selectores}>
        {/* El equipo elegido tiene prioridad en el resumen; la hoja muestra ambos filtros. */}
        <FiltrosMovil
          ajustarResumen
          resumen={
            equipoElegido?.nombre ||
            (competicionesEnCategoria.find((c) => c.id === selectedCompetitionId)?.nombre ??
              "Competición")
          }
        >
          <Select
            label="Competición"
            value={selectedCompetitionId}
            onChange={(e) =>
              setParams({ competicion: e.target.value, equipo: null, jornada: null })
            }
          >
            {competicionesEnCategoria.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
          </Select>
          <Select
            label="Equipo"
            value={soloRival}
            onChange={(e) => setParams({ equipo: e.target.value || null })}
          >
            <option value="">Todos los equipos</option>
            {equipos.map((equipo) => (
              <option key={equipo.id} value={equipo.id}>
                {equipo.nombre}
              </option>
            ))}
          </Select>
        </FiltrosMovil>
      </div>
      {error ? (
        <ErrorState
          title={error}
          action={
            <Button onClick={() => selectedCompetitionId && void cargar(selectedCompetitionId)}>
              Reintentar
            </Button>
          }
        />
      ) : !pantalla || cargando ? (
        <LoadingState title="Cargando la liga…" />
      ) : (
        <>
          <p className={styles.estado} role="status">
            {pantalla.partidosJugados === 0 ? (
              "Todavía no se ha jugado ningún partido."
            ) : pantalla.partidosCargados < pantalla.partidosJugados ? (
              <>
                Actas leídas de {pantalla.partidosCargados} de {pantalla.partidosJugados}{" "}
                {pantalla.partidosJugados === 1 ? "partido" : "partidos"}.
                {pantalla.partidosSinLeer > 0 && ` Sin leer: ${pantalla.partidosSinLeer}.`}
                {pantalla.jornadasPorTraer.length > 0 &&
                  ` Faltan actas de ${pantalla.jornadasPorTraer.map((j) => `J${j}`).join(", ")}.`}
                {puedeGestionar && (
                  <>
                    {" "}
                    <Link href="/admin/federacion">Ir a Federación</Link>
                  </>
                )}
              </>
            ) : (
              `Al día: ${pantalla.partidosJugados} ${pantalla.partidosJugados === 1 ? "partido jugado" : "partidos jugados"}.`
            )}
          </p>
          <Tabs
            variant="segmentado"
            label="Datos de la liga"
            value={pestana}
            onValueChange={(vista) => setParams({ vista: vista === "tarjetas" ? "tarjetas" : null })}
            items={[
              {
                value: "goleadores",
                label: "Goleadores",
                content: (
                  <Goleadores
                    filas={pantalla.goleadores.filter(
                      (g) => !soloRival || g.equipoId === soloRival,
                    )}
                    propios={propios}
                  />
                ),
              },
              {
                value: "tarjetas",
                label: "Tarjetas",
                content: (
                  <div className={styles.vistaTarjetas}>
                    <Button
                      variant="secondary"
                      aria-pressed={soloAvisos}
                      onClick={() => setParams({ avisos: soloAvisos ? null : "1" })}
                    >
                      Solo avisos ({avisos.length})
                    </Button>
                    {pantalla.equiposPendientes.some((id) => !soloRival || soloRival === id) && (
                      <DisciplinaPendiente />
                    )}
                    {soloAvisos && !avisos.length ? (
                      <p className={styles.vacio}>Sin avisos confirmados.</p>
                    ) : (
                      <Tarjetas
                        filas={soloAvisos ? avisos : tarjetas}
                        propios={propios}
                        ciclo={pantalla.ciclo}
                      />
                    )}
                  </div>
                ),
              },
            ]}
          />
          <details className={styles.ajuste}>
            <summary>Cómo se calculan los avisos</summary>
            <p>
              Salen de las actas. Quien completa un ciclo de amarillas, o es expulsado, en el último
              partido de su equipo se pierde al menos el siguiente. Cuántos partidos caen por una
              roja lo decide el comité y no está en las actas: compruébalo.
            </p>
            {puedeGestionar && (
              <div className={styles.ciclo}>
                <Field
                  label="Amarillas por ciclo"
                  type="number"
                  inputMode="numeric"
                  min={2}
                  max={20}
                  value={ciclo}
                  onChange={(e) => setCiclo(e.target.value)}
                />
                <Button
                  variant="secondary"
                  pending={guardando}
                  disabled={Number(ciclo) === pantalla.ciclo}
                  onClick={() => void guardarCiclo()}
                >
                  Guardar
                </Button>
              </div>
            )}
          </details>
        </>
      )}
    </div>
  );
}
