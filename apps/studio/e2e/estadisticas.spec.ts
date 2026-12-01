import { expect, test } from "@playwright/test";

for (const [categoria, destino] of [["Senior","jugadores"], ["Veteranos","veteranos"]]) {
  test(`el enlace antiguo de ${categoria} abre su plantilla`, async ({page}) => {
    await page.goto(`/admin/estadisticas?categoria=${categoria}`);
    await expect(page).toHaveURL(new RegExp("/admin/" + destino));
    await expect(page.getByRole("heading",{name:"Plantilla " + categoria}).first()).toBeAttached();
  });
}
