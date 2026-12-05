"use client";

import { useState } from "react";
import { useStudio } from "@/components/studio/StudioContext";
import { traerJornadaRfgf } from "@/lib/server/acciones/rfgf";

/** «Traer la jornada» en la línea de la fecha: resultados y actas de toda la jornada de una vez. */
export function TraerJornadaRfgf({
  competicionId,
  numero,
  className,
  onNovedades,
}: {
  competicionId: string;
  numero: number;
  className?: string;
  onNovedades: () => void | Promise<void>;
}) {
  const { showToast } = useStudio();
  const [trayendo, setTrayendo] = useState(false);

  async function traer() {
    if (trayendo) return;
    setTrayendo(true);
    try {
      const r = await traerJornadaRfgf(competicionId, numero);
      if (!r.ok) return showToast(r.error, "error");
      const { resultados, actasTratadas, horarios, revisar, avisos, errores } = r.datos;
      const hecho = [
        resultados ? `${resultados} resultado${resultados > 1 ? "s" : ""}` : "",
        actasTratadas ? `${actasTratadas} acta${actasTratadas > 1 ? "s" : ""} leída${actasTratadas > 1 ? "s" : ""}` : "",
        ...horarios,
      ].filter(Boolean);
      if (errores.length) showToast(errores.join(" · "), "error");
      else if (revisar.length) showToast([...hecho, ...revisar].join(" · "), "warning");
      else if (avisos.length) showToast([...avisos, ...hecho].join(" · "), "warning");
      else if (hecho.length) showToast(`Jornada ${numero}: ${hecho.join(" · ")}`);
      else showToast(`Jornada ${numero}: sin novedades en la federación`, "warning");
      try {
        await onNovedades();
      } catch {
        showToast("No se pudo actualizar la jornada.", "error");
      }
    } catch {
      showToast("No se pudo hablar con la federación.", "error");
    } finally {
      setTrayendo(false);
    }
  }

  return (
    <button
      type="button"
      className={className}
      disabled={trayendo}
      aria-busy={trayendo || undefined}
      onClick={() => void traer()}
    >
      {trayendo ? "Trayendo…" : "Traer la jornada"}
    </button>
  );
}
