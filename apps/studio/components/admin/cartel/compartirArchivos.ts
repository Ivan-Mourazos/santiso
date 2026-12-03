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

/** La llamada nativa ocurre en la misma pila que el toque. */
export async function compartirArchivos(archivos: File[], titulo?: string, texto?: string) {
  try {
    if (navigator.share && navigator.canShare?.({ files: archivos })) {
      await navigator.share(
        titulo ? { files: archivos, title: titulo, text: texto } : { files: archivos },
      );
      return "compartido";
    }
    if (!titulo) return "no-disponible";
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return "cancelado";
    if (!titulo) return "error";
  }
  // Multas conserva la descarga automática del PDF cuando no puede compartirlo.
  await descargarArchivos(archivos);
  return "descargado";
}
