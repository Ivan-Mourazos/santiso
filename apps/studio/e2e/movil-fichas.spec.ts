import { expect, test } from "@playwright/test";

/**
 * Fichas de equipo y jugador y el archivo de temporadas pasadas: se llega tocando un equipo o un
 * jugador, y caben en el móvil. Solo lee.
 */
const sinDeslizar = async (page: import("@playwright/test").Page) => {
  const ancho = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(ancho).toBeLessThanOrEqual(page.viewportSize()!.width);
};

test("fichas: de la clasificación a la ficha de un equipo", async ({ page }) => {
  await page.goto("/admin/clasificacion?categoria=Senior");
  const fila = page.getByRole("button", { name: /^Ver estadísticas de / }).first();
  await fila.waitFor({ timeout: 20000 }).catch(() => {});
  test.skip((await fila.count()) === 0, "Sin clasificación en los datos reales");
  await fila.tap();
  // Espera el cambio de URL por evento: sondear la página mientras WebKit captura la hoja puede
  // cerrar el proceso del navegador en Windows.
  await Promise.all([
    page.waitForURL(/\/admin\/equipo\?id=/),
    page.getByRole("link", { name: "Ver la ficha completa" }).tap(),
  ]);
  await page.getByRole("heading", { level: 1, name: "Ficha de equipo" }).waitFor();
  const ficha = page.getByRole("article", { name: /^Ficha de / });
  await ficha.getByRole("region", { name: "Club" }).waitFor();
  await sinDeslizar(page);
});

test("fichas: de la plantilla a la ficha completa de un jugador", async ({ page }) => {
  await page.goto("/admin/jugadores?categoria=Senior");
  const nombre = page.getByRole("button", { name: /^Ver ficha de / }).first();
  await nombre.waitFor({ timeout: 20000 }).catch(() => {});
  test.skip((await nombre.count()) === 0, "Sin jugadores en los datos reales");
  await nombre.tap();
  await page.getByRole("link", { name: "Ver la ficha completa" }).tap();
  await expect(page).toHaveURL(/\/admin\/jugador\?id=/);
  const ficha = page.getByRole("article", { name: /^Ficha de / });
  await expect(ficha.getByRole("region", { name: "En la federación" })).toBeVisible();
  await sinDeslizar(page);
});

test("fichas: el archivo de temporadas pasadas está en Más → Club", async ({ page }) => {
  await page.goto("/admin/inicio");
  const liga = page
    .getByRole("navigation", { name: "Accesos rápidos" })
    .getByRole("button", { name: "Liga", exact: true });
  await liga.tap();
  await expect(page).toHaveURL(/\/admin\/partidos/);
  const subnav = page.getByRole("navigation", { name: "Liga", exact: true });
  await expect(subnav.getByRole("link", { name: /Archivo/ })).toHaveCount(0);
  await page.getByRole("navigation", { name: "Accesos rápidos" })
    .getByRole("button", { name: "Más", exact: true }).tap();
  const archivo = page.getByRole("dialog", { name: "Más" })
    .getByRole("region", { name: "Club", exact: true })
    .getByRole("link", { name: "Archivo de temporadas", exact: true });
  await archivo.tap();
  await expect(page).toHaveURL(/\/admin\/archivo/);
  await expect(page.getByRole("heading", { level: 1, name: "Archivo de temporadas" })).toBeVisible();
  await sinDeslizar(page);
});
