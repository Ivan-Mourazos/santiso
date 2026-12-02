"use client";

import { sinConexion } from "@/lib/resultado";
import Link from "next/link";
import { useEffect, useState } from "react";
import boton from "@/components/ui/foundation/Button.module.css";
import { fechaPartido } from "@/lib/jornada/fecha";
import { Dialog } from "@/components/ui/foundation/Dialog";
import { Button } from "@/components/ui/foundation/Button";
import { ErrorState, EmptyState, LoadingState } from "@/components/ui/foundation/States";
import type { FilaClasificacion } from "@/lib/dto";
import { cargarFichaEquipo } from "@/lib/server/acciones/liga";
import styles from "./Clasificacion.module.css";
import { MarcaResultadoProvisional } from "../MarcaResultadoProvisional";
import { EstadoInterrupcion } from "../EstadoInterrupcion";

const DATOS: { clave: keyof FilaClasificacion; nombre: string }[] = [
  { clave: "puntos", nombre: "Puntos" },
  { clave: "jugados", nombre: "Partidos jugados" },
  { clave: "ganados", nombre: "Ganados" },
  { clave: "empatados", nombre: "Empatados" },
  { clave: "perdidos", nombre: "Perdidos" },
  { clave: "golesFavor", nombre: "Goles a favor" },
  { clave: "golesContra", nombre: "Goles en contra" },
];

function letra(goles: number, golesRival: number) {
  return goles > golesRival ? "V" : goles < golesRival ? "D" : "E";
}
const RESULTADOS = { V: "Victoria", E: "Empate", D: "Derrota" };

/**
 * Ficha de un equipo de la tabla, en una hoja: sus números, cómo llega (últimos cinco), lo que le
 * queda y quién le marca. Los números salen de la fila; lo demás se pide al abrirla.
 */
