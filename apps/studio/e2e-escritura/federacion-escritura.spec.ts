import { peticionesRfgf } from "./registro-rfgf";
import { expect, test } from "@playwright/test";

/**
 * Federación sobre la base de juguete de `sembrar.ts`. Solo la copa de Jornada está enlazada
 * con futgal.es, y aquí no se pulsa ningún «Traer»: la prueba nunca sale a la red.
 */
test("federación: jornadas y partidos de cada competición, sin traer nada sin enlace", async ({
  page,
}) => {
  const errores: string[] = [];
  page.on("pageerror", (e) => errores.push(e.message));
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/admin/federacion?categoria=Senior");
  // La copa de Jornada sí está enlazada: ofrece traer. No se pulsa nada.
  const traer = page.getByRole("region", { name: "Volver a traer" });
  await expect(traer).toBeVisible({ timeout: 30000 });
  const competicionInicial = await page.getByLabel("Competición", { exact: true }).inputValue();
  // Todo a la vista, de lo grande a lo pequeño; para jornada, partido y jugador, su selector.
  for (const boton of ["Ponerse al día", "Comparar", "Traer cifras"])
    await expect(traer.getByRole("button", { name: boton, exact: true })).toBeVisible();
  await expect(traer.getByRole("button", { name: "Traer horarios", exact: true })).toHaveCount(0);
  await expect(traer.getByRole("button", { name: "Traer calendario" })).toHaveCount(0);
  await expect(traer.getByRole("button", { name: /^Traer jornada \d+$/ })).toBeVisible();
  await traer.getByLabel("Partido", { exact: true }).selectOption({ index: 1 });
  await expect(traer.getByRole("button", { name: "Traer partido", exact: true })).toBeVisible();
  await expect(traer.getByLabel("Jugador", { exact: true })).toBeVisible();
  await page
    .getByLabel("Competición", { exact: true })
    .selectOption({ label: "Copa Convocatoria" });
  // Sin enlace no hay botones de traer: el campo para pegarlo está a la vista.
  await expect(page.getByText(/Sin enlazar con la federación/)).toBeVisible();
  await expect(page.getByLabel("Enlace de Copa Convocatoria")).toBeVisible();
  await expect(page.getByRole("button", { name: "Traer calendario" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Volver a traer" })).toHaveCount(0);
  const jornadas = page.getByRole("region", { name: "Jornadas", exact: true });
  // «Qué hay traído» sale plegado: es para consultar.
  await jornadas.locator("summary").first().click();
  const primera = jornadas.locator("details[data-estado]").first();
  await expect(primera).toContainText("J1");
  await primera.locator("summary").click();
  await expect(primera.getByText("Norte Convocatoria – Sur Convocatoria")).toBeVisible();
  await expect(primera.getByRole("button", { name: /^Traer/ })).toHaveCount(0);
  // La jornada 2 ya se jugó (1–1) y no tiene acta de la federación.
  const segunda = jornadas.locator("details[data-estado]").nth(1);
  await segunda.locator("summary").click();
  await expect(segunda.getByText("1–1", { exact: true })).toBeVisible();
  await expect(segunda.getByText("Sin acta", { exact: true })).toBeVisible();
  await expect(
    page.locator("summary").filter({ hasText: "Enlaces con la federación" }),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  // Volver a consultar otra competición no descarta el enlace que se está editando.
  const borrador = "https://www.futgal.es/borrador";
  await page.getByLabel("Enlace de Copa Convocatoria").fill(borrador);
  const selector = page.getByLabel("Competición", { exact: true });
  await selector.selectOption(competicionInicial);
  await expect(selector.locator("option:checked")).not.toHaveText("Copa Convocatoria");
  await selector.selectOption({ label: "Copa Convocatoria" });
  await expect(page.getByLabel("Enlace de Copa Convocatoria")).toHaveValue(borrador);
  expect(errores).toEqual([]);
});

test("federación: partidos de temporadas pasadas, archivados y a pedir", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/admin/federacion?categoria=Senior");
  const pasadas = page.getByRole("region", { name: "Temporadas pasadas" });
  await expect(pasadas).toBeVisible({ timeout: 30000 });
  // Plegado por defecto: se abre para ver las temporadas.
  await pasadas.locator("summary").first().click();
  await expect(pasadas.getByText("Partidos del Santiso: Todos traídos")).toBeVisible();
  // La de 2022-23 está sin pedir: pedirla solo la pone en cola, no descarga nada.
  const pedir = pasadas.getByRole("button", {
    name: "Traer partidos: 2022-2023 · TERCEIRA FICTICIA",
  });
  await pedir.click();
  await expect(page.getByText(/Se irán trayendo poco a poco/)).toBeVisible();
  await expect(
    pasadas.getByText("Partidos del Santiso: Pedidos, llegarán poco a poco"),
  ).toBeVisible();
  await pasadas.getByRole("link", { name: /Ver en Archivo: 2023-2024/ }).click();
  await expect(page).toHaveURL(/\/admin\/archivo\?categoria=Senior/);
  const temporada = page.locator("details").filter({
    has: page.locator(":scope > summary", { hasText: "2023-2024" }),
  });
  await temporada
    .locator("details > summary")
    .filter({ hasText: /grupo ficticio 1/i })
    .click();
  const partido = temporada.getByRole("listitem").filter({ hasText: "Antigo Rival Ficticio" });
  await expect(partido.getByText(/2–1/)).toBeVisible();
  await expect(partido.getByText(/\u26bd VELLO GOLEADOR, XAN 23'/)).toBeVisible();
  await expect(partido.getByText(/\u{1f7e8} RIVAL AMONESTADO, PEPE 40'/u)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test("alta y confirmación de copa comparten calendario, incluso al recargar la previa", async ({
  page,
}, testInfo) => {
  const enlace =
    "https://www.futgal.es/pnfg/NPcd/NFG_VisCalendario_Vis?cod_primaria=1&codtemporada=1&codcompeticion=72&codgrupo=72";
  const antes = peticionesRfgf().length;
  await page.goto("/admin/equipos?categoria=Senior");
  await page.getByRole("button", { name: "Crear competición" }).click();
  const dialogo = page.getByRole("dialog");
  await dialogo.getByLabel("Enlace de futgal.es").fill(enlace);
  await dialogo.getByRole("button", { name: "Crear competición" }).click();
  await expect(page).toHaveURL(/federacion.*competicion=/);
  const plan = page.getByRole("region", { name: "Plan de importación" });
  await expect(plan).toContainText("COPA DEL ENLACE");
  for (const [width, height] of [
    [360, 800],
    [1280, 720],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const tema of ["claro", "oscuro"]) {
      await page.evaluate((t) => localStorage.setItem("santiso-tema", t), tema);
      await page.reload();
      await expect(plan).toBeVisible();
      await plan.scrollIntoViewIfNeeded();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
      await page.screenshot({ path: testInfo.outputPath(`previa-${width}-${tema}.png`) });
    }
  }
  await plan.getByRole("button", { name: "Crear equipos y partidos" }).click();
  await expect(page.getByText(/Equipos creados: 2. Partidos creados: 1/)).toBeVisible();
  await expect(plan).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Traer calendario" })).toHaveCount(0);
  const peticiones = peticionesRfgf().slice(antes);
  expect(peticiones.filter((p) => p.url.includes("VisCalendario")).map((p) => p.tipo)).toEqual([
    "pdf",
    "html",
  ]);
  expect(peticiones.some((p) => p.url.includes("CmpJornada"))).toBe(true);
});
