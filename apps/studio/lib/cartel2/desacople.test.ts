import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Los carteles no tienen guardado por partido: Convocatoria y Once se dejaron de guardar en el
 * lote 4 y el Resultado con O Noso 11 en el lote 6 (03/12/2026). Todos se pintan en vivo y se
 * preparan al momento. La tabla `carteles_partido` queda inactiva sin migración; aquí se vigila
 * que nada vuelva a leerla ni a escribirla desde la app.
 */
/** Raíz de `apps/studio`, desde este fichero: no depende de dónde se lance vitest. */
const STUDIO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CARPETAS = ["app", "components", "lib"];
const GUARDADO_POR_PARTIDO = [
  "carteles-guardados",
  "carteles/guardados",
  "CartelesDelPaso",
  "/api/carteles/guardar",
  "cartelesPartido",
  "cargarCartelesPartido",
];
const ESTE = fileURLToPath(import.meta.url);

function fuentes(dir: string): string[] {
  return readdirSync(dir).flatMap((nombre) => {
    const ruta = path.join(dir, nombre);
    if (statSync(ruta).isDirectory()) return fuentes(ruta);
    return /\.(ts|tsx)$/.test(nombre) && ruta !== ESTE ? [ruta] : [];
  });
}

describe("carteles sin guardado por partido", () => {
  it("ninguna pantalla ni servidor lee o escribe carteles guardados", () => {
    const culpables = CARPETAS.flatMap((c) => fuentes(path.join(STUDIO, c))).filter((f) => {
      const texto = readFileSync(f, "utf8");
      return GUARDADO_POR_PARTIDO.some((marca) => texto.includes(marca));
    });
    expect(culpables.map((f) => path.relative(STUDIO, f))).toEqual([]);
  });

  it("la ruta de guardado ya no existe", () => {
    expect(existsSync(path.join(STUDIO, "app/api/carteles/guardar"))).toBe(false);
  });

  it("Convocatoria y Once siguen con su vista previa en vivo", () => {
    for (const fichero of [
      "components/admin/convocatoria/AdminConvocatoria.tsx",
      "components/admin/alineacion/AdminAlineacion.tsx",
    ]) {
      expect(readFileSync(path.join(STUDIO, fichero), "utf8")).toContain("<CartelEquipo");
    }
  });
});
