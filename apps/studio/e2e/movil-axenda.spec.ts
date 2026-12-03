import { expect, test, type Locator, type Page } from "@playwright/test";
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXioAAAAASUVORK5CYII=",
  "base64",
);

/** Próximos con los partidos a mano: sin depender de lo que haya esta semana en la base real. */
async function abrirConRivales(page: Page, rivales: string[]) {
  await page.goto("/admin/carteles?plantilla=proximos");
  await expect(page.getByRole("region", { name: "Carrusel Axenda" })).toBeVisible({
    timeout: 20000,
  });
  await page.waitForLoadState("networkidle");
  // WebKit para Windows pinta por software los filtros de los carteles: con tres láminas enteras
  // cada fotograma tarda más de 150 ms y Playwright no llega a ver quietos los botones. Sin
  // filtros en la vista previa se prueba lo mismo (en un móvil de verdad los pinta la GPU).
  await page.addStyleTag({ content: "[data-vista-cartel] * { filter: none !important; }" });
  // Se parte de la lista vacía de «Limpiar datos» (dos huecos) y se rellenan los que hagan falta.
  await page.locator("summary").filter({ hasText: "Más opciones" }).tap();
  await page.getByRole("button", { name: "Limpiar datos", exact: true }).tap();
  const tarjetas = page.locator("[data-partido-plegado] > summary");
  for (const [i, rival] of rivales.entries()) {
    if (i >= 2) await page.getByRole("button", { name: "Añadir partido", exact: true }).tap();
    await tarjetas.nth(i).tap();
    await page.getByLabel(`Rival del partido ${i + 1}`, { exact: true }).fill(rival);
  }
  return tarjetas;
}

/** Toca en el centro de la pantalla: la barra fija de abajo no cuenta para Playwright. */
async function tocar(control: Locator) {
  await control.evaluate((n) => n.scrollIntoView({ block: "center" }));
  await control.tap();
}

/** Simula la hoja de compartir: apunta qué archivos llegan y con qué campos. */
async function simularCompartir(page: Page) {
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
}
const compartido = (page: Page) =>
  page.evaluate(() => (window as unknown as { axendaCompartida: unknown }).axendaCompartida);

test("Próximos: recupera la previa después de un fallo de transporte", async ({ page }) => {
  // Los partidos de la semana se cargan solos al abrir: la primera previa que pide falla.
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
  await page.goto("/admin/carteles?plantilla=proximos");
  const carrusel = page.getByRole("region", { name: "Carrusel Axenda" });
  await expect(carrusel).toBeVisible({ timeout: 20000 });
  await page.waitForLoadState("networkidle");
  // Corre contra los datos reales: sin partidos del Santiso esta semana no hay previa que pedir.
  test.skip(fallar, "Sin partidos de la federación esta semana: no se pide ninguna previa.");
  await expect(
    carrusel.getByRole("alert").filter({ hasText: "No se pudo cargar la previa" }),
  ).toBeVisible();
  await expect(carrusel.getByRole("button", { name: "Preparar carrusel Axenda" })).toBeDisabled();
  await carrusel.getByRole("button", { name: "Reintentar previa", exact: true }).tap();
  await expect(carrusel.getByRole("button", { name: "Preparar carrusel Axenda" })).toBeEnabled({
    timeout: 60000,
  });
  await expect(page.getByRole("button", { name: "Reintentar previa", exact: true })).toBeHidden();
});

