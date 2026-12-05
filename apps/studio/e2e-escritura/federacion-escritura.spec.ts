import { peticionesRfgf } from "./registro-rfgf";
import { expect, test } from "@playwright/test";

test("portada: salud, acción por competición y borradores independientes", async ({
  page,
}, info) => {
  const errores: string[] = [];
  page.on("pageerror", (e) => errores.push(e.message));
  await page.goto("/admin/federacion?categoria=Senior");
  const comprobar = page.getByRole("button", { name: "Comprobar esta competición" });
  await expect(comprobar).toBeVisible();
  for (const width of [360, 390, 1280, 1600]) {
    await page.setViewportSize({ width, height: width < 400 ? 800 : 900 });
    for (const tema of ["claro", "oscuro"]) {
      await page.evaluate((t) => localStorage.setItem("santiso-tema", t), tema);
      await page.reload();
      await expect(comprobar).toBeVisible();
      await expect(page.getByRole("heading", { name: "Salud de la sincronización" })).toBeVisible();
      await expect(page.getByText("En cola", { exact: true })).toBeVisible();
      await expect(page.getByText("0 de 1.500", { exact: true })).toBeVisible();
      await expect(page.getByText("Desactivado", { exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
      await page.screenshot({
        path: info.outputPath(`portada-${width}-${tema}.png`),
        animations: "disabled",
      });
      // Segunda vista con lo de abajo: incidencias, escudos, clubes e histórico.
      await page.getByRole("link", { name: "Histórico · Ver en Archivo" }).scrollIntoViewIfNeeded();
      await page.screenshot({
        path: info.outputPath(`portada-${width}-${tema}-abajo.png`),
        animations: "disabled",
      });
      await page.evaluate(() => window.scrollTo(0, 0));
    }
  }
  await expect(
    page.getByRole("button", { name: /^Traer jornada|Comparar|Traer cifras$/ }),
  ).toHaveCount(0);
  await expect(page.getByLabel("Partido", { exact: true })).toHaveCount(0);
  const selector = page.getByRole("combobox", { name: "Competición", exact: true });
  const inicial = await selector.inputValue();
  await selector.selectOption({ label: "Copa Convocatoria" });
  const enlace = page.getByLabel("Enlace de Copa Convocatoria");
  await expect(enlace).toBeVisible();
  await expect(comprobar).toHaveCount(0);
  const borrador = "https://www.futgal.es/borrador";
  await enlace.fill(borrador);
  await selector.selectOption(inicial);
  await expect(comprobar).toBeVisible();
  await selector.selectOption({ label: "Copa Convocatoria" });
  await expect(enlace).toHaveValue(borrador);
  await page.reload();
  await expect(enlace).toHaveValue(borrador);
  expect(errores).toEqual([]);
});

test("una incidencia conserva su cruce y se puede reintentar desde otra competición", async ({ page }) => {
  await page.goto("/admin/federacion?categoria=Senior");
  await page.getByRole("combobox", { name: "Competición" }).selectOption({ label: "Copa Convocatoria" });
  const incidencia = page.getByRole("region", { name: "Incidencias" }).getByRole("listitem").filter({ hasText: "No llegó el acta de prueba." });
  await expect(incidencia).toContainText("Copa Vestiario Ficticia · J1");
  await incidencia.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Aún no publicada" })).toBeVisible();
  await incidencia.getByRole("link", { name: "Ver partido en Liga" }).click();
  await expect(page).toHaveURL(/\/admin\/partidos\?.*partido=federacion-ajeno-e2e/);
  await expect(page.locator('button[data-id-partido="federacion-ajeno-e2e"]')).toHaveAttribute("aria-expanded", "true");
});

test("el histórico abre Archivo con la categoría seleccionada", async ({ page }) => {
  await page.goto("/admin/federacion?categoria=Senior");
  await page.getByRole("link", { name: "Histórico · Ver en Archivo" }).click();
  await expect(page).toHaveURL(/\/admin\/archivo\?categoria=Senior/);
  await expect(page.locator("summary").filter({ hasText: /grupo ficticio 1/i })).toBeVisible();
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

  const comienzo = peticionesRfgf().length;
  const comprobar = page.getByRole("button", { name: "Comprobar esta competición" });
  await comprobar.click();
  await expect(comprobar).toBeEnabled();
  const porGrupo = peticionesRfgf()
    .slice(comienzo)
    .map((p) => {
      const params = new URL(p.url).searchParams;
      return params.get("CodGrupo") ?? params.get("codgrupo");
    });
  expect(porGrupo.length).toBeGreaterThan(0);
  expect([...new Set(porGrupo)]).toEqual(["72"]);
});
