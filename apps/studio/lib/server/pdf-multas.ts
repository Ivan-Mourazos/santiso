import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  MEDIDAS_INFORME_MULTAS,
  htmlInformeMultas,
  type crearInformeMultas,
} from "@/lib/multas/informe";
import { navegador } from "./chromium";

/** Parte cada grupo por filas medidas con el ancho y las fuentes que tendrá al imprimir. */
function paginarGrupos(altoPagina: number) {
  let inicioPagina = document.body.getBoundingClientRect().top;
  for (const grupo of document.querySelectorAll<HTMLElement>(".grupo")) {
    const plantilla = grupo.querySelector("template")!;
    let bloque = grupo;
    let lista = grupo.querySelector("ul")!;
    const filas = Array.from(lista.children);

    for (const [indice, fila] of filas.entries()) {
      if (fila.getBoundingClientRect().bottom - inicioPagina <= altoPagina) continue;
      if (fila !== lista.firstElementChild) {
        const continuacion = document.createElement("section");
        continuacion.className = "grupo";
        const siguientes = document.createElement("ul");
        siguientes.append(...filas.slice(indice));
        continuacion.append(plantilla.content.cloneNode(true), siguientes);
        bloque.after(continuacion);
        bloque = continuacion;
        lista = siguientes;
      }
      const inicioBloque = bloque.getBoundingClientRect().top;
      if (inicioBloque > inicioPagina) {
        bloque.classList.add("pagina-nueva");
        inicioPagina = inicioBloque;
      }
    }
  }
}

export async function renderizarPdfMultas(informe: ReturnType<typeof crearInformeMultas>) {
  // Son los mismos ficheros woff2 que carga styles/fonts.ts para la interfaz.
  const [marcador, manrope] = await Promise.all([
    readFile(join(process.cwd(), "app/fonts/BigShouldersDisplay-latin.woff2"), "base64"),
    readFile(join(process.cwd(), "app/fonts/Manrope-latin.woff2"), "base64"),
  ]);
  const contexto = await (
    await navegador()
  ).newContext({
    serviceWorkers: "block",
    javaScriptEnabled: false,
  });
  try {
    await contexto.route("**/*", (ruta) => ruta.abort("blockedbyclient"));
    const pagina = await contexto.newPage();
    await pagina.setContent(htmlInformeMultas(informe, { marcador, manrope }));
    await pagina.emulateMedia({ media: "print" });
    await pagina.evaluate(() => document.fonts.ready.then(() => undefined));
    const { altoMm, margenMm } = MEDIDAS_INFORME_MULTAS;
    // Dos píxeles de holgura absorben el redondeo de la caja de impresión de Chromium.
    await pagina.evaluate(paginarGrupos, ((altoMm - 2 * margenMm) * 96) / 25.4 - 2);
    const margen = `${margenMm}mm`;
    return await pagina.pdf({
      format: "A5",
      preferCSSPageSize: true,
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: "<span></span>",
      footerTemplate: `<div style="width:100%;text-align:center;font:8pt sans-serif;color:#5a5a5a">
        UD Santiso · Página <span class="pageNumber"></span> de <span class="totalPages"></span>
      </div>`,
      margin: { top: margen, bottom: margen, left: margen, right: margen },
    });
  } finally {
    await contexto.close();
  }
}
