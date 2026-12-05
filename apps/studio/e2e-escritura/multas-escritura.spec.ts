import { readFile } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@libsql/client";
import { expect, test } from "@playwright/test";
import * as schema from "@santiso/db/schema";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { extractText } from "unpdf";
import { euros } from "../lib/multas/modelo";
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

  await alta.getByRole("button", { name: "Uno Aliñación Ficticio", exact: true }).click();
  await alta.getByLabel("Motivo", { exact: true }).selectOption({
    label: "Non traer material — 1,00 €",
  });
  // Las prendas se marcan; cada una suma su importe.
  await alta.getByRole("button", { name: "Peto", exact: true }).click();
  await alta.getByRole("button", { name: "Medias 1ª", exact: true }).click();
  await expect(alta.getByLabel("Importe (€)")).toHaveValue("2,00");
  await page
    .getByRole("dialog", { name: "Nueva multa" })
    .getByRole("button", { name: "Poner multa", exact: true })
    .click();
  await expect(page.getByText("Multa apuntada")).toBeVisible();
  await expect(alta).toBeHidden();

  // Una fila por persona: se despliega para ver sus multas.
  const multas = page.getByRole("list", { name: "Multas por persona" });
  const fila = page
    .getByRole("list", { name: "Multas de Uno Aliñación Ficticio" })
    .getByRole("listitem");
  await expect(fila).toContainText("Non traer material: Peto, Medias 1ª");
  await expect(fila).toContainText("2,00 €");
  // La miniatura de cada persona (foto o dorsal) mide 40 px: una foto nunca sale a tamaño real.
  for (const caja of await multas.locator("[data-escudete]").all()) {
    const medida = (await caja.boundingBox())!;
    expect(Math.round(medida.width)).toBe(40);
    expect(Math.round(medida.height)).toBe(40);
  }
  expect(await multas.locator("[data-escudete]").count()).toBeGreaterThan(0);

  // Cobrada: sale de «Pendientes» y entra en el bote.
  await fila.getByRole("button", { name: "Cobrar 2,00 €" }).click();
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
  const filtroMovimientos = page.getByRole("group", { name: "Qué movimientos se ven" });
  await filtroMovimientos.getByRole("button", { name: "Cobros" }).click();
  await expect(movimientos).toContainText("+2,00 €");
  await expect(movimientos).not.toContainText("Material para entrenar");
  await filtroMovimientos.getByRole("button", { name: "Gastos" }).click();
  await expect(movimientos).toContainText("-1,50 €");
  await expect(movimientos).not.toContainText("+2,00 €");
  await filtroMovimientos.getByRole("button", { name: "Todos" }).click();
  await expect(movimientos).toContainText("+2,00 €");

  const abrirGasto = movimientos.getByRole("button", {
    name: /^Editar gasto: Material para entrenar/,
  });
  const otraPagina = await page.context().newPage();
  await otraPagina.goto("/admin/multas");
  await otraPagina.getByRole("tab", { name: "Bote" }).click();
  await otraPagina.getByRole("button", { name: /^Editar gasto: Material para entrenar/ }).click();
  const editorAtrasado = otraPagina.getByRole("dialog", { name: "Editar gasto" });
  await editorAtrasado.getByLabel("Importe (€)").fill("4,50");

  await abrirGasto.click();
  const editor = page.getByRole("dialog", { name: "Editar gasto" });
  await expect(editor).toBeVisible();
  await gasto.getByLabel("Importe (€)").fill("3");
  await gasto.getByRole("button", { name: "Guardar gasto" }).click();
  await expect(caja).toContainText("-1,00 €");
  await expect(page.getByText("Se ha gastado más de lo cobrado")).toBeVisible();
  await editorAtrasado.getByRole("button", { name: "Guardar gasto" }).click();
  await expect(editorAtrasado.getByRole("alert")).toContainText("El gasto ha cambiado");
  await expect(
    editorAtrasado.getByText("Material para entrenar · 3,00 €", { exact: false }),
  ).toBeVisible();
  await expect(editorAtrasado.getByLabel("Importe (€)")).toHaveValue("4,50");
  await expect(editorAtrasado.getByRole("button", { name: "Guardar gasto" })).toBeDisabled();
  await editorAtrasado.getByRole("button", { name: "Cargar gasto actual" }).click();
  await expect(editorAtrasado.getByLabel("Importe (€)")).toHaveValue("3,00");
  await otraPagina.close();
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
  await abrirGasto.click();
  await editor.getByRole("button", { name: "Borrar gasto", exact: true }).click();
  await editor.getByRole("button", { name: "Cancelar", exact: true }).click();
  await expect(caja).toContainText("-1,00 €");
  await editor.getByRole("button", { name: "Borrar gasto", exact: true }).click();
  await editor.getByRole("button", { name: "Confirmar borrado", exact: true }).click();
  await expect(caja).toContainText("2,00 €");
  await expect(movimientos.getByText("Material para entrenar")).toHaveCount(0);
  await expect(page.getByText("Gastado", { exact: true }).locator("..")).toContainText("—");
  await expect(page.getByRole("table", { name: "Multas por persona" })).toHaveCount(0);

  // Un motivo que no está en las normas: se escribe, con su importe.
  await page.getByRole("tab", { name: "Multas", exact: true }).click();
  await page.getByRole("button", { name: "Nueva multa", exact: true }).click();
  await alta.getByRole("button", { name: "Dous", exact: true }).click();
  await alta
    .getByLabel("Motivo", { exact: true })
    .selectOption({ label: "Otro motivo (escribirlo)…" });
  await alta.getByLabel("Motivo de la multa").fill("Non poñer bote no bar");
  await alta.getByLabel("Importe (€)").fill("2,5");
  await alta.getByLabel("Fecha", { exact: true }).fill("2026-11-18");
  await page.getByRole("button", { name: "Poner y seguir", exact: true }).click();
  const seleccionadas = alta.getByRole("list", { name: "Personas seleccionadas" });
  await expect(seleccionadas).toHaveCount(0);
  await expect(alta.getByLabel("Motivo de la multa")).toHaveValue("Non poñer bote no bar");
  await expect(alta.getByLabel("Fecha", { exact: true })).toHaveValue("2026-11-18");
  const porPersona = page.getByRole("list", { name: "Multas por persona" });

  await alta.getByRole("button", { name: "Dous", exact: true }).click();
  await alta.getByLabel("Motivo de la multa").fill("Material incompleto na segunda equipación");
  await alta.getByLabel("Importe (€)").fill("1,25");
  await page.getByRole("button", { name: "Poner multa", exact: true }).click();
  await expect(alta).toBeHidden();
  await expect(porPersona.getByRole("list", { name: /^Multas de .*Dous/ })).toContainText(
    "Non poñer bote no bar",
  );
  await page.getByRole("button", { name: "Todas", exact: true }).click();
  const dous = porPersona.getByRole("button", { name: /^Dous \d multas/ });
  await expect(dous).toContainText("3,75 €");
  await expect(porPersona.getByRole("button", { name: /^Uno Aliñación Ficticio/ })).toContainText(
    "Al día",
  );
  await porPersona.getByRole("button", { name: "Cobrar las 2 · 3,75 €" }).click();
  await expect(dous).toContainText("Al día");
  await expect(porPersona.getByText("Cobrado 3,75 €")).toBeVisible();
  await page.getByRole("button", { name: "Deshacer" }).click();
  await expect(dous).toContainText("3,75 €");

  expect(errores).toEqual([]);
});

