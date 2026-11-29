import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { htmlInformeMultas, type crearInformeMultas } from "@/lib/multas/informe";
import { navegador } from "./chromium";

export async function renderizarPdfMultas(informe: ReturnType<typeof crearInformeMultas>) {
  // Son los mismos ficheros woff2 que carga styles/fonts.ts para la interfaz.
  const [marcador, manrope] = await Promise.all([
    readFile(join(process.cwd(), "app/fonts/BigShouldersDisplay-latin.woff2"), "base64"),
    readFile(join(process.cwd(), "app/fonts/Manrope-latin.woff2"), "base64"),
  ]);
  const contexto = await (await navegador()).newContext({
    serviceWorkers: "block",
    javaScriptEnabled: false,
  });
  try {
    await contexto.route("**/*", (ruta) => ruta.abort("blockedbyclient"));
    const pagina = await contexto.newPage();
    await pagina.setContent(htmlInformeMultas(informe, { marcador, manrope }));
    await pagina.evaluate(() => document.fonts.ready.then(() => undefined));
    return await pagina.pdf({
      format: "A5",
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: "<span></span>",
      footerTemplate: `<div style="width:100%;text-align:center;font:8pt sans-serif;color:#5a5a5a">
        UD Santiso · Página <span class="pageNumber"></span> de <span class="totalPages"></span>
      </div>`,
      margin: { top: "12mm", bottom: "12mm", left: "12mm", right: "12mm" },
    });
  } finally {
    await contexto.close();
  }
}
