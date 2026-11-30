import { expect, test } from "@playwright/test";

for (const width of [390, 1280]) {
  test(`Más conserva el tema y vuelve a seguir el sistema a ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await page.goto("/admin/inicio");
    const cabecera = page
      .locator("header")
      .filter({ has: page.getByRole("heading", { level: 1 }) });
    const abrirMas = page.getByRole("button", { name: "Más", exact: true });
    await expect(cabecera).toHaveCSS("background-color", "rgb(24, 24, 27)");
    await abrirMas.click();
    const tema = page.getByRole("group", { name: "Tema", exact: true });
    await expect(tema.getByRole("radio", { name: "Sistema" })).toBeChecked();
    await tema.getByRole("radio", { name: "Claro" }).check();
    await expect(cabecera).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await page.reload();
    await expect(cabecera).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await abrirMas.click();
    await expect(tema.getByRole("radio", { name: "Claro" })).toBeChecked();
    await tema.getByRole("radio", { name: "Oscuro" }).check();
    await page.emulateMedia({ colorScheme: "light" });
    await expect(cabecera).toHaveCSS("background-color", "rgb(24, 24, 27)");
    await tema.getByRole("radio", { name: "Sistema" }).check();
    await expect(cabecera).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(cabecera).toHaveCSS("background-color", "rgb(24, 24, 27)");
  });
}
