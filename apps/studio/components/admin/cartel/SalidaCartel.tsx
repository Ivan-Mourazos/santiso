"use client";
import { useEffect, useRef, useState } from "react";
import { Button, type ButtonProps } from "@/components/ui/foundation/Button";
import { compartirArchivos, descargarArchivos } from "./compartirArchivos";

export function SalidaCartel({
  archivos,
  disabled,
  size,
  etiqueta,
  todos,
  textos,
  preparando,
  showToast,
}: {
  archivos: File[] | null;
  disabled?: boolean;
  size?: ButtonProps["size"];
  etiqueta?: string;
  todos?: boolean;
  /** Textos propios cuando hay más de una salida en pantalla (carrusel entero o una lámina). */
  textos?: { compartir: string; descargar: string };
  /** Los archivos aún se están preparando: el botón lo dice en vez de quedarse mudo. */
  preparando?: boolean;
  showToast: (msg: string, type?: "success" | "error") => void;
}) {
  const [android, setAndroid] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const bloqueo = useRef(false);
  useEffect(() => setAndroid(/Android/i.test(navigator.userAgent)), []);
  async function salir(compartir: boolean) {
    if (!archivos?.length || disabled || bloqueo.current) return;
    bloqueo.current = true;
    setOcupado(true);
    try {
      if (compartir) {
        const resultado = await compartirArchivos(archivos);
        if (resultado === "no-disponible")
          showToast(
            "Este navegador no puede compartir estas imágenes. Pulsa Descargar para guardarlas.",
            "error",
          );
        if (resultado === "error")
          showToast(
            "No se pudo compartir. Puedes volver a intentarlo o pulsar Descargar.",
            "error",
          );
      } else {
        await descargarArchivos(archivos);
      }
    } finally {
      bloqueo.current = false;
      setOcupado(false);
    }
  }
  const inactivo = !archivos?.length || ocupado || disabled;
  return (
    <>
      <Button
        size={size}
        disabled={inactivo}
        aria-label={etiqueta}
        onClick={() => void salir(true)}
      >
        {preparando && !archivos?.length
          ? "Preparando…"
          : (textos?.compartir ?? (todos ? "Compartir todos los formatos" : "Compartir"))}
      </Button>
      <Button
        size={size}
        variant={android ? "primary" : "secondary"}
        disabled={inactivo}
        onClick={() => void salir(false)}
      >
        {textos?.descargar ?? (todos ? "Descargar todos los formatos" : "Descargar")}
      </Button>
    </>
  );
}
