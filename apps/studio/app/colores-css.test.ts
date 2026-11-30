import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

const studio = fileURLToPath(new URL("../", import.meta.url));

const rutasExentas = [
  // Paleta y tokens semánticos compartidos.
  /^app\/globals\.css$/,
  // Alias de tokens de la interfaz, fuera de app/ y components/.
  /^styles\/tokens\.module\.css$/,
  // Los carteles exportados tienen su propia paleta, independiente del tema del panel.
  /^components\/cartel2\//,
  // Código de composición y exportación con la misma paleta de los carteles.
  /^lib\/cartel/,
];

const declaracionesExentas: Record<string, readonly string[]> = {
  // Paleta fija del césped, las líneas y las etiquetas del campo del Once.
  "components/admin/cartel/EditorTactico.module.css": [
    "--campo-cesped: #16281d;",
    "--campo-linea: #a8bbb0;",
    "--campo-texto: #fff;",
    "--campo-etiqueta: #132019;",
    "--campo-secundario: #c4d3ca;",
  ],
  // El negro aporta opacidad a la máscara que indica que quedan pestañas por desplazar.
  "components/studio/StudioShell.module.css": [
    "mask-image: linear-gradient(to right, #000 calc(100% - 28px), transparent);",
    "mask-image: linear-gradient(to right, transparent, #000 28px);",
    "mask-image: linear-gradient(to right, transparent, #000 28px, #000 calc(100% - 28px), transparent);",
  ],
};

const colorLiteral = /#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{4}|[\da-f]{3})(?![\w-])|\brgba?\s*\(/gi;

test("el CSS de Studio usa tokens en lugar de colores literales", () => {
  const infracciones: string[] = [];

  for (const carpeta of ["app", "components"]) {
    const archivos = readdirSync(join(studio, carpeta), { recursive: true, withFileTypes: true });
    for (const archivo of archivos) {
      if (!archivo.isFile() || !archivo.name.endsWith(".css")) continue;
      const absoluta = join(archivo.parentPath, archivo.name);
      const ruta = relative(studio, absoluta).split(sep).join("/");
      if (rutasExentas.some((patron) => patron.test(ruta))) continue;

      const css = readFileSync(absoluta, "utf8").replace(/\/\*[\s\S]*?\*\//g, (comentario) =>
        comentario.replace(/[^\r\n]/g, " "),
      );
      const permitidas = declaracionesExentas[ruta] ?? [];
      for (const [indice, linea] of css.split(/\r?\n/).entries()) {
        if (permitidas.includes(linea.trim())) continue;
        for (const color of linea.matchAll(colorLiteral)) {
          infracciones.push(`${ruta}:${indice + 1} — ${color[0]}`);
        }
      }
    }
  }

  expect(infracciones.sort(), "Usa un token de color de Studio").toEqual([]);
});
