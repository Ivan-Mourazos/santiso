import { expect, test } from "@playwright/test";

for (const caso of [
  { codigo: "8001", club: "Escudo Escritorio Ficticio", width: 1280, height: 720 },
  { codigo: "8002", club: "Escudo Móvil Ficticio", width: 360, height: 780 },
]) {
  test(`acepta el escudo del club con ${caso.width} px`, async ({ page }) => {
    await page.setViewportSize({ width: caso.width, height: caso.height });
    await page.goto(`/admin/equipo?id=escudo-${caso.codigo}-Senior`);
    await expect(page.getByText("Escudo pendiente de revisión en Federación")).toBeVisible();
    await page.getByRole("link", { name: "Escudo pendiente de revisión en Federación" }).click();
    const seccion = page.getByRole("region", { name: "Escudos para revisar" });
    const club = seccion.getByRole("article", { name: caso.club });
    await expect(club).toContainText("(Senior)");
    await expect(club).toContainText("(Veteranos)");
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
    await club.getByRole("button", { name: "Aceptar", exact: true }).click();
    await expect(club).toHaveCount(0);

    for (const categoria of ["Senior", "Veteranos"]) {
      await page.goto(`/admin/equipo?id=escudo-${caso.codigo}-${categoria}`);
      const ficha = page.getByRole("article", { name: `Ficha de ${caso.club}` });
      await expect(ficha.locator("header img")).toHaveAttribute(
        "src",
        "/media/escudos/revision-e2e.webp",
      );
      await expect(ficha.getByText("Escudo pendiente de revisión en Federación")).toHaveCount(0);
    }
  });
}
