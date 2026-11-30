import { expect, test, type Page } from "@playwright/test";
import path from "node:path";

async function captura(page: Page, nombre: string) {
  const carpeta = process.env.SANTISO_CAPTURAS_ESCUDOS;
  if (!carpeta) return;
  await expect
    .poll(() =>
      page.locator("img:visible").evaluateAll((imagenes) =>
        imagenes.every((imagen) => imagen instanceof HTMLImageElement && imagen.naturalWidth > 0),
      ),
    )
    .toBe(true);
  await page.screenshot({ path: path.join(carpeta, nombre), animations: "disabled" });
}

test("abre Escudos desde Federación y desde el menú y recorre las propuestas", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin/federacion");
  const acceso = page.getByRole("link", { name: "Escudos · 3 por decidir" });
  await expect(acceso).toBeVisible();
  await captura(page, "a-federacion.png");
  await acceso.click();
  await expect(page).toHaveURL(/\/admin\/escudos/);
  const lista = page.getByRole("region", { name: "Escudos para revisar" });
  await expect(lista.getByText("Por decidir (3)")).toBeVisible();
  const escritorio = lista.getByRole("button", {
    name: "Comparar escudos de Escudo Escritorio Ficticio",
  });
  await expect(escritorio).toBeVisible();
  await captura(page, "b-escudos.png");
  await escritorio.getByRole("img", { name: "Escudo original" }).click();
  const comparacion = lista.locator("[data-comparacion-escudo]");
  await expect(comparacion).toHaveCount(1);
  await expect(comparacion).toHaveAccessibleName("Escudo Escritorio Ficticio");
  await expect(comparacion.getByText("Federación (original)", { exact: true })).toBeVisible();
  await expect(comparacion.getByText("Propuesto", { exact: true })).toBeVisible();
  await captura(page, "c-comparacion.png");
  await comparacion.getByRole("button", { name: "Siguiente" }).click();
  await expect(comparacion).toHaveCount(1);
  await expect(comparacion).toHaveAccessibleName("Escudo Móvil Ficticio");
  await comparacion.getByRole("button", { name: "Siguiente" }).click();
  await expect(comparacion).toHaveCount(1);
  await expect(comparacion).toHaveAccessibleName("Veteranos Cruces Ficticio");
  await expect(comparacion.getByText("Escudo de S.D. Cruces Ficticio")).toBeVisible();
  await expect(comparacion.getByText("Para: Veteranos Cruces Ficticio")).toBeVisible();
  await captura(page, "d-hermano.png");
  await comparacion.getByRole("button", { name: "Anterior" }).click();
  await comparacion.getByRole("button", { name: "Siguiente" }).click();
  await comparacion.getByRole("button", { name: "Rechazar" }).click();
  await expect(comparacion).toHaveAccessibleName("Escudo Escritorio Ficticio");
  await comparacion.getByRole("button", { name: "Aceptar", exact: true }).focus();
  await page.keyboard.press("Escape");
  await expect(comparacion).toHaveCount(0);
  await expect(escritorio).toBeFocused();

  await page.goto("/admin/federacion");
  await expect(page.getByRole("link", { name: "Escudos · 2 por decidir" })).toBeVisible();
  await page.getByRole("button", { name: "Más", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Más" })
    .getByRole("link", { name: /^Escudos/ })
    .click();
  await expect(page).toHaveURL(/\/admin\/escudos/);
});

for (const caso of [
  { codigo: "8001", club: "Escudo Escritorio Ficticio", width: 1280, height: 720 },
  { codigo: "8002", club: "Escudo Móvil Ficticio", width: 360, height: 780 },
]) {
  test(`acepta el escudo del club con ${caso.width} px`, async ({ page }) => {
    await page.setViewportSize({ width: caso.width, height: caso.height });
    await page.goto(`/admin/equipo?id=escudo-${caso.codigo}-Senior`);
    await expect(page.getByText("Escudo pendiente de revisión en Escudos")).toBeVisible();
    await page.getByRole("link", { name: "Escudo pendiente de revisión en Escudos" }).click();
    const seccion = page.getByRole("region", { name: "Escudos para revisar" });
    const club = seccion.getByRole("article", { name: caso.club });
    await expect(club).toContainText("Pendiente de revisión");
    for (const nombre of ["Escudo original", "Escudo propuesto"]) {
      await expect(club.getByRole("img", { name: nombre })).toBeVisible();
      await expect
        .poll(() =>
          club
            .getByRole("img", { name: nombre })
            .evaluate((img: HTMLImageElement) => img.naturalWidth),
        )
        .toBeGreaterThan(0);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      caso.width,
    );
    const esElUltimo =
      (await seccion.getByText(/^Por decidir/).textContent()) === "Por decidir (1)";
    await club.getByRole("button", { name: /^Comparar escudos/ }).click();
    const comparacion = seccion.locator("[data-comparacion-escudo]");
    await expect(comparacion.getByRole("link", { name: /Subir imagen.*Senior/ })).toBeVisible();
    await expect(comparacion.getByRole("link", { name: /Subir imagen.*Veteranos/ })).toBeVisible();
    await comparacion.getByRole("button", { name: "Aceptar", exact: true }).click();
    if (esElUltimo) await expect(comparacion).toHaveCount(0);
    else await expect(comparacion).not.toHaveAccessibleName(caso.club);

    for (const categoria of ["Senior", "Veteranos"]) {
      await page.goto(`/admin/equipo?id=escudo-${caso.codigo}-${categoria}`);
      const ficha = page.getByRole("article", { name: `Ficha de ${caso.club}` });
      await expect(ficha.locator("header img")).toHaveAttribute(
        "src",
        "/media/escudos/revision-e2e.webp",
      );
      await expect(ficha.getByText("Escudo pendiente de revisión en Escudos")).toHaveCount(0);
    }
  });
}
