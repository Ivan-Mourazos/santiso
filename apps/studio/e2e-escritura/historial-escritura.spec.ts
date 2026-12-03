import { expect, test, type Page } from "@playwright/test";

/**
 * Temporadas pasadas, sobre la base de juguete de `sembrar.ts`: la real solo guarda la activa.
 * Estas pruebas **no escriben** (el POST de activar se corta), pero necesitan un historial que la
 * base real ya no tiene. 2025/26: «Liga Histórica» terminada (Santiso 4 pts, Uno 3, Dos 1) y
 * «Copa Histórica»; goles del Santiso: Brais 3, Iago 1.
 */

async function elegirTemporadaPasada(page: Page) {
  const temporada = page.getByLabel("Temporada", { exact: true });
  await expect(temporada).toBeVisible({ timeout: 30000 });
  await temporada.selectOption({ label: "2025/26" });
}

test("la temporada pasada trae su clasificación final, ordenada por puntos", async ({ page }) => {
  await page.goto("/admin/clasificacion?categoria=Senior");
  await elegirTemporadaPasada(page);
  // Clasificación lleva la temporada en la URL; Estadísticas, en su estado.
  await expect(page).toHaveURL(/temporada=/);
  const competicion = page.getByLabel("Competición", { exact: true });
  await expect(competicion.locator("option", { hasText: "Liga Histórica" })).toHaveCount(1, {
    timeout: 30000,
  });
  await competicion.selectOption({ label: "Liga Histórica" });

  const tabla = page.getByRole("table", { name: "Clasificación de Liga Histórica", exact: true });
  await expect(tabla).not.toHaveAttribute("aria-busy", "true");
  const filas = tabla.locator("tbody tr");
  await expect(filas.first()).toContainText("U.D. Santiso Ficticio", { timeout: 30000 });
  await expect(filas).toHaveCount(3);
  await expect(filas.locator("td:nth-child(1)")).toHaveText(["1", "2", "3"]);
  await expect(filas.locator("td:nth-child(4)")).toHaveText(["4", "3", "1"]);
});

test.describe("estadísticas de la temporada pasada", () => {
  const tabla = (page: Page) => page.getByRole("table", { name: /Plantilla Senior/ });
  async function abrir(page: Page) {
    await page.goto("/admin/estadisticas?categoria=Senior");
    await elegirTemporadaPasada(page);
    await expect(tabla(page).locator("tbody tr")).toHaveCount(2);
  }
  test("cifras por competición, orden y búsqueda", async ({page}) => {
    await abrir(page);
    await page.getByRole("button",{name:"Goles",exact:true}).click();
    // Columnas: dorsal, jugador, PJ, goles…
    const goles = tabla(page).locator("tbody tr td:nth-child(4)");
    await expect(goles).toHaveText(["3","1"]);
    const copa = page.getByLabel("Competición",{exact:true});
    await copa.selectOption({label:"Copa Histórica"});
    await expect(goles).toHaveText(["1","0"]);
    await copa.selectOption("");
    await expect(goles).toHaveText(["3","1"]);
    await page.getByLabel("Buscar",{exact:true}).fill("Iago");
    await expect(tabla(page).locator("tbody tr")).toHaveCount(1);
    await page.getByRole("link",{name:/Ver ficha de Iago/}).click();
    await expect(page).toHaveURL(/admin\/jugador\?id=/);
  });
  for (const ancho of [360, 1280]) {
    test(`cabe a ${ancho}px`, async ({ page }) => {
      // La temporada se elige en ancho de escritorio (en móvil va en la hoja de filtros) y
      // después se estrecha la ventana para medir.
      await page.setViewportSize({ width: 1280, height: 900 });
      await abrir(page);
      await page.setViewportSize({ width: ancho, height: 900 });
      const desborda = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(desborda).toBe(false);
    });
  }
});

test("activar temporada exige confirmación y conserva la activa ante fallo", async ({ page }) => {
  await page.goto("/admin/temporadas");
  const active = page.getByText("Activa", { exact: true });
  await expect(active).toHaveCount(1, { timeout: 30000 });
  const current = (await active.locator("..").textContent()) ?? "";
  const activate = page.getByRole("button", { name: /Usar .* como temporada activa/ }).first();
  await activate.click();
  const dialog = page.getByRole("dialog", { name: "Confirmar acción" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancelar", exact: true }).click();
  await expect(active.locator("..")).toHaveText(current);
  await activate.click();
  await page.route("**/admin/temporadas**", (route) =>
    route.request().method() === "POST" ? route.abort() : route.continue(),
  );
  await dialog.getByRole("button", { name: "Confirmar", exact: true }).click();
  await expect(
    page.getByText("No se pudo activar la temporada. Vuelve a intentarlo.", { exact: true }),
  ).toBeVisible();
  await expect(active.locator("..")).toHaveText(current);
});
