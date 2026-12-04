import { expect, test } from "@playwright/test";

// Cabecera translúcida del estilo G: el fondo de cada tema al 92 %.
const OSCURA = "rgba(8, 9, 10, 0.92)";
const CLARA = "rgba(247, 247, 248, 0.92)";

for (const width of [390, 1280]) {
  test(`El selector conserva el tema y vuelve a seguir el sistema a ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await page.goto("/admin/inicio");
    const cabecera = page
      .locator("header")
      .filter({ has: page.getByRole("heading", { level: 1 }) });
    const abrirMas = page.getByRole("button", { name: "Más", exact: true });
    await expect(cabecera).toHaveCSS("background-color", OSCURA);
    if (width === 390) await abrirMas.click();
    const tema = page.getByRole("group", { name: "Tema", exact: true });
    await expect(tema.getByRole("radio", { name: "Sistema" })).toBeChecked();
    await tema.getByRole("radio", { name: "Claro" }).check();
    await expect(cabecera).toHaveCSS("background-color", CLARA);
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#f4f4f5");
    expect(await page.evaluate(() => localStorage.getItem("santiso-tema"))).toBe("claro");
    await page.reload();
    await expect(cabecera).toHaveCSS("background-color", CLARA);
    if (width === 390) await abrirMas.click();
    await expect(tema.getByRole("radio", { name: "Claro" })).toBeChecked();
    const claro = tema.getByRole("radio", { name: "Claro" });
    await claro.focus();
    await claro.press("ArrowRight");
    await expect(tema.getByRole("radio", { name: "Oscuro" })).toBeChecked();
    await page.emulateMedia({ colorScheme: "light" });
    await expect(cabecera).toHaveCSS("background-color", OSCURA);
    await tema.getByRole("radio", { name: "Sistema" }).check();
    await expect(cabecera).toHaveCSS("background-color", CLARA);
    expect(await page.evaluate(() => localStorage.getItem("santiso-tema"))).toBeNull();
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#000000");
    await expect(cabecera).toHaveCSS("background-color", OSCURA);
  });
}