test("alta a cuatro personas con vista previa y deshacer del lote", async ({ page }) => {
  const ruta = path.join(DIR_ESCRITURA, "santiso.db").replaceAll("\\", "/");
  const cliente = createClient({ url: `file:${ruta}`, timeout: 5000 });
  const db = drizzle(cliente);
  const nombreTecnicos = ["Iria Técnica de Multas", "Bieito Técnico de Multas"];
  const ids: string[] = [];
  try {
    await cliente.execute("PRAGMA foreign_keys = ON");
    const [temporada] = await db
      .select()
      .from(schema.temporadas)
      .where(eq(schema.temporadas.activa, true));
    const tecnicos = await db
      .insert(schema.staff)
      .values(nombreTecnicos.map((nombre) => ({ nombre })))
      .returning();
    ids.push(...tecnicos.map(({ id }) => id));
    await db.insert(schema.staffTemporada).values(
      ids.map((staffId) => ({
        temporadaId: temporada!.id,
        staffId,
        tipo: "tecnico" as const,
        categoria: "Senior" as const,
        cargo: "Entrenador",
      })),
    );

    await page.goto("/admin/multas");
    await page.getByRole("button", { name: "Nueva multa", exact: true }).click();
    const alta = page.getByRole("dialog", { name: "Nueva multa" });
    const buscar = alta.getByRole("searchbox", { name: "Buscar personas" });
    await buscar.fill("2");
    await expect(
      alta.getByRole("button", { name: "Uno Aliñación Ficticio", exact: true }),
    ).toHaveCount(0);
    await alta.getByRole("button", { name: "Dous", exact: true }).click();
    await buscar.fill("uno alinacion");
    await alta.getByRole("button", { name: "Uno Aliñación Ficticio", exact: true }).click();
    await buscar.fill("multas");
    const grupo = alta.getByRole("group", { name: "Cuerpo técnico ×2" });
    for (const nombre of nombreTecnicos)
      await grupo.getByRole("button", { name: new RegExp(nombre) }).click();
    await expect(grupo).not.toContainText("Senior ·");
    await alta.getByRole("button", { name: "Cerrar selector", exact: true }).click();
    await alta
      .getByLabel("Motivo", { exact: true })
      .selectOption({ label: "Non traer material — 1,00 €" });
    await alta.getByRole("button", { name: "Peto", exact: true }).click();
    await alta.getByLabel("Nota (opcional)").fill("Alta de cuatro para deshacer");
    const seleccionadas = alta.getByRole("list", { name: "Personas seleccionadas" });
    await expect(seleccionadas.getByRole("listitem")).toHaveCount(4);
    await expect(seleccionadas.getByRole("button", { name: /Quitar a Dous/ })).toContainText(
      "1,00 €",
    );
    await expect(seleccionadas.getByRole("button", { name: /Quitar a Iria/ })).toContainText(
      "2,00 €",
    );
    await alta.getByRole("button", { name: "Poner 4 multas · 6,00 €", exact: true }).click();
    await expect(alta).toBeHidden();
    await expect(page.getByText("4 multas apuntadas · 6,00 €", { exact: true })).toBeVisible();

    const lote = eq(schema.multas.nota, "Alta de cuatro para deshacer");
    const filas = await db.select().from(schema.multas).where(lote);
    expect(filas).toHaveLength(4);
    for (const fila of filas) {
      expect(fila.concepto).toBe("Non traer material: Peto");
      expect(fila.importeCentimos).toBe(fila.staffId ? 200 : 100);
    }

    await page.getByRole("button", { name: "Deshacer", exact: true }).click();
    await expect(page.getByText("Alta de multas deshecha", { exact: true })).toBeVisible();
    expect(await db.select().from(schema.multas).where(lote)).toEqual([]);
  } finally {
    try {
      await db.delete(schema.multas).where(eq(schema.multas.nota, "Alta de cuatro para deshacer"));
      if (ids.length) await db.delete(schema.staff).where(inArray(schema.staff.id, ids));
    } finally {
      cliente.close();
    }
  }
});

