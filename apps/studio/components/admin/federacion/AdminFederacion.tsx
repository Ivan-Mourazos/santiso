"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useStudio } from "@/components/studio/StudioContext";
import { Button } from "@/components/ui/foundation/Button";
import { Field, Select } from "@/components/ui/foundation/Fields";
import { ErrorState, LoadingState } from "@/components/ui/foundation/States";
import {
  cargarPantallaFederacion,
  comprobarCompeticionRfgf,
  guardarEnlaceRfgf,
  reintentarActaRfgf,
} from "@/lib/server/acciones/rfgf";
import { sinConexion, type Resultado } from "@/lib/resultado";
import { ProblemasFederacion } from "./ProblemasFederacion";
import PorEnlazar from "../equipos/PorEnlazar";
import TraerCalendario from "./TraerCalendario";
import s from "./Portada.module.css";

type Pantalla = Extract<
  Awaited<ReturnType<typeof cargarPantallaFederacion>>,
  { ok: true }
>["datos"];

const formato = new Intl.DateTimeFormat("es-ES", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

function momento(iso: string | null) {
  return iso && Number.isFinite(Date.parse(iso)) ? formato.format(new Date(iso)) : "—";
}

function frase(r: {
  resultados: number;
  actas: number;
  actasTratadas?: number;
  pendiente?: boolean;
  crucesNuevos?: number;
  horarios: string[];
  revisar: string[];
  avisos?: string[];
  errores: string[];
}) {
  const partes = [
    r.resultados && `Resultados: ${r.resultados}`,
    r.actasTratadas && `Actas tratadas: ${r.actasTratadas}`,
    r.actas && `Actas guardadas: ${r.actas}`,
    r.crucesNuevos && `Cruces nuevos: ${r.crucesNuevos}`,
    r.pendiente && "Comprobación a medias.",
    ...r.horarios,
    ...r.revisar,
    ...(r.avisos ?? []),
    ...r.errores,
  ].filter(Boolean);
  return partes.join(" · ") || "Sin novedades en la federación.";
}

const claveBorradores = "federacion:borradores";

function leerBorradores(): Record<string, string> {
  try {
    const guardados: unknown = JSON.parse(sessionStorage.getItem(claveBorradores) ?? "{}");
    if (guardados && typeof guardados === "object" && !Array.isArray(guardados)) {
      return Object.fromEntries(Object.entries(guardados).filter(([, valor]) => typeof valor === "string"));
    }
  } catch {
    // Si el navegador bloquea el almacenamiento, los borradores duran mientras la pantalla esté abierta.
  }
  return {};
}

interface Props {
  categoria: string;
  showToast: (msg: string, type?: "success" | "error" | "warning") => void;
}

export default function AdminFederacion({ categoria, showToast }: Props) {
  const { params, setParams } = useStudio();
  const elegida = params.get("competicion");
  const [pantalla, setPantalla] = useState<Pantalla | null>(null);
  const [borradores, setBorradores] = useState(leerBorradores);
  const [error, setError] = useState("");
  const [tarea, setTarea] = useState("");
  const turno = useRef(0);

  useEffect(() => {
    try {
      if (Object.keys(borradores).length) sessionStorage.setItem(claveBorradores, JSON.stringify(borradores));
      else sessionStorage.removeItem(claveBorradores);
    } catch {
      // La edición en memoria sigue disponible.
    }
  }, [borradores]);

  const cargar = useCallback(async () => {
    const id = ++turno.current;
    const r = await cargarPantallaFederacion(categoria, elegida).catch(sinConexion);
    if (turno.current !== id) return;
    if (!r.ok) return setError(r.error);
    setError("");
    setPantalla(r.datos);
  }, [categoria, elegida]);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setPantalla(null);
      void cargar();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [cargar]);
  // Una reserva ajena debe liberar los controles incluso si la pantalla sigue abierta.
  const ocupacion = pantalla?.salud.ocupado;
  useEffect(() => {
    if (tarea) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void cargar();
    }, ocupacion ? 5000 : 60000);
    return () => window.clearInterval(timer);
  }, [ocupacion, tarea, cargar]);

  async function ejecutar<T>(
    clave: string,
    accion: () => Promise<Resultado<T>>,
    informar: (datos: T) => void,
  ) {
    if (tarea) return;
    setTarea(clave);
    try {
      const r = await accion().catch(sinConexion);
      if (r.ok) informar(r.datos);
      else showToast(r.error, "error");
      await cargar();
    } finally {
      setTarea("");
    }
  }
  if (error)
    return (
      <ErrorState
        title="No se pudo cargar Federación"
        detail={error}
        action={<Button onClick={() => void cargar()}>Reintentar</Button>}
      />
    );
  if (!pantalla) return <LoadingState title="Cargando Federación…" />;
  const { salud, competiciones, actualId, clubes, porDecidir, repaso } = pantalla;
  const actual = competiciones.find((c) => c.competicionId === actualId);
  const ocupado = Boolean(tarea || (salud.ocupado && !salud.fondo));
  const actas = competiciones.flatMap((c) => c.revisar);
  const tablas = competiciones.filter((c) => c.diferencias.length);
  // Un aviso sin nada guardado no es un éxito: se enseña como problema, con lo parcial delante.
  const informar = (r: Parameters<typeof frase>[0]) => {
    const algoNuevo = r.resultados + r.actas + (r.actasTratadas ?? 0) + (r.crucesNuevos ?? 0) > 0;
    const problema = r.errores.length > 0 || (!algoNuevo && (r.avisos?.length ?? 0) > 0);
    showToast(frase(r), r.pendiente ? "warning" : problema ? "error" : "success");
  };

  return (
    <div className={s.portada}>
      <section className={s.panel} aria-labelledby="salud-federacion">
        <header>
          <h2 id="salud-federacion">Salud de la sincronización</h2>
        </header>
        <dl className={s.salud}>
          <div>
            <dt>Automático</dt>
            <dd>{salud.automatico ? "Activado" : "Desactivado"}</dd>
          </div>
          <div>
            <dt>Federación</dt>
            <dd>{salud.ocupado ?? (tarea ? "En curso" : "Disponible")}</dd>
          </div>
          <div>
            <dt>En cola</dt>
            <dd>{salud.enCola}</dd>
          </div>
          <div>
            <dt>Peticiones hoy</dt>
            <dd>{salud.peticiones} de 1.500</dd>
          </div>
          <div>
            <dt>Último éxito</dt>
            <dd>{momento(salud.exito)}</dd>
          </div>
          <div>
            <dt>Último fallo</dt>
            <dd>
              {momento(salud.fallo)}
              {salud.motivoFallo && <small>{salud.motivoFallo}</small>}
            </dd>
          </div>
          <div>
            <dt>Último corte</dt>
            <dd>
              {momento(salud.corte)}
              {salud.motivoCorte && (
                <small>
                  {salud.motivoCorte} · hasta {momento(salud.hasta)}
                </small>
              )}
            </dd>
          </div>
          <div>
            <dt>Pausa de Codex</dt>
            <dd>{salud.pausaCodex ? `Hasta ${momento(salud.pausaCodex)}` : "Sin pausa"}</dd>
          </div>
        </dl>
        {(repaso.jugadores > 0 || repaso.alineacionesPropias + repaso.alineacionesResto > 0) && (
          <p className={s.repaso}>
            Repaso pendiente · Actas sin fichas de jugadores: {repaso.jugadores} · Sin alineaciones:{" "}
            {repaso.alineacionesPropias + repaso.alineacionesResto}
          </p>
        )}
      </section>
      <section className={s.panel} aria-label="Competición">
        <header>
          <h2>Competición</h2>
        </header>
        <div className={s.cuerpo}>
          {!actual ? (
            <p>Sin competiciones esta temporada.</p>
          ) : (
            <>
              {competiciones.length > 1 ? (
                <Select
                  label="Competición"
                  value={actual.competicionId}
                  disabled={Boolean(tarea)}
                  onChange={(e) => {
                    ++turno.current;
                    setParams({ competicion: e.target.value }, true, true);
                  }}
                >
                  {competiciones.map((c) => (
                    <option key={c.competicionId} value={c.competicionId}>
                      {c.nombre}
                    </option>
                  ))}
                </Select>
              ) : (
                <strong>{actual.nombre}</strong>
              )}
              {actual.enlace &&
                (actual.partidos ? (
                  <>
                    <p>
                      {actual.partidos} {actual.partidos === 1 ? "partido" : "partidos"} · Última
                      comprobación {momento(actual.comprobadoEn)}
                    </p>
                    <Button
                      disabled={ocupado}
                      pending={tarea === "comprobar"}
                      pendingLabel="Comprobando…"
                      onClick={() =>
                        void ejecutar(
                          "comprobar",
                          () => comprobarCompeticionRfgf(actual.competicionId),
                          informar,
                        )
                      }
                    >
                      Comprobar esta competición
                    </Button>
                  </>
                ) : (
                  <TraerCalendario
                    key={"calendario:" + actual.competicionId + actual.enlace}
                    competicionId={actual.competicionId}
                    previa={pantalla.previa}
                    bloqueado={ocupado && tarea !== "calendario"}
                    onOcupado={(v) => setTarea(v ? "calendario" : "")}
                    onHecho={cargar}
                    showToast={showToast}
                  />
                ))}
              <details
                className={s.ajustes}
                key={actual.competicionId + actual.enlace}
                open={!actual.enlace}
              >
                <summary>Ajustes de la competición</summary>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void ejecutar(
                      "enlace",
                      () =>
                        guardarEnlaceRfgf(
                          actual.competicionId,
                          borradores[actual.competicionId] ?? actual.enlace,
                        ),
                      () => {
                        setBorradores((prev) => {
                          const copia = { ...prev };
                          delete copia[actual.competicionId];
                          return copia;
                        });
                        showToast("Enlace guardado.");
                      },
                    );
                  }}
                >
                  <Field
                    label={`Enlace de ${actual.nombre}`}
                    type="url"
                    inputMode="url"
                    placeholder="https://www.futgal.es/…"
                    disabled={ocupado}
                    value={borradores[actual.competicionId] ?? actual.enlace}
                    onChange={(e) =>
                      setBorradores({ ...borradores, [actual.competicionId]: e.target.value })
                    }
                  />
                  <Button
                    type="submit"
                    variant={actual.enlace ? "secondary" : "primary"}
                    pending={tarea === "enlace"}
                    disabled={
                      ocupado ||
                      (borradores[actual.competicionId] ?? actual.enlace) === actual.enlace
                    }
                  >
                    Guardar enlace
                  </Button>
                </form>
              </details>
            </>
          )}
        </div>
      </section>
      <section className={s.panel} aria-label="Incidencias">
        <header>
          <h2>Incidencias</h2>
          {actas.length + tablas.length > 0 && <span>{actas.length + tablas.length}</span>}
        </header>
        <div className={s.cuerpo}>
          {!actas.length && !tablas.length && <p>Sin incidencias en {categoria}.</p>}
          <ProblemasFederacion
            actas={actas}
            ocupado={ocupado}
            reintentando={tarea}
            onReintentar={(codigo) =>
              void ejecutar(codigo, () => reintentarActaRfgf(codigo), informar)
            }
          />
          {tablas.map((c) => (
            <div key={c.competicionId}>
              <strong>{c.nombre} · Clasificación</strong>
              <ul>
                {c.diferencias.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
              <Link
                href={`/admin/clasificacion?competicion=${c.competicionId}&categoria=${encodeURIComponent(categoria)}`}
              >
                Ver clasificación
              </Link>
            </div>
          ))}
        </div>
      </section>
      <section className={`${s.panel} ${s.enlaces}`} aria-label="Escudos, clubes e histórico">
        <Link href="/admin/escudos">
          {porDecidir > 0 ? `Escudos · ${porDecidir} por decidir` : "Escudos"}
        </Link>
        {clubes > 0 && (
          <PorEnlazar
            categoria={categoria}
            total={clubes}
            showToast={showToast}
            alResolver={cargar}
          />
        )}
        <Link href={`/admin/archivo?categoria=${encodeURIComponent(categoria)}`}>
          Histórico · Ver en Archivo
        </Link>
      </section>
    </div>
  );
}
