import { expect, test } from "@playwright/test";

for (const pantalla of ["convocatoria", "alineacion"] as const) {
  test(`${pantalla}: capacidad explica dos láminas sin escribir en datos reales`, async ({
    page,
  }) => {
    const nombre = pantalla === "convocatoria" ? "Convocatoria" : "Once inicial";
    await page.goto("/admin/" + pantalla);
    // Desde el lote 4 (03/12/2026) el cartel no se guarda: se pinta en vivo y se prepara el PNG.
    const vista = page
      .getByRole("region", { name: `${nombre}: cartel` })
      .getByRole("region", { name: `Vista previa: ${nombre}` });
    await expect(vista).toBeVisible({ timeout: 30000 });
    // Corre contra los datos reales: si ahora mismo no hay nada que compartir (sin guardar, sin
    // convocados o sin titulares), no es un fallo de la pantalla. Lo decide quien la usa.
    await page.waitForLoadState("networkidle");
    const bloqueo = ((await vista.getByRole("status").textContent()) ?? "").trim();
    test.skip(bloqueo.length > 0, `Sin datos guardados para el cartel: ${bloqueo}`);
    const escrituras: string[] = [];
    // Barrera adicional: ni siquiera una regresión puede ejecutar una acción de servidor.
    await page.route("**/*", async (ruta) => {
      if (ruta.request().headers()["next-action"]) {
        escrituras.push(ruta.request().url());
        await ruta.abort();
      } else await ruta.fallback();
    });
    await page.route("**/api/carteles/png", (ruta) =>
      ruta.fulfill({
        status: 422,
        contentType: "application/json",
        body: JSON.stringify({
          error: "El contenido no cabe con letra legible. Reduce datos o prepara dos láminas.",
        }),
      }),
    );
    await vista.scrollIntoViewIfNeeded();
    // En el PC se pulsa «Preparar»; en el móvil el PNG se prepara solo al quedar a la vista.
    await vista
      .getByRole("button", { name: "Preparar", exact: true })
      .click({ timeout: 3000 })
      .catch(() => undefined);
    await expect(vista.getByRole("alert")).toHaveText(
      "El contenido no cabe con letra legible. Reduce datos o prepara dos láminas. La vista previa sigue disponible.",
    );
    await expect(vista.getByRole("button", { name: "Reintentar preparación" })).toBeEnabled();
    await expect(vista.getByRole("button", { name: "Compartir", exact: true })).toBeDisabled();
    expect(escrituras).toEqual([]);
  });
}
for (const ancho of [360, 390]) {
  test(`alineación: el campo va sin foto de fondo y cabe a ${ancho}px`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 844 });
    await page.goto("/admin/alineacion");
    await expect(
      page.getByRole("region", { name: "Once inicial: cartel" }),
    ).toBeVisible({
      timeout: 30000,
    });
    // Desde el 15/11/2026 el once se dibuja en el campo con la camiseta del club: sin fotos.
    await expect(page.locator("details").filter({ hasText: "Foto de campo" })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      ancho,
    );
  });
  test(`convocatoria: hora y lugar de quedada editables sin desplegar a ${ancho}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: ancho, height: 844 });
    await page.goto("/admin/convocatoria");
    const hora = page.getByLabel("Hora de quedada", { exact: true });
    const lugar = page.getByLabel("Lugar de quedada", { exact: true });
    await expect(hora).toBeVisible({ timeout: 30000 });
    await expect(lugar).toBeVisible();
    await hora.fill("16:00");
    await lugar.fill("Entrada do campo");
    await expect(hora).toHaveValue("16:00");
    await expect(lugar).toHaveValue("Entrada do campo");
    expect(Math.round((await hora.boundingBox())!.height)).toBeGreaterThanOrEqual(44);
    // Desde 16 px el iPhone no amplía la página al escribir.
    expect(
      parseFloat(await hora.evaluate((n) => getComputedStyle(n).fontSize)),
    ).toBeGreaterThanOrEqual(16);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      ancho,
    );
    // Solo edición del borrador: no Guardar, Generar cartel ni Pasar al once inicial.
  });
}
