import { expect, test } from "@playwright/test";

for (const width of [390, 1280]) {
  test(`El selector conserva el tema y vuelve a seguir el sistema a ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await page.goto("/admin/inicio");
    const cabecera = page
      .locator("header")
      .filter({ has: page.getByRole("heading", { level: 1 }) });
    const abrirMas = page.getByRole("button", { name: "Más", exact: true });
    await expect(cabecera).toHaveCSS("background-color", "rgb(24, 24, 27)");
    if (width === 390) await abrirMas.click();
    const tema = page.getByRole("group", { name: "Tema", exact: true });
    await expect(tema.getByRole("radio", { name: "Sistema" })).toBeChecked();
    await tema.getByRole("radio", { name: "Claro" }).check();
    await expect(cabecera).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#f4f4f5");
    expect(await page.evaluate(() => localStorage.getItem("santiso-tema"))).toBe("claro");
    await page.reload();
    await expect(cabecera).toHaveCSS("background-color", "rgb(255, 255, 255)");
    if (width === 390) await abrirMas.click();
    await expect(tema.getByRole("radio", { name: "Claro" })).toBeChecked();
    const claro = tema.getByRole("radio", { name: "Claro" });
    await claro.focus();
    await claro.press("ArrowRight");
    await expect(tema.getByRole("radio", { name: "Oscuro" })).toBeChecked();
    await page.emulateMedia({ colorScheme: "light" });
    await expect(cabecera).toHaveCSS("background-color", "rgb(24, 24, 27)");
    await tema.getByRole("radio", { name: "Sistema" }).check();
    await expect(cabecera).toHaveCSS("background-color", "rgb(255, 255, 255)");
    expect(await page.evaluate(() => localStorage.getItem("santiso-tema"))).toBeNull();
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#000000");
    await expect(cabecera).toHaveCSS("background-color", "rgb(24, 24, 27)");
  });
}
