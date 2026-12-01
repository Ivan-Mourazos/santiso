import { expect, test } from "@playwright/test";
import { vigilarSalidasAInternet } from "./red";

const SECCIONES_CON_IMAGEN = [
  ["Equipos", "/admin/equipos"],
  ["Plantilla", "/admin/jugadores"],
  ["Patrocinadores y logos", "/admin/patrocinadores"],
] as const;

for (const [seccion, ruta] of SECCIONES_CON_IMAGEN) {
  test(`${seccion} carga sin errores y sirve sus imágenes desde /media`, async ({ page }) => {
    const errores: string[] = [];
    const rotas: string[] = [];
    page.on("pageerror", (error) => errores.push(error.message));
    page.on("response", (respuesta) => {
      const url = respuesta.url();
      if (url.includes("/media/") && !respuesta.ok()) rotas.push(`${respuesta.status()} ${url}`);
    });

    await page.goto(ruta);
    await expect(page.getByRole("table").first()).toBeVisible();
    await page.waitForLoadState("networkidle");

    expect(errores).toEqual([]);
    expect(rotas).toEqual([]);
  });
}

test("las secciones migradas no salen a internet", async ({ page }) => {
  const externas = vigilarSalidasAInternet(page);

  for (const [, ruta] of SECCIONES_CON_IMAGEN) {
    await page.goto(ruta);
    await expect(page.getByRole("table").first()).toBeVisible();
    await page.waitForLoadState("networkidle");
  }
  expect(externas).toEqual([]);
});
