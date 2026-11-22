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
      const { actas, resultados, horarios, revisar, avisos, errores } = r.datos;
      if (errores.length) avisar(errores.join(" · "), "error");
      else if (avisos.length && enDialogo)
        setAviso({ mensaje: avisos.join(" · "), tipo: "warning" });
      else if (horarios.length) avisar([...horarios, ...revisar].join(" · "));
      else if (actas || resultados) avisar("Acta traída de la federación");
      else
        avisar(
          avisos.join(" · ") || "La federación no tiene nada nuevo de este partido.",
          "warning",
        );
      if (avisos.length && !actas && !resultados) return;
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
