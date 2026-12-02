import { expect, test } from "@playwright/test";
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXioAAAAASUVORK5CYII=",
  "base64",
);
test("Partido: recupera la previa después de un fallo de transporte", async ({ page }) => {
  // El próximo partido se carga solo al abrir: la primera previa que pide falla.
  let fallar = true;
  await page.route("**/admin/carteles*", async (ruta) => {
    if (
      fallar &&
      ruta.request().headers()["next-action"] &&
      ruta.request().postData()?.startsWith("[[")
    ) {
      fallar = false;
      await ruta.abort("failed");
    } else await ruta.continue();
  });
  await page.goto("/admin/carteles?plantilla=partido");
  await expect(page.getByRole("region", { name: "Partido del cartel" })).toBeVisible({
    timeout: 20000,
  });
  await page.locator("[data-vista-cartel]").scrollIntoViewIfNeeded();
  await expect(
    page.getByRole("alert").filter({ hasText: "No se pudo cargar la previa" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Reintentar previa", exact: true }).tap();
  // Con el partido cargado, el cartel se guarda con él: con la previa ya leída, se puede generar.
  // No se pulsa: guardaría en la base real.
  const panel = page.getByRole("region", { name: "Cartel de partido: carteles guardados" });
  await expect(
    panel.getByRole("button", { name: /^(Generar cartel|Actualizar cartel|Volver a generar)$/ }),
  ).toBeEnabled({ timeout: 60000 });
  await expect(page.getByRole("button", { name: "Reintentar previa", exact: true })).toBeHidden();
});
for (const ancho of [360, 390]) {
  test(`Axenda: prepara tres PNG, comparte juntos y permite descargar a ${ancho}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: ancho, height: 844 });
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "canShare", { value: () => true, configurable: true });
      Object.defineProperty(navigator, "share", {
        value: async (datos: ShareData) => {
          (window as unknown as { axendaCompartida: unknown }).axendaCompartida = {
            nombres: datos.files?.map((f) => f.name),
            campos: Object.keys(datos),
          };
        },
        configurable: true,
      });
    });
    const peticiones: { plantilla: string; formato?: string; datos: { partidos?: unknown[] } }[] =
      [];
    await page.route("**/api/carteles/png", async (ruta) => {
      peticiones.push(ruta.request().postDataJSON());
      await ruta.fulfill({ status: 200, contentType: "image/png", body: PNG });
    });
    await page.goto("/admin/carteles?plantilla=proximos");
    const tarjetas = page.locator("[data-partido-plegado] > summary");
    await tarjetas.nth(0).tap();
    await expect(page.getByLabel("Rival del partido 1")).toBeVisible();
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Rival del partido 1").fill("C.D. Compañía de María");
    await tarjetas.nth(1).tap();
    await expect(page.getByLabel("Rival del partido 1")).toBeHidden();
    await page.getByLabel("Rival del partido 2").fill("A.C.U.D. Camporrapado");
    await page.locator("summary").filter({ hasText: "Más opciones" }).tap();
    await page.getByLabel("Formato de cartel").selectOption("historia");
    await page.getByRole("button", { name: "Preparar carrusel Axenda", exact: true }).tap();
    await expect(
      page
        .getByRole("region", { name: "Carrusel Axenda" })
        .getByRole("button", { name: "Compartir", exact: true }),
    ).toBeEnabled();
    // Las tres últimas son las láminas del carrusel. Antes puede haber otra: con la vista previa
    // a la vista, el móvil prepara solo el PNG suelto del cartel.
    const carrusel = peticiones.slice(-3);
    expect(carrusel.map((p) => p.plantilla)).toEqual(["proximos", "partido", "partido"]);
    expect(carrusel.every((p) => p.formato === "historia")).toBe(true);
    const caption = page.getByRole("textbox", { name: "Texto para Instagram", exact: true });
    const opcionesTexto = page.locator("summary").filter({ hasText: "Texto para Instagram" });
    // El aviso «Carrusel listo…» queda encima del final de la página: se cierra antes de seguir.
    await page.getByRole("button", { name: "Cerrar aviso" }).tap();
    // Desplaza la opción al centro: las barras fijas no cuentan para scrollIntoViewIfNeeded.
    await opcionesTexto.evaluate((n) => n.scrollIntoView({ block: "center" }));
    await opcionesTexto.tap();
    await caption.fill("Axenda editada 💛🖤");
    await page
      .getByRole("region", { name: "Carrusel Axenda" })
      .getByRole("button", { name: "Compartir", exact: true })
      .tap();
    expect(
      await page.evaluate(
        () => (window as unknown as { axendaCompartida: unknown }).axendaCompartida,
      ),
    ).toEqual({
      nombres: ["axenda-1.png", "axenda-2.png", "axenda-3.png"],
      campos: ["files"],
    });
    await page.evaluate(() => {
      Object.defineProperty(navigator, "canShare", { value: () => false, configurable: true });
    });
    // WebKit puede notificar las descargas en otro orden.
    const descargas: string[] = [];
    page.on("download", (descarga) => descargas.push(descarga.suggestedFilename()));
    await page
      .getByRole("region", { name: "Carrusel Axenda" })
      .getByRole("button", { name: "Descargar", exact: true })
      .tap();
    await expect.poll(() => [...descargas].sort()).toEqual([
      "axenda-1.png",
      "axenda-2.png",
      "axenda-3.png",
    ]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      ancho,
    );
    const altos = await page
      .locator("main button:visible, main select:visible")
      .evaluateAll((ns) => ns.map((n) => n.getBoundingClientRect().height));
    expect(Math.round(Math.min(...altos))).toBeGreaterThanOrEqual(44);
    await tarjetas.nth(0).tap();
    await page.getByLabel("Rival del partido 1").fill("Outro rival");
    await expect(
      page
        .getByRole("region", { name: "Carrusel Axenda" })
        .getByRole("button", { name: "Compartir", exact: true }),
    ).toBeDisabled();
    await page.locator("[data-vista-cartel]").scrollIntoViewIfNeeded();
    await expect(page.locator("[data-vista-cartel] [data-cartel]")).toBeVisible();
    const medidas = await page.locator("[data-vista-cartel] [data-cartel]").evaluate((n) => ({
      w: parseFloat(getComputedStyle(n).width),
      h: parseFloat(getComputedStyle(n).height),
    }));
    expect(medidas).toEqual({ w: 1080, h: 1920 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      ancho,
    );
  });
}
