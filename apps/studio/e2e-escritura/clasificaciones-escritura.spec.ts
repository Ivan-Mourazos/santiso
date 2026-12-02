import path from "node:path";
import { createClient } from "@libsql/client";
import {
  clasificacionAjustes,
  competiciones,
  competicionEquipos,
  equipos,
  jornadas,
  partidos,
  rfgfCompeticiones,
  temporadas,
} from "@santiso/db/schema";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { DIR_ESCRITURA } from "./datos";
import { expect, test } from "@playwright/test";

for (const ancho of [360, 1280]) {
  test(`archivo ordenado a ${ancho} px: trayectoria, temporadas y detalle`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: ancho, height: 780 });
    // Ninguna petición del navegador sale del servidor de prueba.
    await page.route("**/*", (route) =>
      new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort(),
    );
    await page.goto("/admin/archivo?categoria=Senior");
    // Sin resumen arriba: las temporadas plegables ya lo cuentan todo.
    await expect(page.getByRole("region", { name: "Trayectoria", exact: true })).toHaveCount(0);
    const temporada = page
      .locator("details")
      .filter({ has: page.locator(":scope > summary", { hasText: "2023-2024" }) });
    const anterior = page
      .locator("details")
      .filter({ has: page.locator(":scope > summary", { hasText: "2022-2023" }) });
    await expect(temporada).toHaveAttribute("open", "");
    await expect(anterior).not.toHaveAttribute("open");
    await expect(temporada).toContainText("La federación no publica clasificación");
    await expect(temporada).not.toContainText("jugadores con cifras");
    await expect(temporada).not.toContainText("Todos traídos");
    const detalles = temporada.locator("details");
    await expect(detalles.last().locator("summary")).toContainText("Copa do Sar");
    await expect(detalles.nth(2).locator("summary")).toContainText("Liga sin tabla");
    const liga = detalles.filter({ hasText: "Grupo ficticio 1" });
    await expect(liga.locator("summary")).toContainText(
      "6.º · 34 puntos · PJ 26 · G 10 · E 4 · P 12 · GF 31 · GC 35",
    );
    await liga.locator("summary").click();
    const tabla = liga.getByRole("table");
    await expect(tabla).toBeVisible();
    await expect(tabla.locator("tbody tr")).toHaveCount(12);
    await expect(tabla.getByRole("columnheader")).toHaveText(
      ancho < 600
        ? ["Pos", "Equipo", "Pts", "PJ", "DG"]
        : ["Pos", "Equipo", "Pts", "PJ", "DG", "G", "E", "P", "GF", "GC"],
    );
    await expect(tabla.locator('tr[data-propio="true"] td').nth(3)).toHaveText("-4");
    const caja = liga.getByRole("region", { name: /^Tabla final/ });
    expect(await caja.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await expect(tabla.locator('tr[data-propio="true"]')).toContainText("U.D. Santiso");
    await expect(liga.getByText("U.D. Santiso – Antigo Rival Ficticio")).toBeVisible();
    await expect(liga.getByRole("button", { name: /^Traer/ })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      ancho,
    );
    await page.screenshot({
      path: testInfo.outputPath(`archivo-detalle-${ancho}.png`),
      fullPage: true,
    });
    await liga.locator("summary").click();
    const copa = detalles.filter({ hasText: "Copa do Sar" });
    await expect(copa.locator("summary")).toContainText("Llegó a Octavos");
    await expect(copa.getByRole("button")).not.toBeVisible();
    await copa.locator("summary").click();
    // Los partidos que falten se piden en Federación, no aquí.
    await expect(copa.getByRole("button")).toHaveCount(0);
    await copa.locator("summary").click();
    await temporada.locator(":scope > summary").click();
    await expect(detalles.first().locator("summary")).not.toBeVisible();
    await temporada.locator(":scope > summary").click();
    await anterior.locator(":scope > summary").click();
    await anterior.locator("details > summary").click();
    await expect(anterior.getByRole("button")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      ancho,
    );
    await anterior.locator(":scope > summary").click();
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      window.scrollTo(0, 0);
    });
    await page.screenshot({ path: testInfo.outputPath(`archivo-${ancho}.png`), fullPage: true });
    await page.goto("/admin/archivo?categoria=Veteranos");
    // Cada categoría, sus temporadas: Veteranos no enseña la copa del Senior.
    await expect(page.getByText("Liga Veterana Ficticia").first()).toBeVisible({ timeout: 30000 });
    await expect(page.getByText("Copa do Sar")).toHaveCount(0);
  });
}