for (const ancho of [360, 390]) {
  test(`Axenda: prepara el carrusel en historia, lo comparte entero o una imagen suelta a ${ancho}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: ancho, height: 844 });
    await simularCompartir(page);
    const peticiones: { plantilla: string; formato?: string; datos: { partidos?: unknown[] } }[] =
      [];
    await page.route("**/api/carteles/png", async (ruta) => {
      peticiones.push(ruta.request().postDataJSON());
      await ruta.fulfill({ status: 200, contentType: "image/png", body: PNG });
    });
    const tarjetas = await abrirConRivales(page, [
      "C.D. Compañía de María",
      "A.C.U.D. Camporrapado",
    ]);
    // El formato está arriba, a la vista, sin abrir nada.
    const historia = page.getByRole("button", { name: "Historia 9:16", exact: true });
    expect((await historia.boundingBox())!.y).toBeLessThan(400);
    await historia.tap();
    await expect(historia).toHaveAttribute("aria-pressed", "true");
    const carrusel = page.getByRole("region", { name: "Carrusel Axenda" });
    await expect(carrusel.locator("[data-lamina]")).toHaveCount(3);
    await tocar(carrusel.getByRole("button", { name: "Preparar carrusel Axenda", exact: true }));
    const compartirCarrusel = carrusel.getByRole("button", { name: "Compartir carrusel" });
    await expect(compartirCarrusel).toBeEnabled();
    expect(peticiones.map((p) => p.plantilla)).toEqual(["proximos", "partido", "partido"]);
    expect(peticiones.every((p) => p.formato === "historia")).toBe(true);
    // El aviso «Carrusel listo…» queda encima del final de la página: se cierra antes de seguir,
    // si no se ha ido ya solo.
    await page
      .getByRole("button", { name: "Cerrar aviso" })
      .tap({ timeout: 3000 })
      .catch(() => undefined);
    await expect(page.getByRole("button", { name: "Cerrar aviso" })).toHaveCount(0);

    // El texto se copia aparte: compartir lleva solo los archivos (iPhone «Guardar N imágenes»).
    const caption = page.getByRole("textbox", { name: "Texto para Instagram", exact: true });
    const opcionesTexto = page.locator("summary").filter({ hasText: "Texto para Instagram" });
    await tocar(opcionesTexto);
    await caption.fill("Axenda editada 💛🖤");
    await tocar(compartirCarrusel);
    expect(await compartido(page)).toEqual({
      nombres: ["axenda-1.png", "axenda-2.png", "axenda-3.png"],
      campos: ["files"],
    });

    // Una imagen suelta: la del partido que se está viendo (la historia del día de partido).
    const suelta = carrusel.getByRole("group", { name: "Imagen suelta" });
    await tocar(carrusel.getByRole("button", { name: /^Ver la imagen 3:/ }));
    await expect(carrusel.locator("[data-lamina='2']")).toBeInViewport({ ratio: 0.9 });
    await expect(suelta).toContainText("3 de 3");
    await expect(suelta).toContainText("A.C.U.D. Camporrapado");
    await tocar(suelta.getByRole("button", { name: "Compartir esta imagen" }));
    expect(await compartido(page)).toEqual({ nombres: ["axenda-3.png"], campos: ["files"] });
    // Deslizar con el dedo también cambia de imagen.
    await carrusel
      .getByRole("group", { name: "Vista previa del carrusel" })
      .evaluate((n) => n.scrollTo({ left: n.clientWidth, behavior: "instant" }));
    await expect(suelta).toContainText("2 de 3");
    expect(peticiones).toHaveLength(3);

    await page.evaluate(() => {
      Object.defineProperty(navigator, "canShare", { value: () => false, configurable: true });
    });
    // WebKit puede notificar las descargas en otro orden.
    const descargas: string[] = [];
    page.on("download", (descarga) => descargas.push(descarga.suggestedFilename()));
    await tocar(carrusel.getByRole("button", { name: "Descargar carrusel" }));
    await expect
      .poll(() => [...descargas].sort())
      .toEqual(["axenda-1.png", "axenda-2.png", "axenda-3.png"]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      ancho,
    );
    const altos = await page
      .locator("main button:visible, main select:visible")
      .evaluateAll((ns) => ns.map((n) => n.getBoundingClientRect().height));
    expect(Math.round(Math.min(...altos))).toBeGreaterThanOrEqual(44);

    // Con datos nuevos, lo preparado ya no vale: ni el carrusel ni la imagen suelta.
    await tarjetas.nth(0).tap();
    await page.getByLabel("Rival del partido 1").fill("Outro rival");
    await expect(carrusel.getByRole("button", { name: "Compartir carrusel" })).toBeDisabled();
    await expect(suelta.getByRole("button", { name: "Compartir esta imagen" })).toBeDisabled();
    const vista = carrusel.locator("[data-vista-cartel] [data-cartel]").first();
    await vista.scrollIntoViewIfNeeded();
    await expect(vista).toBeVisible();
    const medidas = await vista.evaluate((n) => ({
      w: parseFloat(getComputedStyle(n).width),
      h: parseFloat(getComputedStyle(n).height),
    }));
    expect(medidas).toEqual({ w: 1080, h: 1920 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      ancho,
    );
  });
}

test("Axenda: una semana con 0, 1, 2 y 4 encuentros", async ({ page }) => {
  test.setTimeout(120000);
  await page.route("**/api/carteles/png", (ruta) =>
    ruta.fulfill({ status: 200, contentType: "image/png", body: PNG }),
  );
  await abrirConRivales(page, []);
  const carrusel = page.getByRole("region", { name: "Carrusel Axenda" });
  // 0: solo la portada vacía y nada que preparar.
  await expect(carrusel.locator("[data-lamina]")).toHaveCount(1);
  await expect(carrusel).toContainText("Sin partidos con rival");
  await expect(carrusel.getByRole("button", { name: "Preparar carrusel Axenda" })).toBeDisabled();
  await expect(carrusel.getByRole("group", { name: "Imagen suelta" })).toHaveCount(0);
  const rivales = ["Rival un", "Rival dous", "Rival tres", "Rival catro"];
  const tarjetas = page.locator("[data-partido-plegado] > summary");
  for (const [n, esperadas] of [
    [1, 2],
    [2, 3],
    [4, 5],
  ] as const) {
    for (let i = 0; i < n; i++) {
      if ((await tarjetas.count()) <= i)
        await page.getByRole("button", { name: "Añadir partido", exact: true }).tap();
      const campo = page.getByLabel(`Rival del partido ${i + 1}`, { exact: true });
      // Las tarjetas son un acordeón con animación. Tocar alterna: solo se toca si el <details>
      // está cerrado (no si el campo aún no se ve), o un reintento lento lo volvería a cerrar.
      const tarjeta = page.locator("[data-partido-plegado]").nth(i);
      await expect(async () => {
        if (!(await tarjeta.evaluate((d) => (d as HTMLDetailsElement).open)))
          await tarjetas.nth(i).tap({ timeout: 3000 });
        await expect(tarjeta).toHaveJSProperty("open", true, { timeout: 2000 });
      }).toPass({ timeout: 15000 });
      await expect(campo).toBeVisible();
      await campo.fill(rivales[i]!);
    }
    await expect(carrusel.locator("[data-lamina]"), `${n} encuentros`).toHaveCount(esperadas);
    await expect(carrusel.locator("[data-vista-cartel] [data-cartel]")).toHaveCount(esperadas);
    await expect(
      carrusel.locator("[data-lamina='0'] [data-axenda-partido]"),
      `${n} bandas en la portada`,
    ).toHaveCount(n);
    await expect(carrusel.getByRole("button", { name: "Preparar carrusel Axenda" })).toBeEnabled();
  }
  // Sin hora ni campo, el partido se marca «por confirmar» en la lista y en la lámina.
  await expect(tarjetas.nth(3)).toContainText("Por confirmar");
  await expect(carrusel.locator("[data-lamina='4'] [data-cartel]")).toContainText(
    "Campo por confirmar",
  );
});

test("Axenda: quitar y reordenar partidos cambia la portada y las láminas", async ({ page }) => {
  const tarjetas = await abrirConRivales(page, [
    "Primeiro rival",
    "Segundo rival",
    "Terceiro rival",
  ]);
  const carrusel = page.getByRole("region", { name: "Carrusel Axenda" });
  const orden = () =>
    carrusel
      .locator("[data-lamina]:not([data-lamina='0'])")
      .evaluateAll((ns) => ns.map((n) => n.getAttribute("aria-label")?.split(" · ").at(-1)));
  await expect.poll(orden).toEqual(["Primeiro rival", "Segundo rival", "Terceiro rival"]);
  // El tercero sube un puesto y queda abierto: el que se movió sigue a la vista.
  const subir = page.getByRole("button", { name: "Subir el partido 3", exact: true });
  // La tercera queda abierta tras escribir su rival: tocarla otra vez la cerraría.
  if (!(await subir.isVisible())) await tarjetas.nth(2).tap();
  await subir.tap();
  await expect.poll(orden).toEqual(["Primeiro rival", "Terceiro rival", "Segundo rival"]);
  await expect(page.getByLabel("Rival del partido 2", { exact: true })).toHaveValue(
    "Terceiro rival",
  );
  await expect(page.getByLabel("Rival del partido 2", { exact: true })).toBeVisible();
  // Se puede quitar cualquiera, también el primero.
  await tarjetas.nth(0).tap();
  await page.getByRole("button", { name: "Quitar partido 1", exact: true }).tap();
  await expect.poll(orden).toEqual(["Terceiro rival", "Segundo rival"]);
  await expect(carrusel.locator("[data-lamina='0'] [data-axenda-partido]")).toHaveCount(2);
});
