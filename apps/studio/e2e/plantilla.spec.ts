import { expect, test } from "@playwright/test";
import { vigilarSalidasAInternet } from "./red";

/**
 * Plantilla de la temporada activa, contra la base de datos real. **Solo lectura**: abre diálogos y los
 * cancela, para no tocar la temporada de verdad del usuario. Las escrituras se prueban en
 * `plantilla-escritura.spec.ts`, sobre una carpeta de datos temporal.
 */
test("la plantilla de la temporada activa se lista y se filtra sin tocar nada", async ({
  page,
}) => {
  const errores: string[] = [];
  const externas = vigilarSalidasAInternet(page);
  page.on("pageerror", (error) => errores.push(error.message));

  await page.goto("/admin/jugadores?categoria=Senior");
  const tabla = page.getByRole("table", { name: /^Plantilla Senior/ });
  await expect(tabla).toBeVisible({ timeout: 20000 });
  expect(await tabla.getByRole("row").count()).toBeGreaterThan(1);

  // El buscador filtra sin tocar nada y el contador lo dice.
  const contador = page.getByRole("status").filter({ hasText: "jugadores" });
  const total = await contador.textContent();
  await page.getByLabel("Buscar", { exact: true }).fill("zzzz-nadie");
  await expect(page.getByText("Ningún jugador coincide con la búsqueda.")).toBeVisible();
  await page.getByRole("button", { name: "Quitar filtros" }).click();
  await expect(contador).toHaveText(total ?? "");

  // El club no tiene equipo femenino: la categoría no se ofrece.
  await expect(page.getByRole("button", { name: "Femenino", exact: true })).toHaveCount(0);

  expect(errores).toEqual([]);
  expect(externas).toEqual([]);
});

test("cerrar el editor con cambios pide descartarlos", async ({ page }) => {
  await page.goto("/admin/jugadores?categoria=Senior");
  await expect(page.getByRole("link", { name: /^Ver ficha de / }).first()).toBeVisible({
    timeout: 20000,
  });
  await page
    .getByRole("link", { name: /^Ver ficha de / })
    .first()
    .click();

  await page.getByRole("button",{name:"Editar",exact:true}).click();
  const editor = page.getByRole("dialog", { name: /^Editar a / });
  await expect(editor).toBeVisible();
  const apodo = editor.getByLabel("Apodo", { exact: true });
  await apodo.fill("Borrador de prueba");

  // Se rechaza el descarte: el editor sigue abierto y conserva lo escrito.
  const confirmar = page.getByRole("dialog", { name: "Confirmar acción" });
  await editor.getByRole("button", { name: "Cancelar" }).click();
  await confirmar.getByRole("button", { name: "Cancelar" }).click();
  await expect(confirmar).toBeHidden();
  await expect(editor).toBeVisible();
  await expect(apodo).toHaveValue("Borrador de prueba");

  // Se acepta: se cierra sin guardar.
  await editor.getByRole("button", { name: "Cancelar" }).click();
  await confirmar.getByRole("button", { name: "Confirmar" }).click();
  await expect(editor).toBeHidden();
});

for (const ancho of [360, 1280]) {
  test(`listado y editor de plantilla caben a ${ancho}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: ancho, height: 900 });
    await page.goto("/admin/jugadores?categoria=Senior");
    await expect(page.getByRole("link", { name: /^Ver ficha de / }).first()).toBeVisible({
      timeout: 20000,
    });
    await expect(page.getByRole("table")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      ancho,
    );
    await page
      .getByRole("link", { name: /^Ver ficha de / })
      .first()
      .click();
    await page.getByRole("button",{name:"Editar",exact:true}).click();
  const editor = page.getByRole("dialog", { name: /^Editar a / });
    await expect(editor).toBeVisible();
    await editor.evaluate(async el=>{await Promise.allSettled(el.getAnimations({subtree:true}).map(a=>a.finished));});
    expect(await editor.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: testInfo.outputPath(`plantilla-${ancho}.png`), fullPage: true });
    await editor.getByRole("button", { name: "Cancelar" }).click();
  });
}
