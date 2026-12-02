"use client";
import { TablaFinal } from "./ClasificacionesHistoricas";
import {
  esCopa,
  estadoClasificacion,
  nombreCompeticion,
  ordenarCompeticiones,
} from "@/lib/archivo-historico";
import { sinConexion } from "@/lib/resultado";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/foundation/Button";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/foundation/States";
import { cargarArchivoHistorico, cargarGrupoDeArchivo } from "@/lib/server/acciones/fichas-rfgf";
import type {
  ArchivoHistorico,
  GrupoDeArchivo,
  PartidoDeArchivo,
} from "@/lib/server/consultas/fichas-rfgf";
import { Resultado, fechaCorta } from "./comunes";
import styles from "./Fichas.module.css";

const ICONO: Record<PartidoDeArchivo["eventos"][number]["tipo"], string> = {
  gol: "⚽",
  gol_propia: "⚽ (p.p.)",
  amarilla: "🟨",
  doble_amarilla: "🟨🟨",
  roja: "🟥",
};

/**
 * Archivo de temporadas pasadas: por temporada, los grupos en los que jugó el club y sus partidos
 * traídos de la federación. Se completan solos; si falta alguno, se pide en Federación.
 */
export default function Archivo({ categoria }: { categoria: string }) {
  const [archivo, setArchivo] = useState<ArchivoHistorico | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [intento, setIntento] = useState(0);
  useEffect(() => {
    let vigente = true;
    void cargarArchivoHistorico(categoria)
      .catch(sinConexion)
      .then((r) => {
        if (!vigente) return;
        if (r.ok) setArchivo(r.datos);
        else setError(r.error);
      });
    return () => {
      vigente = false;
    };
  }, [categoria, intento]);

  if (error) {
    return (
      <ErrorState
        title="No se pudo cargar el archivo"
        detail={error}
        action={
          <Button
            variant="secondary"
            onClick={() => {
              setError(null);
              setIntento((previo) => previo + 1);
            }}
          >
            Reintentar
          </Button>
        }
      />
    );
  }
  if (!archivo) return <LoadingState title="Cargando el archivo…" />;
  if (archivo.length === 0)
    return (
      <EmptyState
        title={`Sin temporadas pasadas de ${categoria} todavía`}
        detail="Se traen solas de la federación, poco a poco, en la copia de uso diario."
      />
    );
  return (
    <div className={styles.ficha}>
      {archivo.map((t, i) => (
        <details key={t.temporada} className={styles.temporada} open={i === 0}>
          <summary>
            {t.temporada}
            <small>
              {t.grupos.length} {t.grupos.length === 1 ? "competición" : "competiciones"}
            </small>
          </summary>
          <div className={styles.temporadaContenido}>
            {ordenarCompeticiones(t.grupos).map((grupo) => (
              <GrupoHistorico
                key={grupo.codGrupo}
                grupo={grupo}
                nombre={nombreCompeticion(grupo, t.grupos)}
                categoria={categoria}
              />
            ))}
          </div>
        </details>
      ))}
    </div>
  );
}

function GrupoHistorico({
  grupo,
  nombre,
  categoria,
}: {
  grupo: GrupoDeArchivo;
  nombre: string;
  categoria: string;
}) {
  const [abiertoAlgunaVez, setAbiertoAlgunaVez] = useState(false);
  const c = grupo.clasificacion;
  const copa = esCopa(grupo);
  const propio = c?.estado === "leido" ? c.propia : null;
  return (
    <details
      name="grupos-archivo"
      className={styles.clasificacionHistorica}
      onToggle={(e) => {
        if (e.currentTarget.open) setAbiertoAlgunaVez(true);
      }}
    >
      <summary>
        <strong>{nombre}</strong>
        <span>
          {copa && c?.estado === "leido" && c.ronda
            ? `Llegó a ${c.ronda}`
            : propio
              ? `${propio.posicion}.º · ${propio.puntos} puntos · PJ ${propio.jugados} · G ${propio.ganados} · E ${propio.empatados} · P ${propio.perdidos} · GF ${propio.golesFavor} · GC ${propio.golesContra}`
              : estadoClasificacion(grupo)}
        </span>
      </summary>
      {abiertoAlgunaVez && (
        <DetalleHistorico
          categoria={categoria}
          codGrupo={grupo.codGrupo}
          nombre={nombre}
          copa={copa}
        />
      )}
    </details>
  );
}

function DetalleHistorico({
  categoria,
  codGrupo,
  nombre,
  copa,
}: {
  categoria: string;
  codGrupo: string;
  nombre: string;
  copa: boolean;
}) {
  const [detalle, setDetalle] = useState<Awaited<ReturnType<typeof cargarGrupoDeArchivo>> | null>(
    null,
  );
  const [intento, setIntento] = useState(0);
  useEffect(() => {
    let vigente = true;
    void cargarGrupoDeArchivo(categoria, codGrupo)
      .catch(sinConexion)
      .then((r) => {
        if (vigente) setDetalle(r);
      });
    return () => {
      vigente = false;
    };
  }, [categoria, codGrupo, intento]);

  if (!detalle) return <LoadingState title="Cargando competición…" />;
  if (!detalle.ok) {
    return (
      <ErrorState
        title="No se pudo cargar la competición"
        detail={detalle.error}
        action={
          <Button
            variant="secondary"
            onClick={() => {
              setDetalle(null);
              setIntento((previo) => previo + 1);
            }}
          >
            Reintentar
          </Button>
        }
      />
    );
  }
  if (!detalle.datos)
    return <p className={styles.nota}>La competición ya no está en el archivo.</p>;
  const c = detalle.datos.clasificacion;
  return (
    <div className={styles.detalleArchivo}>
      {!copa && c?.estado === "leido" && c.filas?.length ? (
        <TablaFinal clasificacion={c} nombre={nombre} />
      ) : null}
      {detalle.datos.partidos.length > 0 ? (
        <ul className={styles.lista}>
          {detalle.datos.partidos.map((p) => (
            <li key={p.id}>
              <span>
                {p.local} – {p.visitante}
                <small>
                  J{p.jornada} · {fechaCorta(p.fecha ?? p.fechaNominal)}
                  {p.enlaceActa && (
                    <>
                      {" · "}
                      <a
                        className={styles.chipActa}
                        href={p.enlaceActa}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Acta
                      </a>
                    </>
                  )}
                </small>
                {p.eventos.length > 0 && (
                  <small>
                    {p.eventos
                      .map(
                        (e) =>
                          `${ICONO[e.tipo]} ${e.persona}${e.minuto?.trim() ? ` ${e.minuto}'` : ""}`,
                      )
                      .join(" · ")}
                  </small>
                )}
                {p.aviso && <small>{p.aviso}</small>}
              </span>
              <span className={styles.marcador}>
                {p.golesLocal !== null && p.golesVisitante !== null
                  ? `${p.golesLocal}–${p.golesVisitante}`
                  : "—"}
                <Resultado r={p.resultado} />
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.nota}>Sin partidos traídos todavía.</p>
      )}
    </div>
  );
}
