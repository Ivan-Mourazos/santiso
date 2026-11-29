import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  MEDIDAS_INFORME_MULTAS,
  htmlInformeMultas,
  type crearInformeMultas,
} from "@/lib/multas/informe";
import { navegador } from "./chromium";

/** Reduce la escala con los motivos completos antes de probar el recorte. */
function ajustarEscala({ altoPagina, escalaMinima }: { altoPagina: number; escalaMinima: number }) {
  const hoja = document.querySelector<HTMLElement>(".hoja")!;
  const cabe = () => hoja.getBoundingClientRect().height <= altoPagina;
  let escala = 1;
  while (escala > escalaMinima && !cabe()) {
    escala = Math.max(escalaMinima, escala - 0.025);
    hoja.style.setProperty("--escala", String(escala));
  }
  if (cabe()) return;
  hoja.classList.add("motivos-recortados");
  // Si el recorte no evita la paginación, conserva los motivos completos.
  if (!cabe()) hoja.classList.remove("motivos-recortados");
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
    const { altoMm, margenMm, minimoPt, textoPt } = MEDIDAS_INFORME_MULTAS;
    // Dos píxeles de holgura absorben el redondeo de la caja de impresión de Chromium.
    await pagina.evaluate(ajustarEscala, {
      altoPagina: ((altoMm - 2 * margenMm) * 96) / 25.4 - 2,
      escalaMinima: minimoPt / textoPt,
    });
    const margen = `${margenMm}mm`;
    return await pagina.pdf({
      format: "A4",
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
