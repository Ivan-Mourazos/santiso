"use client";
import { personaDeActa } from "@/lib/liga/eventos";
import { sinConexion, type Resultado } from "@/lib/resultado";
import { useState } from "react";
import { useStudio } from "@/components/studio/StudioContext";
import { Button } from "@/components/ui/foundation/Button";
import {
  anadirJugadorDesdeActa,
  cargarPlantillaFrenteActas,
} from "@/lib/server/acciones/plantilla-actas";
import type { PlantillaFrenteActas as Comparacion } from "@/lib/server/consultas/plantilla-actas";
import styles from "./Plantilla.module.css";

/**
 * La plantilla frente a las actas de la federación de esta temporada: quién juega con el
 * Santiso y no está apuntado (con «Añadir a la plantilla») y quién está apuntado y aún no
 * salió en ningún acta. Se consulta al abrir el bloque de la temporada activa.
 */
export default function PlantillaFrenteActas({
  categoria,
  onAnadido,
}: {
  categoria: string;
  onAnadido: () => void;
}) {
  const { acceso, showToast } = useStudio();
  const [consulta, setConsulta] = useState<Resultado<Comparacion> | null>(null);
  const [cargando, setCargando] = useState(false);
  const [anadiendo, setAnadiendo] = useState<string | null>(null);
  const admin = acceso?.rol !== "tecnico";

  async function cargar() {
    setCargando(true);
    setConsulta(await cargarPlantillaFrenteActas(categoria).catch(sinConexion));
    setCargando(false);
  }

  async function anadir(codigo: string) {
    setAnadiendo(codigo);
    const r = await anadirJugadorDesdeActa(categoria, codigo).catch(sinConexion);
    setAnadiendo(null);
    if (!r.ok) return showToast(r.error, "error");
    showToast(
      `${r.datos.nombre} añadido a la plantilla${r.datos.dorsal !== null ? ` con el ${r.datos.dorsal}` : ""}.`,
    );
    setConsulta((d) =>
      d?.ok
        ? {
            ...d,
            datos: {
              ...d.datos,
              enActasSinPlantilla: d.datos.enActasSinPlantilla.filter((j) => j.codigo !== codigo),
            },
          }
        : d,
    );
    onAnadido();
  }

  const faltan = consulta?.ok ? consulta.datos.enActasSinPlantilla : [];
  const sinActa = consulta?.ok ? consulta.datos.enPlantillaSinActas : [];

  return (
    <details
      className={styles.temporadaAnterior}
      onToggle={(e) => {
        if (e.target === e.currentTarget && e.currentTarget.open && !consulta && !cargando)
          void cargar();
      }}
    >
      <summary>Plantilla y actas de la federación</summary>
      <section className={styles.frenteActas} aria-label="Comparación con las actas">
        {cargando && <p role="status">Cargando las actas…</p>}
        {!cargando && consulta && !consulta.ok && (
          <div>
            <p role="alert">{consulta.error}</p>
            <Button size="sm" variant="secondary" onClick={() => void cargar()}>
              Reintentar
            </Button>
          </div>
        )}
        {consulta?.ok && faltan.length === 0 && sinActa.length === 0 && (
          <p>La plantilla y las actas coinciden.</p>
        )}
        {faltan.length > 0 && (
          <div className={styles.frenteAviso}>
            <h4>Juegan y no están en la plantilla</h4>
            <ul>
              {faltan.map((j) => (
                <li key={j.codigo}>
                  <span>
                    <strong>{personaDeActa(j.nombre)}</strong>
                    <small>
                      {j.dorsales.length > 0 ? `Dorsal ${j.dorsales[0]} · ` : ""}
                      {j.partidos} {j.partidos === 1 ? "partido" : "partidos"} en actas
                      {j.titular ? ` · ${j.titular} de titular` : ""}
                    </small>
                  </span>
                  {admin && (
                    <Button
                      size="sm"
                      pending={anadiendo === j.codigo}
                      pendingLabel="Añadiendo…"
                      disabled={anadiendo !== null}
                      aria-label={`Añadir a la plantilla: ${personaDeActa(j.nombre)}`}
                      onClick={() => void anadir(j.codigo)}
                    >
                      Añadir
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
        {sinActa.length > 0 && (
          <details className={styles.frenteSinActas}>
            <summary>{sinActa.length} de la plantilla aún sin salir en ningún acta</summary>
            <p>
              {sinActa
                .map((j) => `${j.dorsal !== null ? `${j.dorsal} ` : ""}${j.nombre}`)
                .join(" · ")}
            </p>
          </details>
        )}
      </section>
    </details>
  );
}
