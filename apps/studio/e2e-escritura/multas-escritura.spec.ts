import { readFile } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@libsql/client";
import { expect, test } from "@playwright/test";
import * as schema from "@santiso/db/schema";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { extractText } from "unpdf";
import { DIR_ESCRITURA } from "./datos";

/**
 * Multas del club sobre la base de juguete: las normas se cargan solas la primera vez y la
 * gente sale de la plantilla sembrada («Aliñación Ficticio», Senior).
 */
test.use({ viewport: { width: 360, height: 800 } });

test("poner una multa, cobrarla y gestionar gastos del bote a 360 px", async ({
  page,
}, testInfo) => {
  const errores: string[] = [];
  page.on("pageerror", (error) => errores.push(error.message));

  await page.goto("/admin/multas");
  await page.getByRole("button", { name: "Nueva multa", exact: true }).click();
  const alta = page.getByRole("form", { name: "Nueva multa" });
  await expect(alta).toBeVisible({ timeout: 30000 });

  await alta.getByLabel("A quién").selectOption({ label: "Uno Aliñación Ficticio · Senior · 1" });
  await alta.getByLabel("Motivo", { exact: true }).selectOption({
    label: "Non traer material — 1,00 €",
  });
  // Las prendas se marcan; cada una suma su importe.
  await alta.getByRole("button", { name: "Peto", exact: true }).click();
  await alta.getByRole("button", { name: "Medias 1ª", exact: true }).click();
  await expect(alta.getByLabel("Importe (€)")).toHaveValue("2,00");
  await alta.getByRole("button", { name: "Poner multa" }).click();
  await expect(page.getByText("Multa apuntada")).toBeVisible();

  await page.getByRole("button", { name: "Cerrar diálogo", exact: true }).click();
  // Una fila por persona: se despliega para ver sus multas.
  const multas = page.getByRole("list", { name: "Multas por persona" });
  await multas.getByRole("button", { name: /Uno Aliñación Ficticio/ }).click();
  const fila = page
    .getByRole("list", { name: "Multas de Uno Aliñación Ficticio" })
    .getByRole("listitem");
  await expect(fila).toContainText("Non traer material: Peto, Medias 1ª");
  await expect(fila).toContainText("2,00 €");

  // Cobrada: sale de «Pendientes» y entra en el bote.
  await fila.getByRole("button", { name: /^Cobrar a/ }).click();
  await expect(multas).toHaveCount(0);
  await page.getByRole("tab", { name: "Bote" }).click();
  const caja = page.getByText("En caja", { exact: true }).locator("..");
  await expect(caja).toContainText("2,00 €");
  await page.getByRole("button", { name: "Anotar gasto", exact: true }).click();
  const gasto = page.getByRole("form", { name: "Gasto del bote" });
  await gasto.getByRole("button", { name: "Guardar gasto" }).click();
  await expect(gasto.getByRole("alert")).toContainText("motivo");
  await gasto.getByLabel("Motivo", { exact: true }).fill("Material para entrenar");
  await gasto.getByLabel("Importe (€)").fill("0");
  await gasto.getByRole("button", { name: "Guardar gasto" }).click();
  await expect(gasto.getByRole("alert")).toContainText("importe");
  await gasto.getByLabel("Importe (€)").fill("1,50");
  await gasto.getByLabel("Nota (opcional)").fill("Compra de petos");
  await gasto.getByRole("button", { name: "Guardar gasto" }).click();
  await expect(caja).toContainText("0,50 €");
  const movimientos = page.getByRole("list", { name: "Movimientos" });
  await expect(movimientos).toContainText("-1,50 €");
  await expect(movimientos).toContainText("+2,00 €");
  await page.getByRole("button", { name: "Editar gasto: Material para entrenar" }).click();
  await gasto.getByLabel("Importe (€)").fill("3");
  await gasto.getByRole("button", { name: "Guardar gasto" }).click();
  await expect(caja).toContainText("-1,00 €");
  await expect(page.getByText("Se ha gastado más de lo cobrado")).toBeVisible();
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    for (const elemento of document.querySelectorAll("*")) {
      if (elemento.scrollTop) elemento.scrollTop = 0;
    }
    window.scrollTo(0, 0);
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await expect(page.getByText("Gasto guardado", { exact: true })).toBeHidden({ timeout: 10000 });
  await page.setViewportSize({ width: 360, height: 1100 });
  await page.screenshot({ path: testInfo.outputPath("bote-360.png"), fullPage: true });
  await page.getByRole("button", { name: "Borrar gasto: Material para entrenar" }).click();
  await page.getByRole("button", { name: "Cancelar", exact: true }).click();
  await expect(caja).toContainText("-1,00 €");
  await page.getByRole("button", { name: "Borrar gasto: Material para entrenar" }).click();
  await page.getByRole("button", { name: "Confirmar", exact: true }).click();
  await expect(caja).toContainText("2,00 €");
  await expect(movimientos.getByText("Material para entrenar")).toHaveCount(0);
  await expect(page.getByRole("table", { name: "Multas por persona" })).toContainText(
    "Uno Aliñación Ficticio",
  );

  // Un motivo que no está en las normas: se escribe, con su importe.
  await page.getByRole("tab", { name: "Multas", exact: true }).click();
  await page.getByRole("button", { name: "Nueva multa", exact: true }).click();
  await alta.getByLabel("A quién").selectOption({ label: "Dous · Senior · 2" });
  await alta
    .getByLabel("Motivo", { exact: true })
    .selectOption({ label: "Otro motivo (escribirlo)…" });
  await alta.getByLabel("Motivo de la multa").fill("Non poñer bote no bar");
  await alta.getByLabel("Importe (€)").fill("2,5");
  await alta.getByRole("button", { name: "Poner multa" }).click();
  await page.getByRole("button", { name: "Cerrar diálogo", exact: true }).click();
  const porPersona = page.getByRole("list", { name: "Multas por persona" });
  await porPersona.getByRole("button", { name: /Dous/ }).click();
  await expect(porPersona.getByRole("list", { name: /^Multas de .*Dous/ })).toContainText(
    "Non poñer bote no bar",
  );

  await page.getByRole("button", { name: "Nueva multa", exact: true }).click();
  await alta.getByLabel("A quién").selectOption({ label: "Dous · Senior · 2" });
  await alta.getByLabel("Motivo de la multa").fill("Material incompleto na segunda equipación");
  await alta.getByLabel("Importe (€)").fill("1,25");
  await alta.getByRole("button", { name: "Poner multa" }).click();
  await expect(alta.getByLabel("A quién")).toHaveValue("");
  await page.getByRole("button", { name: "Cerrar diálogo", exact: true }).click();
  await page.getByRole("button", { name: "Todas", exact: true }).click();
  const dous = porPersona.getByRole("button", { name: /^Dous \d multas/ });
  await expect(dous).toContainText("Pendiente 3,75 €");
  await expect(porPersona.getByRole("button", { name: /^Uno Aliñación Ficticio/ })).toContainText(
    "Al día",
  );
  await porPersona.getByRole("button", { name: "Cobrar todo (3,75 €)" }).click();
  await expect(dous).toContainText("Al día");
  await expect(porPersona.getByText("Cobrado 3,75 €")).toBeVisible();
  await page.getByRole("button", { name: "Deshacer" }).click();
  await expect(dous).toContainText("Pendiente 3,75 €");

  expect(errores).toEqual([]);
});

