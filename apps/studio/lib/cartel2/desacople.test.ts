import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Convocatoria y Once ya no tienen guardado propio del cartel (lote 4, 03/12/2026): el cartel
 * se pinta con lo guardado en Equipo → Convocatoria y Once. La tabla `carteles_partido` queda
 * inactiva para ellos sin migración; aquí se vigila que nadie vuelva a engancharlos.
 */
/** Raíz de `apps/studio`, desde este fichero: no depende de dónde se lance vitest. */
const STUDIO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const PANTALLAS = [
  "components/admin/convocatoria/AdminConvocatoria.tsx",
  "components/admin/alineacion/AdminAlineacion.tsx",
  "components/admin/cartel/CartelEquipo.tsx",
];
const GUARDADO_POR_PARTIDO = [
  "carteles-guardados",
  "carteles/guardados",
  "CartelesDelPaso",
  "/api/carteles/guardar",
  "cartelesPartido",
];

describe("Convocatoria y Once sin guardado por partido", () => {
  it.each(PANTALLAS)("%s no lee ni escribe carteles guardados", (fichero) => {
    const fuente = readFileSync(path.join(STUDIO, fichero), "utf8");
    for (const marca of GUARDADO_POR_PARTIDO) expect(fuente).not.toContain(marca);
  });

  it("el cartel sale de lo guardado: pantallas con su propia vista previa en vivo", () => {
    for (const fichero of PANTALLAS.slice(0, 2)) {
      const fuente = readFileSync(path.join(STUDIO, fichero), "utf8");
      expect(fuente).toContain("<CartelEquipo");
    }
  });
});
