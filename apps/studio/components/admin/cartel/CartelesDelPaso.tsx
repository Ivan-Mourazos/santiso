"use client";
/* eslint-disable @next/next/no-img-element -- PNG guardado en /media, sin optimizador */
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/foundation/Button";
import { Dialog } from "@/components/ui/foundation/Dialog";
import type { PeticionCartel } from "@/lib/cartel2/modelo";
import {
  estadoPaso,
  NOMBRE_FORMATO,
  PASOS,
  type CartelGuardado,
  type PasoCartel,
} from "@/lib/cartel2/pasos";
import { compartirArchivos } from "./compartirArchivos";
import s from "./CartelesDelPaso.module.css";

function cuando(iso: string) {
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return "";
  const dia = fecha.toLocaleDateString("es-ES", { day: "numeric", month: "numeric" });
  const hora = fecha.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  return `el ${dia} a las ${hora}`;
}

/**
 * Los carteles guardados de un paso del partido. «Generar» los hace todos a la vez (publicación
 * e historia si el paso tiene las dos) y quedan guardados: al volver se abren sin regenerar. Si
 * cambian los datos con los que se hicieron, se avisa y se ofrece actualizarlos; mientras tanto
 * sigue guardado el anterior.
 */
export function CartelesDelPaso({
  partidoId,
  paso,
  guardados: iniciales,
  preparar,
  motivo,
  showToast,
  onCambio,
  cambios = null,
  generarSecundario = false,
}: {
  partidoId: string;
  paso: PasoCartel;
  guardados: CartelGuardado[];
  /** Las peticiones de cada formato del paso, en el orden de `PASOS[paso].formatos`. */
  preparar: () => Promise<PeticionCartel[] | null>;
  /** Por qué todavía no se puede generar (falta algún dato). Vacío si se puede. */
  motivo?: string | null;
  showToast: (msg: string, type?: "success" | "error") => void;
  onCambio?: (guardados: CartelGuardado[]) => void;
  /**
   * Algo que cambia el cartel y que la huella del servidor no ve (la foto de fondo): el guardado
   * ya no vale aunque los datos del partido sigan iguales. Vacío si no hay cambios.
   */
  cambios?: string | null;
  generarSecundario?: boolean;
}) {
  const [guardados, setGuardados] = useState(iniciales);
  const [generando, setGenerando] = useState(false);
  const [fallo, setFallo] = useState<string | null>(null);
  const [viendo, setViendo] = useState<CartelGuardado | null>(null);
  // Los PNG ya descargados como fichero: compartir en iOS solo funciona justo tras el toque,
  // sin esperar a la red, así que se bajan antes.
  const [ficheros, setFicheros] = useState<Record<string, File>>({});
  const [falloDescargas, setFalloDescargas] = useState(false);
  const [intento, setIntento] = useState(0);
  const compartiendo = useRef(false);
  const estado =
    cambios && estadoPaso(guardados) === "hecho" ? "desactualizado" : estadoPaso(guardados);
  const { nombre } = PASOS[paso];

  useEffect(() => {
    let vigente = true;
    void Promise.all(
      guardados.map(async (g) => {
        const respuesta = await fetch(g.url, { cache: "no-store" });
        if (!respuesta.ok) throw new Error(String(respuesta.status));
        const nombreFichero = `${paso}-${g.formato}.png`;
        return [
          g.url,
          new File([await respuesta.blob()], nombreFichero, { type: "image/png" }),
        ] as const;
      }),
    )
      .then((pares) => {
        if (vigente) setFicheros(Object.fromEntries(pares));
      })
      .catch(() => {
        if (vigente) setFalloDescargas(true);
      });
    return () => {
      vigente = false;
    };
  }, [guardados, paso, intento]);

  async function generar() {
    setGenerando(true);
    setFallo(null);
    try {
      const preparadas = await preparar();
      if (!preparadas) return;
      const peticiones = preparadas;
      const respuesta = await fetch("/api/carteles/guardar", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ partidoId, paso, peticiones }),
      });
      if (!respuesta.ok) {
        const aviso = (await respuesta.json().catch(() => null)) as { error?: string } | null;
        setFallo(aviso?.error ?? "No se pudo generar el cartel.");
        return;
      }
      const nuevos = (await respuesta.json()) as CartelGuardado[];
      setFalloDescargas(false);
      setGuardados(nuevos);
      onCambio?.(nuevos);
      showToast(estado === "pendiente" ? "Cartel generado y guardado" : "Cartel actualizado");
    } catch {
      setFallo("No se pudo generar el cartel.");
    } finally {
      setGenerando(false);
    }
  }

  function descargar(g: CartelGuardado) {
    const enlace = document.createElement("a");
    const fichero = ficheros[g.url];
    const url = fichero ? URL.createObjectURL(fichero) : g.url;
    enlace.href = url;
    enlace.download = `${paso}-${g.formato}.png`;
    enlace.click();
    if (fichero) setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function compartir(g: CartelGuardado) {
    const fichero = ficheros[g.url];
    if (compartiendo.current) return;
    if (!fichero || !navigator.canShare?.({ files: [fichero] })) {
      descargar(g);
      return;
    }
    compartiendo.current = true;
    try {
      await navigator.share({ files: [fichero] });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) descargar(g);
    } finally {
      compartiendo.current = false;
    }
  }

  const archivos = guardados.map((g) => ficheros[g.url]).filter(Boolean);
  const listos = archivos.length === guardados.length;

  async function compartirTodos() {
    if (!listos || compartiendo.current) return;
    compartiendo.current = true;
    try {
      await compartirArchivos(archivos, nombre, "");
    } catch {
      showToast("No se pudo compartir el cartel.", "error");
    } finally {
      compartiendo.current = false;
    }
  }

  return (
    <section className={s.panel} aria-label={`${nombre}: carteles guardados`} data-estado={estado}>
      <p className={s.estado} role="status">
        {generando && "Generando el cartel. Puedes seguir consultando la vista previa."}
        {!generando && estado === "pendiente" && "Todavía sin generar."}
        {!generando && estado === "hecho" && `✓ Generado ${cuando(guardados[0]!.generadoEn)}.`}
        {!generando &&
          estado === "desactualizado" &&
          (cambios
            ? `⚠ ${cambios} Sigue guardado el anterior hasta que lo actualices.`
            : "⚠ Han cambiado los datos desde que se generó. Sigue guardado el anterior hasta que lo actualices.")}
      </p>
      {!generando && estado === "pendiente" && !motivo && !fallo && (
        <p className={s.motivo}>Genera el cartel para tener sus formatos listos para compartir.</p>
      )}
      {/* Sin miniaturas: la vista previa ya enseña el cartel. «Ver» lo abre en grande. */}
      {guardados.length > 0 && (
        <ul className={s.formatos} aria-label="Carteles guardados">
          {guardados.map((g) => (
            <li key={g.formato} className={s.formato}>
              <strong>
                {NOMBRE_FORMATO[g.formato]}
                <small>{g.formato === "historia" ? " · 9:16" : " · 4:5"}</small>
              </strong>
              <div className={s.acciones}>
                <Button
                  onClick={() => void compartir(g)}
                  aria-label={`Compartir: ${NOMBRE_FORMATO[g.formato]}`}
                >
                  Compartir
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => setViendo(g)}
                  aria-label={`Ver en grande: ${NOMBRE_FORMATO[g.formato]}`}
                >
                  Ver
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {guardados.length > 1 && (
        <div className={s.acciones}>
          <Button
            pending={!listos && !falloDescargas}
            pendingLabel="Preparando…"
            disabled={!listos}
            onClick={() => void compartirTodos()}
          >
            Compartir todos los formatos
          </Button>
        </div>
      )}
      {guardados.length > 1 && falloDescargas && !listos && (
        <>
          <p className={s.motivo} role="alert">
            No se pudo preparar el cartel para compartir.
          </p>
          <Button
            variant="secondary"
            onClick={() => {
              setFalloDescargas(false);
              setIntento((i) => i + 1);
            }}
          >
            Reintentar
          </Button>
        </>
      )}
      <Dialog
        open={viendo !== null}
        onClose={() => setViendo(null)}
        title={viendo ? `${nombre} · ${NOMBRE_FORMATO[viendo.formato]}` : nombre}
        footer={viendo && <Button onClick={() => void compartir(viendo)}>Compartir</Button>}
      >
        {viendo && (
          <img
            className={s.grande}
            src={viendo.url}
            alt={`${nombre} · ${NOMBRE_FORMATO[viendo.formato]}`}
          />
        )}
      </Dialog>
      {motivo && <p className={s.motivo}>{motivo}</p>}
      {fallo && (
        <p className={s.motivo} role="alert">
          {fallo}
        </p>
      )}
      <Button
        className={s.generar}
        variant={generarSecundario || estado === "hecho" ? "secondary" : "primary"}
        pending={generando}
        pendingLabel="Generando…"
        disabled={Boolean(motivo)}
        onClick={() => void generar()}
      >
        {fallo
          ? "Reintentar generación"
          : estado === "pendiente"
            ? paso === "once"
              ? "Guardar y generar historia 9:16"
              : "Generar cartel"
            : estado === "desactualizado"
              ? "Actualizar cartel"
              : "Volver a generar"}
      </Button>
    </section>
  );
}