test("Archivo pide solo la categoría inicial y el grupo abierto", async ({ page }) => {
  const lecturas: { parametros: unknown; datos: string }[] = [];
  await page.route("**/admin/archivo**", async (ruta) => {
    if (ruta.request().method() !== "POST") return ruta.continue();
    const respuesta = await ruta.fetch();
    lecturas.push({ parametros: ruta.request().postDataJSON(), datos: await respuesta.text() });
    await ruta.fulfill({ response: respuesta });
  });
  await page.goto("/admin/archivo?categoria=Senior");
  const primero = page.locator("summary").filter({ hasText: "Grupo ficticio 1" });
  await expect(primero).toBeVisible();
  expect(lecturas.map((lectura) => lectura.parametros)).toEqual([["Senior"]]);
  expect(lecturas[0]!.datos).not.toMatch(/Antigo Rival Ficticio|Rival de Segunda Fase|Liga Veterana Ficticia|Rival Ficticio 1/);
  await expect(page.getByRole("table")).toHaveCount(0);

  await primero.click();
  const partido = page.getByRole("listitem").filter({ hasText: "Antigo Rival Ficticio" });
  await expect(partido).toBeVisible();
  expect(lecturas[1]!.parametros).toEqual(["Senior", "9001"]);
  expect(lecturas[1]!.datos).toContain("Antigo Rival Ficticio");
  expect(lecturas[1]!.datos).not.toContain("Rival de Segunda Fase");
  await expect(partido).toContainText(/SIN MINUTO ·/);
  await expect(partido).toContainText("MINUTO CERO 0'");
  await expect(partido).toContainText("MINUTO AÑADIDO 45+1'");

  await page.locator("summary").filter({ hasText: "Fase de ascenso" }).click();
  await expect(page.getByText("U.D. Santiso – Rival de Segunda Fase")).toBeVisible();
  expect(lecturas[2]!.parametros).toEqual(["Senior", "9012"]);
  expect(lecturas[2]!.datos).toContain("Rival de Segunda Fase");
  expect(lecturas[2]!.datos).not.toContain("Antigo Rival Ficticio");
  await expect(partido).toBeHidden();
  await primero.click();
  await expect(partido).toBeVisible();
  expect(lecturas).toHaveLength(3);

  await page.getByRole("button", { name: "Veteranos", exact: true }).click();
  await expect(page.getByText("Liga Veterana Ficticia", { exact: true })).toBeVisible();
  expect(lecturas.map((lectura) => lectura.parametros)).toEqual([
    ["Senior"], ["Senior", "9001"], ["Senior", "9012"], ["Veteranos"],
  ]);
  expect(lecturas[3]!.datos).toContain("Liga Veterana Ficticia");
  expect(lecturas[3]!.datos).not.toContain("Antigo Rival Ficticio");
});

