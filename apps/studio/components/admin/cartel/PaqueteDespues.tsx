"use client";
/* eslint-disable @next/next/no-img-element -- PNG recién preparado en memoria, sin optimizador */
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/foundation/Button";
import { Dialog } from "@/components/ui/foundation/Dialog";
import type { FormatoCartel, PeticionCartel } from "@/lib/cartel2/modelo";
import { exportable } from "./PilotoCartel";
import { SalidaCartel } from "./SalidaCartel";
import s from "./PaqueteDespues.module.css";

/** Lo de después del partido, que se publica junto: el Resultado y O Noso 11. */
export const PASOS_DESPUES = ["resultado", "noso11"] as const;
export type PasoDespues = (typeof PASOS_DESPUES)[number];

const NOMBRE: Record<PasoDespues, string> = { resultado: "Resultado", noso11: "O Noso 11" };
/** Nombre de cada imagen del carrusel, en su orden. */
const FICHERO: Record<PasoDespues, string> = {
  resultado: "1-resultado.png",
  noso11: "2-o-noso-11.png",
};

/**
 * El Resultado y O Noso 11 en un carrusel. Como el de Próximos, no se guarda nada: la vista
 * previa es el cartel en vivo y «Preparar» hace los PNG con los datos del momento para
 * compartirlos o descargarlos a la vez, en orden. Si cambian los datos, hay que volver a
 * prepararlo. (Hasta el 03/12/2026 se guardaban en `carteles_partido`; la tabla queda inactiva.)
 */
export function PaqueteDespues({
  peticiones,
  lista,
  antesDePreparar,
  formato,
  soloResultado,
  showToast,
  previa,
}: {
  peticiones: Record<PasoDespues, PeticionCartel>;
  /** `false` mientras falte algo para que la vista previa sea la definitiva (colores, acta). */
  lista: boolean;
  /** Guarda la colocación de O Noso 11 antes de preparar. Devuelve el mensaje si falla. */
  antesDePreparar: () => Promise<string | null>;
  formato: FormatoCartel;
  soloResultado: boolean;
  showToast: (msg: string, type?: "success" | "error") => void;
  previa: (paso: PasoDespues) => ReactNode;
}) {
  const pasos: readonly PasoDespues[] = soloResultado ? ["resultado"] : PASOS_DESPUES;
  const clave = JSON.stringify(pasos.map((p) => peticiones[p]));
  const [paquete, setPaquete] = useState<{ clave: string; archivos: File[] } | null>(null);
  const [fallo, setFallo] = useState<{ clave: string; mensaje: string } | null>(null);
  const [progreso, setProgreso] = useState<{ hecho: number; total: number } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [viendo, setViendo] = useState<{ paso: PasoDespues; url: string } | null>(null);
  const bloqueo = useRef(false);
  const render = useRef<{ clave: string; control: AbortController } | null>(null);
  const listo = paquete?.clave === clave ? paquete.archivos : null;
  const falloActual = fallo?.clave === clave ? fallo.mensaje : null;
  const que = soloResultado ? "resultado" : "carrusel";

  // Si cambian los datos mientras se prepara, ese carrusel ya no vale: se corta.
  useLayoutEffect(() => {
    if (render.current && render.current.clave !== clave) render.current.control.abort();
  }, [clave]);
  useLayoutEffect(() => () => render.current?.control.abort(), []);

  async function preparar() {
    if (bloqueo.current || !lista) return;
    bloqueo.current = true;
    setOcupado(true);
    setFallo(null);
    const control = new AbortController();
    const claveNueva = clave;
    render.current = { clave: claveNueva, control };
    try {
      const errorColocacion = soloResultado ? null : await antesDePreparar();
      if (errorColocacion) throw new Error(`${NOMBRE.noso11}: ${errorColocacion}`);
      const archivos: File[] = [];
      for (const [i, paso] of pasos.entries()) {
        setProgreso({ hecho: i + 1, total: pasos.length });
        const respuesta = await fetch("/api/carteles/png", {
          method: "POST",
          signal: control.signal,
          headers: { "content-type": "application/json" },
          body: JSON.stringify(await exportable(peticiones[paso])),
        });
        if (respuesta.status === 422) {
          const aviso = (await respuesta.json()) as { error: string };
          throw new Error(`${NOMBRE[paso]}: ${aviso.error}`);
        }
        if (!respuesta.ok) throw new Error(`No se pudo preparar el ${que}. Vuelve a intentarlo.`);
        archivos.push(new File([await respuesta.blob()], FICHERO[paso], { type: "image/png" }));
      }
      if (!control.signal.aborted) {
        setPaquete({ clave: claveNueva, archivos });
        showToast(soloResultado ? "Resultado listo para compartir." : "Carrusel listo para compartir.");
      }
    } catch (e) {
      if (!control.signal.aborted)
        setFallo({
          clave: claveNueva,
          mensaje: e instanceof Error ? e.message : `No se pudo preparar el ${que}.`,
        });
    } finally {
      bloqueo.current = false;
      render.current = null;
      setOcupado(false);
      setProgreso(null);
    }
  }

  function ver(paso: PasoDespues, archivo: File) {
    setViendo({ paso, url: URL.createObjectURL(archivo) });
  }
  function cerrar() {
    if (viendo) URL.revokeObjectURL(viendo.url);
    setViendo(null);
  }

  return (
    <section className={s.carrusel} aria-label="Después del partido: carrusel">
      <ol className={s.piezas} aria-label="Imágenes del carrusel">
        {pasos.map((paso, i) => {
          const archivo = listo?.[i];
          return (
            <li key={paso} className={s.pieza}>
              <h3>
                {i + 1} · {NOMBRE[paso]}
              </h3>
              {previa(paso)}
              {archivo && (
                <div className={s.accionesPieza}>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => ver(paso, archivo)}
                    aria-label={`Ver en grande: ${NOMBRE[paso]}`}
                  >
                    Ver
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <div className={s.acciones}>
        {!listo && (
          <Button onClick={() => void preparar()} disabled={ocupado || !lista}>
            {ocupado
              ? `Preparando ${que}…`
              : falloActual
                ? `Reintentar ${que}`
                : `Preparar ${que}`}
          </Button>
        )}
        <SalidaCartel archivos={listo} disabled={ocupado} showToast={showToast} />
      </div>
      <div className={s.estado}>
        <p role="status">
          {progreso
            ? `Preparando la imagen ${progreso.hecho} de ${progreso.total}…`
            : listo
              ? null
              : "Prepara las imágenes para compartirlas. Si cambias algo, vuelve a prepararlas."}
        </p>
        {falloActual && <p role="alert">{falloActual}</p>}
      </div>
      <Dialog open={viendo !== null} onClose={cerrar} title={viendo ? NOMBRE[viendo.paso] : ""}>
        {viendo && (
          <img
            className={s.grande}
            src={viendo.url}
            alt={`${NOMBRE[viendo.paso]} · ${formato === "historia" ? "Historia" : "Publicación"}`}
          />
        )}
      </Dialog>
    </section>
  );
}
