// Precarga exclusiva del servidor de escritura. Cada salida federativa termina en un fixture.
import { appendFileSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";

const registro = path.join(process.env.SANTISO_E2E_DIR, "peticiones-rfgf.jsonl");
writeFileSync(registro, "");
let orden = 0;
let ahora = Date.parse(process.env.SANTISO_E2E_RELOJ_RFGF ?? "2026-12-01T10:00:00Z");
if (!Number.isFinite(ahora)) throw new Error("Reloj RFGF de prueba no válido.");
globalThis.santisoRelojRfgf = {
  ahora: () => ahora,
  esperar: async (ms) => {
    ahora += ms;
  },
};

const baseLocal = new URL(process.env.STUDIO_E2E_URL ?? "http://127.0.0.1:3111");
const fetchLocal = globalThis.fetch;
const fixture = (nombre) =>
  readFile(new URL("../../../packages/actas/src/fixtures/" + nombre, import.meta.url));

globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.origin === baseLocal.origin && url.hostname === "127.0.0.1") {
    return fetchLocal(input, { ...init, redirect: "error" });
  }
  const anotar = (tipo) =>
    appendFileSync(
      registro,
      JSON.stringify({
        orden: ++orden,
        instante: ahora,
        url: url.href,
        tipo,
      }) + "\n",
    );
  const pdf = url.searchParams.get("NPcd_Pdf") === "1";
  if (
    url.origin === "https://www.futgal.es" &&
    url.pathname === "/pnfg/NPcd/NFG_CmpJornada" &&
    url.searchParams.get("CodGrupo") === "1" &&
    url.searchParams.get("CodJornada") === "1"
  ) {
    anotar(pdf ? "pdf" : "html");
    if (pdf)
      return new Response(await fixture("jornada-1.pdf"), {
        headers: { "content-type": "application/pdf" },
      });
    return new Response(
      `<html><body>
      <a href="NFG_VisEquipos?Codigo_Equipo=1">EQUIPO LOCAL</a>
      <a href="NFG_CmpPartido?CodActa=901"></a>
      <a href="NFG_VisEquipos?Codigo_Equipo=2">EQUIPO VISITANTE</a></body></html>`,
      { headers: { "content-type": "text/html" } },
    );
  }
  if (
    url.origin === "https://www.futgal.es" &&
    url.pathname === "/pnfg/NPcd/NFG_CmpPartido" &&
    url.searchParams.get("CodActa") === "901"
  ) {
    anotar(pdf ? "pdf" : "html");
    return pdf
      ? new Response(await fixture("senior-1.pdf"), {
          headers: { "content-type": "application/pdf" },
        })
      : new Response("<html><body>Partido de prueba</body></html>", {
          headers: { "content-type": "text/html" },
        });
  }
  if (url.origin === "https://rfgf.filesnovanet.es" && url.pathname === "/pnfg/pimg/Clubes/1.png") {
    anotar("imagen");
    return new Response(await fixture("icono-amarilla.png"), {
      headers: { "content-type": "image/png" },
    });
  }
  anotar("imprevista");
  throw new Error("Petición bloqueada por el simulador, sin fixture: " + url.href);
};

// El build sigue sin permiso. Solo este proceso, ya interceptado, simula acciones manuales.
process.env.STUDIO_RFGF_RED = "1";
