"use client";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/foundation/Button";
import type { FormatoCartel, PeticionCartel } from "@/lib/cartel2/modelo";
import { SelectorFormato } from "./PaqueteAxenda";
import { VistaCartel } from "./PilotoCartel";
import s from "./CartelEquipo.module.css";

/**
 * El cartel de Convocatoria y de Once, dentro de su propia pantalla de Equipo. No tiene guardado
 * propio: se pinta en vivo con lo que hay en pantalla y solo se comparte cuando eso ya está
 * guardado, para que el cartel publicado diga lo mismo que Equipo. Cada vez se prepara un PNG
 * nuevo con el mismo Chromium que el resto de carteles.
 */
export function CartelEquipo({
  nombre,
  peticion,
  nombrePng,
  formato,
  onFormato,
  bloqueo,
  aviso,
  accion,
  opciones,
  showToast,
}: {
  /** «Convocatoria» u «Once inicial»: da nombre a la región y a la vista previa. */
  nombre: string;
  peticion: PeticionCartel;
  nombrePng: string;
  formato: FormatoCartel;
  onFormato: (formato: FormatoCartel) => void;
  /** Por qué aún no se puede compartir. La vista previa sigue en vivo. */
  bloqueo: string | null;
  /** Aviso que no impide compartir (faltan titulares). */
  aviso?: string | null;
  /** Lo que desbloquea la salida, si se puede hacer aquí mismo (guardar). */
  accion?: { etiqueta: string; pendiente: boolean; onClick: () => void } | null;
  /** Controles propios del cartel (Vestuario/Pública, copiar el pie). */
  opciones?: ReactNode;
  showToast: (msg: string, type?: "success" | "error") => void;
}) {
  return (
    <section className={s.cartel} aria-label={`${nombre}: cartel`}>
      <h4 className={s.titulo}>Cartel</h4>
      <div className={s.opciones}>
        {opciones}
        <SelectorFormato formato={formato} onChange={onFormato} etiqueta="Formato del cartel" />
      </div>
      {aviso && (
        <p className={s.aviso} role="status">
          {aviso}
        </p>
      )}
      {accion && (
        <Button
          className={s.accion}
          pending={accion.pendiente}
          pendingLabel="Guardando…"
          onClick={accion.onClick}
        >
          {accion.etiqueta}
        </Button>
      )}
      <VistaCartel
        etiqueta={`Vista previa: ${nombre}`}
        peticion={peticion}
        nombrePng={nombrePng}
        bloqueo={bloqueo}
        showToast={showToast}
      />
    </section>
  );
}
