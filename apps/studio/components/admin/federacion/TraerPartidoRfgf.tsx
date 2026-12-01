"use client";

import { useState } from "react";
import { useStudio } from "@/components/studio/StudioContext";
import { Button } from "@/components/ui/foundation/Button";
import { Toast, type ToastKind } from "@/components/ui/foundation/Toast";
import { traerActaRfgf } from "@/lib/server/acciones/rfgf";

export function TraerPartidoRfgf({
  partidoId,
  competicionId,
  onNovedades,
  className,
  enDialogo = false,
}: {
  partidoId: string;
  competicionId: string | null;
  onNovedades: () => void | Promise<void>;
  className?: string;
  enDialogo?: boolean;
}) {
  const { acceso, showToast } = useStudio();
  const [trayendo, setTrayendo] = useState(false);
  const [aviso, setAviso] = useState<{ mensaje: string; tipo: ToastKind }>();
  if (!competicionId || acceso?.rol === "tecnico") return null;

  function avisar(mensaje: string, tipo: ToastKind = "success") {
    if (enDialogo) setAviso({ mensaje, tipo });
    else showToast(mensaje, tipo);
  }

  async function traer() {
    if (!competicionId || trayendo) return;
    setAviso(undefined);
    setTrayendo(true);
    try {
      const r = await traerActaRfgf(competicionId, partidoId);
      if (!r.ok) return avisar(r.error, "error");
      const { actasTratadas, horarios, revisar, avisos, errores } = r.datos;
      if (errores.length) avisar(errores.join(" · "), "error");
      else if (revisar.length)
        avisar(["Acta por revisar", ...horarios, ...revisar].join(" · "), "warning");
      else if (avisos.length) avisar([...avisos, ...horarios].join(" · "), "warning");
      else if (actasTratadas) avisar(["Acta leída", ...horarios].join(" · "));
      else if (horarios.length) avisar(horarios.join(" · "), "warning");
      else avisar("Aún no publicada", "warning");
      if (avisos.length && !actasTratadas) return;
      try {
        await onNovedades();
      } catch {
        avisar("No se pudieron actualizar los datos del partido.", "error");
      }
    } catch {
      avisar("No se pudo hablar con la federación.", "error");
    } finally {
      setTrayendo(false);
    }
  }

  return (
    <>
      <Button
        className={className}
        variant="secondary"
        pending={trayendo}
        pendingLabel="Trayendo…"
        onClick={traer}
      >
        Traer de la federación
      </Button>
      {enDialogo && (
        <Toast
          message={aviso?.mensaje ?? null}
          kind={aviso?.tipo}
          onDismiss={() => setAviso(undefined)}
        />
      )}
    </>
  );
}
