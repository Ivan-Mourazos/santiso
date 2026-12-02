// Solo se precarga en el proceso next start de las pruebas de escritura.
import { readFile } from "node:fs/promises";

const fetchOriginal = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (!/(^|\.)futgal\.es$/.test(url.hostname)) return fetchOriginal(input, init);
  if (url.pathname.endsWith("/NFG_CmpJornada") && url.searchParams.get("CodGrupo") === "1" &&
      url.searchParams.get("CodJornada") === "1") {
    return new Response(`<html><body>${" ".repeat(2000)}
      <a href="NFG_VisEquipos?Codigo_Equipo=1">EQUIPO LOCAL</a>
      <a href="NFG_CmpPartido?CodActa=901"></a>
      <a href="NFG_VisEquipos?Codigo_Equipo=2">EQUIPO VISITANTE</a></body></html>`);
  }
  if (url.pathname.endsWith("/NFG_CmpPartido") && url.searchParams.get("CodActa") === "901") {
    return new Response(await readFile(new URL("../../../packages/actas/src/fixtures/senior-1.pdf", import.meta.url)));
  }
  throw new Error("Petición sin fixture de la federación: " + url.pathname);
};