test("la tabla, la ficha y las zonas siguen el puesto visible cuando llega un marcador nuevo", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  const cliente = createClient({ url: `file:${path.join(DIR_ESCRITURA, "santiso.db")}` });
  const db = drizzle(cliente);
  const id = "prueba-tabla-oficial";
  const leidaEn = "2026-12-01T12:00:00Z";
  const captura = (estado: string, ancho: number, tema: string) => {
    const nombre = `${estado}-${ancho}-${tema}.png`;
    const carpeta = process.env.SANTISO_CAPTURAS_CLASIFICACION;
    return page.screenshot({
      path: carpeta ? path.join(carpeta, nombre) : testInfo.outputPath(nombre),
      animations: "disabled",
    });
  };
  try {
    const [activa] = await db.select().from(temporadas).where(eq(temporadas.activa, true));
    const inscritos = await db
      .select()
      .from(equipos)
      .where(inArray(equipos.clave, ["historico ficticio", "rival ficticio", "libre ficticio"]))
      .orderBy(equipos.nombre);
    if (!activa || inscritos.length !== 3)
      throw new Error("Faltan los equipos de la clasificación de prueba.");
    const primero = inscritos[0]!,
      segundo = inscritos[1]!,
      tercero = inscritos[2]!;
    await db.transaction(async (tx) => {
      await tx.insert(competiciones).values({
        id,
        temporadaId: activa.id,
        categoria: "Senior",
        nombre: "Liga de Santiago",
        orden: 990,
        reglasClasificacion: [{ id: "copa", nombre: "Copa", color: "#10b981", puestos: [1, 3] }],
      });
      await tx
        .insert(competicionEquipos)
        .values(inscritos.map((e) => ({ competicionId: id, equipoId: e.id })));
      await tx.insert(jornadas).values([
        { id: id + "-11", competicionId: id, numero: 11 },
        { id, competicionId: id, numero: 12 },
      ]);
      await tx
        .insert(partidos)
        .values({
          jornadaId: id + "-11",
          equipoLocalId: primero.id,
          equipoVisitanteId: tercero.id,
          golesLocal: 0,
          golesVisitante: 0,
          estado: "finalizado",
        });
      await tx.insert(partidos).values({
        jornadaId: id,
        equipoLocalId: segundo.id,
        equipoVisitanteId: tercero.id,
        golesLocal: 2,
        golesVisitante: 0,
        estado: "finalizado",
      });
      await tx.insert(clasificacionAjustes).values({
        competicionId: id,
        equipoId: segundo.id,
        puntos: -2,
        motivo: "Sanción del comité",
      });
      await tx.insert(rfgfCompeticiones).values({
        competicionId: id,
        enlace:
          "https://www.futgal.es/pnfg/NPcd/NFG_VisCalendario_Vis?cod_primaria=1&codtemporada=1&codcompeticion=9&codgrupo=9",
        clasificacion: {
          jornada: 12,
          comparadaEn: leidaEn,
          diferencias: [],
          sanciones: [{ equipo: segundo.nombre, puntos: 2 }],
          tabla: {
            jornada: 12,
            leidaEn,
            filas: inscritos.map((e, i) => ({
              equipoId: e.id,
              equipo: e.nombre,
              posicion: i + 1,
              puntos: 1,
              jugados: i === 2 ? 2 : 1,
              ganados: i === 1 ? 1 : 0,
              empatados: i === 1 ? 0 : 1,
              perdidos: i === 2 ? 1 : 0,
              golesFavor: i === 1 ? 2 : 0,
              golesContra: i === 2 ? 2 : 0,
              sancion: i === 1 ? 2 : 0,
            })),
          },
        },
      });
    });
    for (const estado of ["oficial", "calculada"]) {
      if (estado === "calculada") {
        await db.insert(jornadas).values({ id: id + "-13", competicionId: id, numero: 13 });
        await db.insert(partidos).values({
          jornadaId: id + "-13",
          equipoLocalId: primero.id,
          equipoVisitanteId: tercero.id,
          golesLocal: 0,
          golesVisitante: 1,
          estado: "finalizado",
        });
      }
      for (const ancho of [360, 1280]) {
        await page.setViewportSize({ width: ancho, height: ancho === 360 ? 800 : 720 });
        for (const tema of ["claro", "oscuro"]) {
          await page.goto(
            `/admin/clasificacion?categoria=Senior&temporada=${activa.id}&competicion=${id}`,
          );
          await page.getByLabel("Competición", { exact: true }).selectOption(id);
          await page.evaluate((t) => {
            localStorage.setItem("santiso-tema", t);
            document.documentElement.dataset.tema = t;
          }, tema);
          const tabla = page.getByRole("table", { name: "Clasificación de Liga de Santiago" });
          const fuente = page.getByText(
            estado === "oficial" ? "Oficial · J12 · 1/12/2026" : "Calculada por Studio",
            { exact: true },
          );
          await expect(fuente).toBeVisible();
          await expect(tabla.locator("tbody tr").first()).toContainText(
            estado === "oficial" ? primero.nombre : tercero.nombre,
          );
          await expect(tabla.locator("tbody tr").nth(1).getByRole("cell").nth(3)).toHaveText("1");
          if (estado === "calculada")
            await expect(page.getByText(/−?2 puntos · Sanción del comité/)).toBeVisible();
          if (ancho === 360)
            await expect(
              tabla.getByRole("columnheader", { name: "Diferencia de goles" }),
            ).toHaveCount(0);
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth),
          ).toBeLessThanOrEqual(ancho);
          await captura(estado, ancho, tema);
          if (estado === "oficial") {
            await tabla
              .getByRole("button", { name: `Ver estadísticas de ${segundo.nombre}` })
              .click();
            await expect(page.getByRole("dialog")).toContainText("2º · 1 punto");
          } else {
            await page.getByRole("button", { name: "Zonas de la clasificación" }).click();
            const dialogo = page.getByRole("dialog");
            await expect(dialogo.getByLabel("Puestos de la zona 1")).toHaveValue("1, 3");
            await dialogo.getByRole("button", { name: "Añadir zona" }).click();
            await dialogo.getByLabel("Nombre de la zona 2").fill("Ascenso");
            const aviso = dialogo.getByRole("alert");
            await expect(aviso).toHaveText("El puesto 3 está en «Copa» y en «Ascenso».");
            await aviso.scrollIntoViewIfNeeded();
            await captura("zonas-solape", ancho, tema);
            await dialogo.getByRole("button", { name: "Quitar Ascenso" }).click();
            await dialogo.getByRole("button", { name: "Guardar zonas" }).click();
            await expect(dialogo).toHaveCount(0);
            await expect(page.getByText("Copa (1, 3)")).toBeVisible();
          }
        }
      }
    }
  } finally {
    await db.delete(competiciones).where(eq(competiciones.id, id));
    cliente.close();
  }
});