test("enlace a persona, cobro actualizado, edición y retirada de multas", async ({ page }) => {
  const ruta = path.join(DIR_ESCRITURA, "santiso.db").replaceAll("\\", "/");
  const cliente = createClient({ url: `file:${ruta}`, timeout: 5000 });
  const db = drizzle(cliente);
  let jugadorId: string | undefined;
  let staffId: string | undefined;
  try {
    await cliente.execute("PRAGMA foreign_keys = ON");
    const [temporada] = await db
      .select()
      .from(schema.temporadas)
      .where(eq(schema.temporadas.activa, true));
    const temporadaId = temporada!.id;
    const [tecnico] = await db
      .insert(schema.staff)
      .values({ nombre: "Técnico Ficticio de Multas" })
      .returning();
    staffId = tecnico!.id;
    await db.insert(schema.staffTemporada).values({
      temporadaId,
      staffId,
      categoria: "Senior",
      cargo: "Entrenador",
      tipo: "tecnico",
    });
    await page.goto(`/admin/multas?persona=staff:${staffId}`);
    const filaTecnico = page.getByRole("button", { name: /^Técnico Ficticio de Multas/ });
    await expect(filaTecnico).toBeFocused();
    await expect(filaTecnico).toHaveAttribute("aria-expanded", "true");
    const [jugador] = await db
      .insert(schema.jugadores)
      .values({ nombre: "Xoán Ficticio", apodo: "Xoán" })
      .returning();
    jugadorId = jugador!.id;
    await db
      .insert(schema.jugadoresTemporada)
      .values({ temporadaId, jugadorId, categoria: "Senior", dorsal: 97 });
    const clave = `jugador:${jugadorId}`;
    const url = `/admin/multas?persona=${clave}`;
    const multa = { temporadaId, jugadorId, fecha: "2026-10-10" };
    const detalle = page.getByRole("dialog", { name: "Xoán", exact: true });
    const grupo = page.getByRole("list", { name: "Multas de Xoán" });
    const listado = page.getByRole("list", { name: "Multas por persona" });
    const filaPersona = listado.getByRole("button", { name: /^Xoán/ });

    await page.goto(url);
    await expect(filaPersona).toBeFocused();
    await expect(filaPersona).toHaveAttribute("aria-expanded", "true");
    await page.getByRole("button", { name: "+ Multa", exact: true }).click();
    await expect(page.getByRole("list", { name: "Personas seleccionadas" })).toContainText("Xoán");
    await page.getByRole("button", { name: "Cerrar diálogo", exact: true }).click();

    const [manual] = await db
      .insert(schema.multas)
      .values([
        { ...multa, concepto: "Material", importeCentimos: 100 },
        { ...multa, concepto: "Atraso", importeCentimos: 200 },
      ])
      .returning();
    await page.reload();
    await expect(filaPersona).toBeFocused();
    await expect(listado.locator('button[aria-expanded="true"]')).toHaveCount(1);
    await page.getByRole("searchbox", { name: "Buscar por apodo o dorsal" }).fill("97");
    await expect(listado.locator("button[aria-expanded]")).toHaveCount(1);
    await page.getByRole("searchbox").fill("xoan");
    await expect(grupo).toHaveCount(1);

    const cobrar = page.getByRole("button", { name: "Cobrar las 2 · 3,00 €" });
    await expect(cobrar).toBeVisible();
    await db.insert(schema.multas).values({ ...multa, concepto: "Peto", importeCentimos: 400 });
    await cobrar.click();
    await expect(
      page.getByRole("status").filter({ hasText: "Las pendientes cambiaron" }),
    ).toContainText("7,00 €");
    expect(
      await db.select().from(schema.multas).where(eq(schema.multas.jugadorId, jugadorId)),
    ).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: manual!.id, pagadaEn: null })]),
    );
    await page.getByRole("button", { name: "Cobrar las 3 · 7,00 €" }).click();
    await expect(page.getByText("Cobrado a Xoán · 7,00 €")).toBeVisible();
    await page.getByRole("button", { name: "Deshacer", exact: true }).click();
    await expect(grupo.getByRole("button", { name: "Cobrar 1,00 €" })).toBeVisible();

    const abrirManual = grupo.getByRole("button", { name: "Ver la multa de Xoán: Material" });
    await abrirManual.click();
    await detalle.getByLabel("Fecha").fill("2026-10-15");
    await detalle.getByLabel("Importe (€)").fill("1,75");
    await detalle.getByLabel("Nota (opcional)").fill("Material revisado");
    await detalle.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(detalle).toBeHidden();
    await expect(abrirManual).toContainText("15/10 · Material revisado");
    await grupo.getByRole("button", { name: "Cobrar 1,75 €" }).click();
    await expect(abrirManual).toBeHidden();
    await page.getByRole("button", { name: "Deshacer", exact: true }).click();
    await expect(abrirManual).toBeVisible();
    await grupo.getByRole("button", { name: "Cobrar 1,75 €" }).click();
    await expect(abrirManual).toBeHidden();

    await page.getByRole("button", { name: "Pagadas", exact: true }).click();
    await expect(grupo.getByText("Atraso")).toBeHidden();
    await abrirManual.click();
    await expect(detalle.getByRole("button", { name: "Quitar multa" })).toHaveCount(0);
    const volver = detalle.getByRole("button", { name: "Volver a pendiente" });
    const confirmar = page.getByRole("dialog", { name: "Volver a pendiente" });
    await volver.click();
    await expect(confirmar).toContainText("La caja bajará 1,75 €");
    await confirmar.getByRole("button", { name: "Cancelar" }).click();
    await expect(volver).toBeVisible();
    await volver.click();
    await confirmar.getByRole("button", { name: "Confirmar", exact: true }).click();
    await expect(detalle.getByRole("button", { name: "Quitar multa" })).toBeVisible();
    await detalle.getByRole("button", { name: "Quitar multa" }).click();
    await page
      .getByRole("dialog", { name: "Confirmar acción" })
      .getByRole("button", { name: "Confirmar", exact: true })
      .click();
    await expect(detalle).toBeHidden();
    await expect(page.getByText("Multa quitada")).toBeVisible();
    await page.getByRole("button", { name: "Todas", exact: true }).click();
    await expect(grupo.getByText("Material", { exact: true })).toHaveCount(0);
  } finally {
    try {
      if (jugadorId) await db.delete(schema.jugadores).where(eq(schema.jugadores.id, jugadorId));
      if (staffId) await db.delete(schema.staff).where(eq(schema.staff.id, staffId));
    } finally {
      cliente.close();
    }
  }
});