test("Normas permite editar opciones, desactivar y añadir una norma a 360 px", async ({ page }) => {
  await page.goto("/admin/multas");
  await page.getByRole("tab", { name: "Normas" }).click();
  const grupo = page.getByRole("region", { name: "Partidos", exact: true });
  const material = grupo.getByRole("button", { name: /^Non traer material/ });
  await expect(material).toContainText("1,00 €");
  await expect(material).toContainText("por unidad");
  await material.click();

  const editor = page.getByRole("dialog", { name: "Editar norma" });
  await expect(editor.getByLabel("Nombre")).toHaveValue("Non traer material");
  await expect(editor.getByLabel("Por unidad")).toBeChecked();
  await editor.getByLabel("Opciones").fill("Peto, Medias 1ª");
  await editor.getByLabel("Importe (€)").fill("1,75");
  await editor.getByLabel("En uso").uncheck();
  await editor.getByRole("button", { name: "Guardar norma" }).click();
  await expect(editor).toBeHidden();
  await expect(material).toContainText("inactiva");
  await expect(material).toContainText("1,75 €");
  await material.click();
  await expect(editor.getByLabel("Opciones")).toHaveValue("Peto, Medias 1ª");
  await expect(editor.getByLabel("En uso")).not.toBeChecked();
  await editor.getByRole("button", { name: "Cerrar diálogo" }).click();

  await grupo.getByRole("button", { name: "Añadir norma de Partidos" }).click();
  const alta = page.getByRole("dialog", { name: "Añadir norma" });
  await alta.getByLabel("Nombre").fill("Ruído no banco");
  await alta.getByLabel("Importe (€)").fill("2,25");
  await alta.getByRole("button", { name: "Añadir norma" }).click();
  await expect(alta).toBeHidden();
  await expect(grupo.getByRole("button", { name: /^Ruído no banco/ })).toContainText("2,25 €");
});

