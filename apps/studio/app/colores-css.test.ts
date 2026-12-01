import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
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
const propiedadDeColor =
  /^(?:--|color$|background|border|outline|fill$|stroke$|(?:backdropF|f)ilter$)|(?:Color|Shadow)$/;

function coloresEnEstilosInline(ruta: string, codigo: string) {
  const fuente = ts.createSourceFile(ruta, codigo, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const infracciones: string[] = [];

  function revisarValor(valor: ts.Expression) {
    if (ts.isConditionalExpression(valor)) {
      revisarValor(valor.whenTrue);
      revisarValor(valor.whenFalse);
    } else if (ts.isParenthesizedExpression(valor) || ts.isAsExpression(valor)) {
      revisarValor(valor.expression);
    } else if (ts.isStringLiteralLike(valor) || ts.isTemplateExpression(valor)) {
      // Quitar url(…), donde un fragmento como #abc no representa un color.
      const css = valor.getText(fuente).replace(/\burl\(\s*(?:"[^"]*"|'[^']*'|[^)]*)\s*\)/gi, "");
      const linea = fuente.getLineAndCharacterOfPosition(valor.getStart(fuente)).line + 1;
      for (const color of css.matchAll(colorLiteral)) {
        infracciones.push(`${ruta}:${linea} — ${color[0]}`);
      }
    }
  }

  function visitar(nodo: ts.Node) {
    if (
      ts.isJsxAttribute(nodo) &&
      nodo.name.getText(fuente) === "style" &&
      nodo.initializer &&
      ts.isJsxExpression(nodo.initializer) &&
      nodo.initializer.expression &&
      ts.isObjectLiteralExpression(nodo.initializer.expression)
    ) {
      for (const prop of nodo.initializer.expression.properties) {
        if (!ts.isPropertyAssignment(prop)) continue;
        if (!ts.isIdentifier(prop.name) && !ts.isStringLiteral(prop.name)) continue;
        if (propiedadDeColor.test(prop.name.text)) revisarValor(prop.initializer);
      }
    }
    ts.forEachChild(nodo, visitar);
  }
  visitar(fuente);
  return infracciones;
}

test("distingue los colores inline de los textos y fragmentos de URL", () => {
  const ruta = "ejemplo.tsx";
  const codigo = `
    <div title="#abc" style={{
      content: '"#abc"',
      background: "url('/imagen.svg#abc') var(--surface)",
      color: activo ? "#abc" : "var(--text)",
      boxShadow: "0 0 1px rgba(0, 0, 0, 0.1)",
    }} />
  `;
  expect(coloresEnEstilosInline(ruta, codigo)).toEqual([
    "ejemplo.tsx:5 — #abc",
    "ejemplo.tsx:6 — rgba(",
  ]);
});

test("los estilos de Studio usan tokens en lugar de colores literales", () => {
  const infracciones: string[] = [];

  for (const carpeta of ["app", "components"]) {
    const archivos = readdirSync(join(studio, carpeta), { recursive: true, withFileTypes: true });
    for (const archivo of archivos) {
      if (!archivo.isFile() || !/\.(css|tsx)$/.test(archivo.name)) continue;
      const absoluta = join(archivo.parentPath, archivo.name);
      const ruta = relative(studio, absoluta).split(sep).join("/");
      if (rutasExentas.some((patron) => patron.test(ruta))) continue;

      const codigo = readFileSync(absoluta, "utf8");
      if (archivo.name.endsWith(".tsx")) {
        infracciones.push(...coloresEnEstilosInline(ruta, codigo));
        continue;
      }

      const css = codigo.replace(/\/\*[\s\S]*?\*\//g, (comentario) =>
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