test("ficha Senior, enlace a entreno y vistas de vestuario", async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  const ruta = path.join(DIR_ESCRITURA, "santiso.db").replaceAll("\\", "/");
  const cliente = createClient({ url: `file:${ruta}`, timeout: 5000 });
  const db = drizzle(cliente);
  let jugadorId: string | undefined;
  const entrenosIds: string[] = [];
  try {
    await cliente.execute("PRAGMA foreign_keys = ON");
    const [temporada] = await db
      .select()
      .from(schema.temporadas)
      .where(eq(schema.temporadas.activa, true));
    const temporadaId = temporada!.id;
    const [jugador] = await db
      .insert(schema.jugadores)
      .values({ nombre: "Antón Ficticio", apodo: "Antón" })
      .returning();
    jugadorId = jugador!.id;
    await db.insert(schema.jugadoresTemporada).values([
      { temporadaId, jugadorId, categoria: "Senior", dorsal: 24 },
      { temporadaId, jugadorId, categoria: "Veteranos", dorsal: 24 },
    ]);
    const [manual, automatica] = await db
      .insert(schema.multas)
      .values([
        {
          temporadaId,
          jugadorId,
          concepto: "Non traer material: Peto",
          importeCentimos: 250,
          fecha: "2026-10-19",
          nota: "Peto de adestramento",
        },
        {
          temporadaId,
          jugadorId,
          concepto: "Chegar tarde (inxustificado)",
          importeCentimos: 50,
          fecha: "2026-10-18",
          pagadaEn: "2026-10-19",
        },
        {
          temporadaId,
          jugadorId,
          concepto: "Vir en mal estado",
          importeCentimos: 300,
          fecha: "2026-10-17",
          pagadaEn: "2026-10-18",
        },
      ])
      .returning();
    const entrenos = await db
      .insert(schema.entrenamientos)
      .values([
        { temporadaId, categoria: "Senior", fecha: "2026-10-18" },
        { temporadaId, categoria: "Senior", fecha: "2026-10-16" },
        { temporadaId, categoria: "Senior", fecha: "2026-10-14" },
        { temporadaId, categoria: "Veteranos", fecha: "2026-10-13" },
      ])
      .returning();
    entrenosIds.push(...entrenos.map((e) => e.id));
    await db.insert(schema.asistencias).values([
      { entrenamientoId: entrenosIds[0]!, jugadorId, estado: "tarde", multaId: automatica!.id },
      { entrenamientoId: entrenosIds[1]!, jugadorId, estado: "presente" },
      { entrenamientoId: entrenosIds[2]!, jugadorId, estado: "ausente", justificado: true },
      { entrenamientoId: entrenosIds[3]!, jugadorId, estado: "ausente" },
    ]);
    const urlFicha = `/admin/jugador?id=${jugadorId}`;
    const bloque = page.getByRole("region", { name: "Vestuario" });
    const detalle = page.getByRole("dialog", { name: "Antón", exact: true });
    const grupo = page.getByRole("list", { name: "Multas de Antón" });

    await page.goto(`${urlFicha}&origen=veteranos`);
    await expect(page.getByRole("heading", { name: "Esta temporada · Senior" })).toBeVisible();
    await expect(bloque).toHaveCount(0);

    for (const [width, height] of [
      [360, 800],
      [1280, 720],
    ] as const) {
      for (const colorScheme of ["light", "dark"] as const) {
        await page.setViewportSize({ width, height });
        await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
        const sufijo = `${width}x${height}-${colorScheme === "light" ? "claro" : "oscuro"}`;
        const capturar = async (nombre: string) => {
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          ).toBe(true);
          if (process.env.STUDIO_CAPTURAS_VESTUARIO === "1") {
            await page.screenshot({
              path: testInfo.outputPath(`${nombre}-${sufijo}.png`),
              animations: "disabled",
            });
          }
        };
        await page.goto(urlFicha);
        await expect(bloque).toContainText("67 %");
        await expect(bloque).toContainText("T 1 · F 0");
        await expect(bloque).toContainText("Pendiente 2,50 €");
        await expect(bloque).toContainText("Cobrado 3,50 €");
        await expect(bloque.getByRole("link", { name: "Adestramentos" })).toHaveAttribute(
          "href",
          "/admin/adestramentos",
        );
        await bloque.scrollIntoViewIfNeeded();
        await capturar("04-ficha");
        await bloque.getByRole("link", { name: "Multas" }).click();
        await expect(page).toHaveURL(new RegExp(`persona=jugador:${jugadorId}`));
        await expect(grupo).toBeVisible();
        await capturar("01-multas");
        await grupo
          .getByRole("button", { name: `Ver la multa de Antón: ${manual!.concepto}` })
          .click();
        await expect(detalle.getByRole("form", { name: "Editar multa" })).toBeVisible();
        await capturar("02-detalle-pendiente");
        await detalle.getByRole("button", { name: "Cerrar multa" }).click();
        await grupo
          .getByRole("button", { name: `Ver la multa de Antón: ${automatica!.concepto}` })
          .click();
        await expect(detalle.getByRole("link", { name: "Entreno" })).toHaveAttribute(
          "href",
          `/admin/adestramentos?entreno=${entrenosIds[0]}`,
        );
        await expect(detalle).toContainText("se corrige desde el entreno");
        await expect(detalle.getByRole("form", { name: "Editar multa" })).toHaveCount(0);
        await detalle.getByRole("button", { name: "Volver a pendiente" }).click();
        const aviso = page.getByRole("dialog", { name: "Volver a pendiente" });
        await expect(aviso).toContainText("La caja bajará 0,50 €");
        await capturar("03-volver-a-pendiente");
        await aviso.getByRole("button", { name: "Cancelar" }).click();
      }
    }
  } finally {
    try {
      if (jugadorId) await db.delete(schema.jugadores).where(eq(schema.jugadores.id, jugadorId));
      if (entrenosIds.length)
        await db
          .delete(schema.entrenamientos)
          .where(inArray(schema.entrenamientos.id, entrenosIds));
    } finally {
      cliente.close();
    }
  }
});

