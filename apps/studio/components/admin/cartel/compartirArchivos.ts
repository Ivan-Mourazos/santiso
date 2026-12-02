/** Descarga cada fichero como si se pulsara un enlace (en el PC, a Descargas). */
export async function descargarArchivos(archivos: File[]) {
  for (const [indice, archivo] of archivos.entries()) {
    // WebKit cancela las descargas anteriores si se disparan en el mismo turno.
    if (indice > 0) await new Promise<void>((resolver) => setTimeout(resolver, 80));
    const url = URL.createObjectURL(archivo);
    const a = document.createElement("a");
    a.href = url;
    a.download = archivo.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

/**
 * Abre la hoja de compartir del sistema con todos los ficheros juntos (un carrusel en
 * Instagram); donde no se puede, los descarga. Cancelar la hoja no es un fallo.
 */
export async function compartirArchivos(
  archivos: File[],
  titulo?: string,
  texto?: string,
): Promise<"compartido" | "descargado" | "cancelado"> {
  try {
    if (navigator.share && navigator.canShare?.({ files: archivos })) {
      await navigator.share(
        titulo ? { files: archivos, title: titulo, text: texto } : { files: archivos },
      );
      return "compartido";
    }
    await descargarArchivos(archivos);
    return "descargado";
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") return "cancelado";
    await descargarArchivos(archivos);
    return "descargado";
  }
}