export default function FichaEquipo({
  competicionId,
  equipo,
  onClose,
}: {
  competicionId: string;
  equipo: { id: string; nombre: string };
  onClose: () => void;
}) {
  const [resultado, setResultado] = useState<Awaited<ReturnType<typeof cargarFichaEquipo>>>();
  const [intento, setIntento] = useState(0);
  useEffect(() => {
    let vigente = true;
    void cargarFichaEquipo(competicionId, equipo.id)
      .catch(sinConexion)
      .then((r) => {
        if (vigente) setResultado(r);
      });
    return () => {
      vigente = false;
    };
  }, [competicionId, equipo.id, intento]);
  const datos = resultado?.ok ? resultado.datos.detalle : null;
  const fila = resultado?.ok ? resultado.datos.fila : null;
  const completos = datos && datos.actasLeidas > 0 && datos.actasPendientes === 0;
  const cifra = (n: number) => n || (completos ? "0" : "—");
  return (
    <Dialog
      open
      onClose={onClose}
      title={equipo.nombre}
      closeLabel="Cerrar ficha"
      mobilePresentation="sheet"
      lightDismiss
      footer={
        <Link
          className={`${boton.button} ${boton.primary}`}
          href={`/admin/equipo?id=${encodeURIComponent(equipo.id)}`}
          transitionTypes={["nav-forward"]}
        >
          Ver la ficha completa
        </Link>
      }
    >
      <div className={styles.ficha}>
        {fila && resultado?.ok && (
          <>
            <div className={styles.fichaCabecera}>
              {fila.escudoUrl && (
                // eslint-disable-next-line @next/next/no-img-element -- media local
                <img src={fila.escudoUrl} alt="" />
              )}
              <p>
                <strong>{resultado.datos.puesto}º</strong> · {fila.puntos}{" "}
                {Math.abs(fila.puntos) === 1 ? "punto" : "puntos"}
              </p>
            </div>
            <section aria-label={`Estadísticas de ${fila.nombre}`}>
              <dl className={styles.fichaDatos}>
                {DATOS.map((d) => (
                  <div key={d.clave}>
                    <dt>{d.nombre}</dt>
                    <dd>{fila[d.clave]}</dd>
                  </div>
                ))}
              </dl>
            </section>
          </>
        )}
        {!resultado ? (
          <LoadingState title="Cargando partidos…" />
        ) : !resultado.ok ? (
          <ErrorState
            title={resultado.error}
            action={
              <Button
                onClick={() => {
                  setResultado(undefined);
                  setIntento((i) => i + 1);
                }}
              >
                Reintentar
              </Button>
            }
          />
        ) : datos === null ? (
          <EmptyState title="Sin partidos de este equipo en la competición." />
        ) : (
          <>
            {datos.jugados.length > 0 && (
              <section className={styles.fichaBloque} aria-label="Últimos resultados">
                <h3>Últimos resultados</h3>
                <ol className={styles.forma} aria-label="Forma">
                  {datos.jugados.slice(0, 5).map((p) => {
                    const resultado = letra(p.goles, p.golesRival);
                    return (
                      <li key={p.id} data-r={resultado} aria-label={RESULTADOS[resultado]}>
                        {resultado}
                      </li>
                    );
                  })}
                </ol>
                <ul className={styles.fichaPartidos}>
                  {datos.jugados.slice(0, 5).map((p) => (
                    <li key={p.id}>
                      <span>J{p.jornada}</span>
                      <Link
                        href={`/admin/partidos?partido=${encodeURIComponent(p.id)}`}
                        onClick={onClose}
                        transitionTypes={["nav-forward"]}
                      >
                        {p.casa ? "vs" : "en"} {p.rival}
                      </Link>
                      <strong>
                        {p.goles}–{p.golesRival}
                        {p.motivoProvisional && <MarcaResultadoProvisional />}
                      </strong>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {datos.pendientes.length > 0 && (
              <section className={styles.fichaBloque} aria-label="Próximos partidos">
                <h3>Próximos partidos</h3>
                <ul className={styles.fichaPartidos}>
                  {datos.pendientes.slice(0, 3).map((p) => (
                    <li key={p.id}>
                      <span>J{p.jornada}</span>
                      <Link
                        href={`/admin/partidos?partido=${encodeURIComponent(p.id)}`}
                        onClick={onClose}
                        transitionTypes={["nav-forward"]}
                      >
                        {p.casa ? "vs" : "en"} {p.rival}
                      </Link>
                      <span>{fechaPartido(p.fecha).dia}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {datos.interrumpidos.length > 0 && (
              <section className={styles.fichaBloque}>
                <h3>Partidos interrumpidos</h3>
                <ul className={styles.fichaPartidos}>
                  {datos.interrumpidos.map((p) => (
                    <li key={p.id}>
                      <span>J{p.jornada}</span>
                      <Link
                        href={`/admin/partidos?partido=${encodeURIComponent(p.id)}`}
                        onClick={onClose}
                        transitionTypes={["nav-forward"]}
                      >
                        {p.casa ? "vs" : "en"} {p.rival}
                      </Link>
                      <EstadoInterrupcion rotulo={p.rotulo} fecha={p.fecha} />
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <section className={styles.fichaBloque} aria-label="Goleadores">
              <h3>Goleadores</h3>
              {datos.goleadores.length > 0 ? (
                <ul className={styles.fichaPartidos}>
                  {datos.goleadores.slice(0, 5).map((g) => (
                    <li key={g.personaClave}>
                      <span>{g.persona}</span>
                      <strong>{g.goles}</strong>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={styles.fichaNota}>
                  {completos
                    ? "Sin goles de jugadores en las actas leídas."
                    : datos.actasPendientes
                      ? "Faltan datos del acta."
                      : "Sin actas jugadas."}
                </p>
              )}
            </section>
            <section className={styles.fichaBloque} aria-label="Tarjetas">
              <h3>Tarjetas</h3>
              <p className={styles.fichaNota}>
                Jugadores · {cifra(datos.tarjetas.amarillas)} amarillas ·{" "}
                {cifra(datos.tarjetas.rojas)} rojas
              </p>
              <p className={styles.fichaNota}>
                Técnicos · {cifra(datos.tarjetasTecnicos.amarillas)} amarillas ·{" "}
                {cifra(datos.tarjetasTecnicos.rojas)} rojas
              </p>
              {!completos && (
                <p className={styles.fichaNota}>
                  {datos.actasPendientes ? "Faltan datos del acta." : "Sin actas jugadas."}
                </p>
              )}
            </section>
          </>
        )}
      </div>
    </Dialog>
  );
}