test("Normas permite editar opciones, desactivar y añadir una norma a 360 px", async ({ page }) => {
  await page.goto("/admin/multas");
  await page.getByRole("tab", { name: "Normas" }).click();
  const grupo = page.getByRole("region", { name: "Partidos", exact: true });
  const material = grupo.getByRole("button", { name: /^Non traer material/ });
  await expect(material).toContainText("1,00 €");
  await expect(material).toContainText("por unidad");
  await expect(material).toContainText("Medias 1ª");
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
  await expect(material).toContainText("Peto · Medias 1ª");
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

  await grupo.getByRole("button", { name: "Añadir norma de Partidos" }).click();
  await alta.getByLabel("Nombre").fill("Aviso no banco");
  await alta.getByLabel("Importe (€)").fill("1");
  await alta.getByRole("button", { name: "Añadir norma" }).click();
  await expect(alta).toBeHidden();
  await expect(grupo.getByRole("listitem").last()).toContainText("Aviso no banco");
});

test("Normas identifica los vínculos automáticos y avisa al desactivar o desvincular", async ({
  page,
}) => {
  await page.goto("/admin/multas");
  await page.getByRole("tab", { name: "Normas" }).click();
  const entrenos = page.getByRole("region", { name: "Adestramentos", exact: true });
  const tarde = entrenos.getByRole("button", { name: /auto: tarde/ });
  await expect(tarde).toBeVisible();
  await expect(entrenos.getByText("auto: falta", { exact: true })).toBeVisible();

  await tarde.click();
  const editor = page.getByRole("dialog", { name: "Editar norma" });
  await editor.getByLabel("En uso").uncheck();
  await expect(editor.getByRole("status")).toContainText("multas automáticas por tarde");
  await editor.getByRole("button", { name: "Guardar norma" }).click();
  await expect(editor).toBeHidden();
  await expect(tarde).toContainText("inactiva");
  await expect(entrenos.getByRole("button", { name: "Vincular norma", exact: true })).toBeVisible();
  await tarde.click();
  await editor.getByLabel("En uso").check();
  await editor.getByRole("button", { name: "Guardar norma" }).click();

  await entrenos.getByRole("button", { name: "Gestionar vínculos" }).click();
  const dialogo = page.getByRole("dialog", { name: "Vincular norma de asistencia" });
  const grupo = dialogo.getByRole("group", { name: "Llegada tarde sin justificar" });
  const elegida = grupo.getByRole("radio", { checked: true });
  const id = await elegida.inputValue();
  await grupo.getByRole("radio", { name: "Sin vínculo" }).check();
  await expect(grupo.getByRole("status")).toContainText("dejarán de generarse");
  await dialogo.getByRole("button", { name: "Guardar vínculo" }).click();
  await expect(dialogo).toBeHidden();
  await expect(tarde).toHaveCount(0);
  await expect(entrenos.getByText("auto: falta", { exact: true })).toBeVisible();

  await entrenos.getByRole("button", { name: "Vincular norma", exact: true }).click();
  await grupo.locator(`input[value="${id}"]`).check();
  await dialogo.getByRole("button", { name: "Guardar vínculo" }).click();
  await expect(tarde).toBeVisible();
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

test("descarga el informe con 30 personas a 360 y 1280 px", async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  await page.addInitScript(() => {
    Object.defineProperties(navigator, {
      canShare: {
        value: ({ files }: ShareData) =>
          innerWidth === 360 && files?.length === 1 && files[0]?.type === "application/pdf",
      },
      share: {
        value: async ({ files }: ShareData) => {
          document.documentElement.dataset.pdfCompartido = files?.[0]?.name;
        },
      },
    });
  });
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
      // Cada pestaña tiene su botón PDF: se pulsa el del panel que está a la vista.
      const panel = page.getByRole("tabpanel", { name: ancho === 1280 ? "Bote" : "Multas" });
      await panel.getByRole("button", { name: "PDF", exact: true }).click();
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
      const compartir = dialogo.getByRole("button", { name: "Compartir", exact: true });
      if (ancho === 360) {
        await compartir.click();
        await expect(page.locator("html")).toHaveAttribute(
          "data-pdf-compartido",
          /^santiso-multas-2026-27-todas-.*\.pdf$/,
        );
      } else {
        await expect(compartir).toHaveCount(0);
      }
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
      expect(totalPages).toBeLessThanOrEqual(3);
      const contenido = text.join(" ").replace(/\s+/g, " ");
      expect(contenido.match(/Exemplo \d{2}\b/g)).toHaveLength(30);
      for (const motivo of motivos.slice(0, 4)) {
        expect(contenido.split(motivo).length - 1).toBeGreaterThanOrEqual(30);
      }
      expect(contenido.split(motivos[4]!).length - 1).toBeGreaterThanOrEqual(15);
      // Un motivo por línea, con sus veces escritas en claro.
      expect(contenido.split("2 veces").length - 1).toBeGreaterThanOrEqual(5);
      expect(contenido).toContain(finalMotivo);
      expect(contenido).not.toContain("…");
      expect(contenido).not.toMatch(/[+×]|En negrita, multas de este mes/);
      expect(contenido).toContain("Multas del Senior");
      expect(contenido).not.toContain("Recuento a");
      expect(contenido).not.toMatch(/\b\d{2}\/\d{2}\b/);
      expect(contenido).toContain("Al día");
      expect(contenido).toContain("Pendientes 20,00 €");
      expect(contenido).toContain("Pagadas 1,00 €");
      expect(contenido).not.toContain("Pagada el");
      expect(contenido).toContain("Bote de la temporada");
      expect(contenido).toContain("Petos de prueba");
      expect(contenido).toContain(`Página 1 de ${totalPages}`);
      expect(contenido).not.toContain("Detalle privado");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
    }

    const { temporadaId } = datos;
    const pagadas = await page.request.get("/api/multas/pdf?estado=pagadas");
    expect(pagadas.status()).toBe(200);
    const informePagadas = await extractText(new Uint8Array(await pagadas.body()));
    const contenidoPagadas = informePagadas.text.join(" ").replace(/\s+/g, " ");
    const cobros = await db
      .select({ importe: schema.multas.importeCentimos })
      .from(schema.multas)
      .where(and(eq(schema.multas.temporadaId, temporadaId), isNotNull(schema.multas.pagadaEn)));
    expect(contenidoPagadas).toContain(
      `Cobrado ${euros(cobros.reduce((total, multa) => total + multa.importe, 0))}`,
    );
    expect(contenidoPagadas).not.toContain("Pendiente");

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
    for (const [i, pagina] of text.entries()) {
      expect(pagina.replace(/\s+/g, " ")).toContain(`Página ${i + 1} de ${totalPages}`);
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