test("bote y formulario de gasto en escritorio desde 1280 × 720", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/admin/multas");
  await page.getByRole("tab", { name: "Bote" }).click();
  await expect(page.getByText("En caja", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Anotar gasto", exact: true }).click();
  await expect(page.getByRole("form", { name: "Gasto del bote" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});

test("descarga el informe de una página con 30 personas a 360 y 1280 px", async ({
  page,
}, testInfo) => {
  test.setTimeout(60_000);
  const ruta = path.join(DIR_ESCRITURA, "santiso.db").replaceAll("\\", "/");
  const cliente = createClient({ url: `file:${ruta}`, timeout: 5000 });
  const db = drizzle(cliente);
  let datos: { temporadaId: string; jugadorIds: string[]; gastoId: string } | undefined;
  const motivos = [
    "Chegar tarde (inxustificado)",
    "Tarxeta amarela (protesta, etc.)",
    "Non traer material: Peto",
    "Vir en mal estado",
    "Non asistir (inxustificado)",
  ];
  const motivoLargo = "Non devolver o material do equipo ao remate do adestramento. ".repeat(5);
  const finalMotivo = "Pendentes de recoller os balóns.";
  const fechaMotivoLargo = "2026-09-20";
  try {
    await cliente.execute("PRAGMA foreign_keys = ON");
    datos = await db.transaction(async (tx) => {
      const [temporada] = await tx
        .select({ id: schema.temporadas.id })
        .from(schema.temporadas)
        .where(eq(schema.temporadas.activa, true));
      if (!temporada) throw new Error("Falta la temporada de prueba.");
      const jugadores = await tx
        .insert(schema.jugadores)
        .values(
          Array.from({ length: 30 }, (_, i) => {
            const numero = String(i + 1).padStart(2, "0");
            return { nombre: `Informe Ficticio ${numero}`, apodo: `Exemplo ${numero}` };
          }),
        )
        .returning({ id: schema.jugadores.id });
      await tx.insert(schema.multas).values(
        jugadores.flatMap(({ id: jugadorId }, i) =>
          [...motivos.slice(0, 4 + (i % 2)), motivos[0]!].map((concepto, j) => ({
            jugadorId,
            temporadaId: temporada.id,
            concepto,
            importeCentimos: 100 * (j + 1),
            fecha: j === 0 ? "2026-10-20" : "2026-11-20",
            pagadaEn: i % 7 === 0 || j === 0 ? "2026-11-21" : null,
            nota: "Detalle privado de multa",
          })),
        ),
      );
      await tx.insert(schema.multas).values({
        jugadorId: jugadores[0]!.id,
        temporadaId: temporada.id,
        concepto: motivoLargo + finalMotivo,
        importeCentimos: 100,
        fecha: fechaMotivoLargo,
      });
      const [gasto] = await tx
        .insert(schema.boteGastos)
        .values({
          temporadaId: temporada.id,
          fecha: "2026-11-21",
          concepto: "Petos de prueba",
          importeCentimos: 254,
          nota: "Detalle privado de gasto",
        })
        .returning({ id: schema.boteGastos.id });
      return {
        temporadaId: temporada.id,
        jugadorIds: jugadores.map((j) => j.id),
        gastoId: gasto!.id,
      };
    });

    for (const ancho of [360, 1280]) {
      await page.setViewportSize({ width: ancho, height: ancho === 360 ? 800 : 720 });
      await page.goto("/admin/multas");
      if (ancho === 1280) await page.getByRole("tab", { name: "Bote" }).click();
      await page.getByRole("button", { name: "PDF", exact: true }).click();
      const dialogo = page.getByRole("dialog", { name: "Informe de multas" });
      const incluirBote = dialogo.getByRole("checkbox", { name: "Incluir bote" });
      const generar = dialogo.getByRole("button", { name: "Generar PDF" });
      if (ancho === 1280) await expect(incluirBote).toBeChecked();
      else await expect(incluirBote).not.toBeChecked();
      await incluirBote.check();
      await dialogo.getByLabel("Estado").selectOption("todas");
      if (ancho === 360) {
        await expect
          .poll(async () => {
            const marco = await dialogo.boundingBox();
            const boton = await generar.boundingBox();
            return marco && boton ? marco.y + marco.height - boton.y - boton.height : 0;
          })
          .toBeGreaterThanOrEqual(24);
        await page.screenshot({
          path: testInfo.outputPath("multas-dialogo-pdf-360x800.png"),
          animations: "disabled",
        });
      }
      const [respuesta] = await Promise.all([
        page.waitForResponse("**/api/multas/pdf?estado=todas&bote=1"),
        generar.click(),
      ]);
      expect(respuesta.status()).toBe(200);
      expect(respuesta.headers()["content-type"]).toBe("application/pdf");
      await expect(dialogo.getByRole("button", { name: "Compartir" })).toBeEnabled();
      const [descarga] = await Promise.all([
        page.waitForEvent("download"),
        dialogo.getByRole("button", { name: "Descargar" }).click(),
      ]);
      expect(descarga.suggestedFilename()).toMatch(/^santiso-multas-2026-27-todas-.*\.pdf$/);
      const fichero = testInfo.outputPath(`multas-${ancho}.pdf`);
      await descarga.saveAs(fichero);
      const bytes = await readFile(fichero);
      expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
      const { totalPages, text } = await extractText(new Uint8Array(bytes));
      expect(totalPages).toBe(1);
      const contenido = text[0]!.replace(/\s+/g, " ");
      expect(contenido.match(/Exemplo \d{2}\b/g)).toHaveLength(30);
      for (const motivo of motivos.slice(0, 4)) {
        expect(contenido.split(motivo).length - 1).toBeGreaterThanOrEqual(30);
      }
      expect(contenido.split(motivos[4]!).length - 1).toBeGreaterThanOrEqual(15);
      expect(contenido.split(`${motivos[0]}, 2 veces`).length - 1).toBe(30);
      // Con la base compartida la hoja va justa: aquí puede tocar recortar; se comprueba
      // que el motivo sale completo cuando el informe pagina (al final de la prueba).
      expect(contenido).not.toMatch(/[+×]|En negrita, multas de este mes/);
      expect(contenido).toContain("Multas del Senior");
      expect(contenido).toContain("Recuento a");
      expect(contenido).toContain("Al día");
      expect(contenido).not.toContain("Pagada el");
      expect(contenido).toContain("Bote de la temporada");
      expect(contenido).toContain("Petos de prueba");
      expect(contenido).toContain("Página 1 de 1");
      expect(contenido).not.toContain("Detalle privado");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
    }

    const { temporadaId } = datos;
    await db.insert(schema.multas).values(
      datos.jugadorIds.slice(1).map((jugadorId) => ({
        jugadorId,
        temporadaId,
        concepto: motivoLargo + finalMotivo,
        importeCentimos: 100,
        fecha: fechaMotivoLargo,
      })),
    );
    const ajustado = await page.request.get("/api/multas/pdf?estado=todas");
    expect(ajustado.status()).toBe(200);
    const compacto = await extractText(new Uint8Array(await ajustado.body()));
    expect(compacto.totalPages).toBe(1);
    expect(compacto.text[0]).toContain("…");
    expect(compacto.text[0]).not.toContain(finalMotivo);

    const adicionales = await db.transaction(async (tx) => {
      const jugadores = await tx
        .insert(schema.jugadores)
        .values(Array.from({ length: 55 }, (_, i) => ({ nombre: `Fila extra ${i + 1}` })))
        .returning({ id: schema.jugadores.id });
      await tx.insert(schema.multas).values(
        jugadores.map(({ id: jugadorId }) => ({
          temporadaId,
          jugadorId,
          concepto: "Non traer material: Peto",
          importeCentimos: 100,
          fecha: "2026-11-20",
        })),
      );
      return jugadores.map((j) => j.id);
    });
    datos.jugadorIds.push(...adicionales);
    const largo = await page.request.get("/api/multas/pdf?estado=todas");
    expect(largo.status()).toBe(200);
    const { totalPages, text } = await extractText(new Uint8Array(await largo.body()));
    expect(totalPages).toBeGreaterThan(1);
    for (const pagina of text) {
      expect(pagina.replace(/\s+/g, " ")).toContain("Persona Multas Motivos Pendiente");
    }
    expect(text.join(" ")).not.toContain("Bote de la temporada");
    expect(text.join(" ")).toContain(finalMotivo);
  } finally {
    try {
      if (datos) {
        await db.delete(schema.boteGastos).where(eq(schema.boteGastos.id, datos.gastoId));
        await db.delete(schema.jugadores).where(inArray(schema.jugadores.id, datos.jugadorIds));
      }
    } finally {
      cliente.close();
    }
  }
});
