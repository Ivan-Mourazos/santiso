import { expect, test } from "@playwright/test";

test("los partidos se despliegan en su fila y el foco vuelve al cerrar", async ({ page }) => {
  await page.goto("/admin/partidos");
  const filas = page.locator("button[data-id-partido]");
  const primera = filas.nth(0);
  const segunda = filas.nth(1);
  const detalle = page.locator("[data-detalle-partido]");
  await primera.tap();
  await expect(primera).toHaveAttribute("aria-expanded", "true");
  await expect(detalle).toHaveAttribute("id", (await primera.getAttribute("aria-controls"))!);
  await expect(primera.locator("[data-marcador-partido]")).toBeVisible();
  await segunda.tap();
  await expect(primera).toHaveAttribute("aria-expanded", "false");
  await expect(segunda).toHaveAttribute("aria-expanded", "true");
  await expect(detalle).toHaveCount(1);
  await expect(detalle).toHaveAttribute("id", (await segunda.getAttribute("aria-controls"))!);
  const enlace = detalle.getByRole("button", { name: /^Ficha de / }).first();
  await enlace.focus();
  await enlace.press("Escape");
  await expect(detalle).toHaveCount(0);
  await expect(segunda).toHaveAttribute("aria-expanded", "false");
  await expect(segunda).toBeFocused();
});

test("la hoja, la pulsación y el plegable quedan instantáneos con movimiento reducido", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/admin/inicio");
  const tarjeta = page.locator("[data-destacada]");
  await expect(tarjeta).toBeVisible();
  await expect(tarjeta).toHaveCSS("transition-duration", "0s");
  await tarjeta.locator("[data-abrir-partido]").tap();
  const detalle = page.locator("[data-detalle-partido]");
  await expect(detalle).toBeVisible();
  const fila = page.locator('button[data-id-partido][aria-expanded="true"]');
  expect(await fila.evaluate((el) => getComputedStyle(el, "::after").transitionDuration)).toBe("0s");
  await fila.tap();
  await expect(detalle).toHaveCount(0);
  expect(
    await page.evaluate(
      () => Boolean((document as Document & { activeViewTransition?: unknown }).activeViewTransition),
    ),
  ).toBe(false);

  await page.goto("/admin/clasificacion");
  await page.getByRole("button", { name: /^Ver estadísticas de / }).first().tap();
  const dialogo = page.getByRole("dialog");
  await expect(dialogo).toBeVisible();
  await expect(dialogo).toHaveCSS("transition-duration", "0s");
  await expect(dialogo).toHaveCSS("animation-name", "none");
  await dialogo.getByRole("button", { name: "Cerrar ficha" }).tap();
  await expect(dialogo).toBeHidden();
  await page.goto("/admin/carteles?plantilla=despues");
  const resumen = page.locator("main details > summary").filter({ hasText: "Otro partido" }).first();
  const flecha = resumen.locator("svg");
  await expect(flecha).toHaveCSS("transition-duration", "0s");
  await resumen.tap();
  await expect(resumen.locator("..")).toHaveAttribute("open", "");
});

test("Carteles conserva la navegación de ida, vuelta y el historial", async ({
  page,
  browserName,
}) => {
  // Se apuntan los tipos de cada transición de vista que se pide.
  await page.addInitScript(() => {
    const original = document.startViewTransition?.bind(document);
    if (!original) return;
    const tipos: string[][] = [];
    (window as Window & { tiposTransicion?: string[][] }).tiposTransicion = tipos;
    document.startViewTransition = ((arg: unknown) => {
      if (arg && typeof arg === "object" && "types" in arg)
        tipos.push([...((arg as { types?: Iterable<string> }).types ?? [])]);
      return original(arg as never);
    }) as typeof document.startViewTransition;
  });
  const ultimo = async () =>
    (
      await page.evaluate(
        () => (window as Window & { tiposTransicion?: string[][] }).tiposTransicion ?? [],
      )
    ).at(-1) ?? [];
  const cuantos = () =>
    page.evaluate(
      () => (window as Window & { tiposTransicion?: string[][] }).tiposTransicion?.length ?? 0,
    );
  const comprobarRecorrido = async (tipo: string, antes: number) => {
    if (browserName === "webkit") {
      expect(await ultimo()).not.toContain(tipo);
    } else {
      await expect.poll(cuantos).toBeGreaterThan(antes);
      expect(await ultimo()).toContain(tipo);
    }
  };
  // Antes de cada paso del historial, que acabe la transición anterior: si no, la nueva no anima.
  const sinTransicion = () =>
    page.waitForFunction(
      () => !(document as Document & { activeViewTransition?: unknown }).activeViewTransition,
    );
  await page.goto("/admin/carteles");
  await page.waitForLoadState("networkidle");
  // Del catálogo a un cartel: misma ruta, pero también desliza.
  await page.getByRole("main").getByRole("link", { name: /Próximos partidos/ }).tap();
  await expect(page.getByRole("heading", { level: 1, name: "Próximos partidos" })).toBeVisible();
  await expect.poll(ultimo).toContain("nav-forward");
  let antes = await cuantos();
  await sinTransicion();
  await page.getByRole("button", { name: "Atrás", exact: true }).tap();
  await expect(page.getByRole("heading", { level: 1, name: "Carteles" })).toBeVisible();
  await comprobarRecorrido("recorrido-atras", antes);
  antes = await cuantos();
  await sinTransicion();
  await page.goForward();
  await expect(page.getByRole("heading", { level: 1, name: "Próximos partidos" })).toBeVisible({
    timeout: 10_000,
  });
  await comprobarRecorrido("recorrido-adelante", antes);
  antes = await cuantos();
  await sinTransicion();
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: "Carteles" })).toBeVisible();
  await comprobarRecorrido("recorrido-atras", antes);
  // Tras animar, la pantalla sigue respondiendo: se vuelve a entrar en un cartel.
  await page.getByRole("main").getByRole("link", { name: /Resultado/ }).tap();
  await expect(
    page.getByRole("banner").getByRole("heading", { level: 1, name: "Resultado" }),
  ).toBeVisible();
});

test("cambiar de sección anima el panel y desliza el indicador de la subbarra", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Chromium expone las animaciones de las capturas");
  await page.addInitScript(() => {
    const original = document.startViewTransition.bind(document);
    const pseudos: string[][] = [];
    Object.assign(window, { pseudosSeccion: pseudos });
    document.startViewTransition = ((argumento: Parameters<Document["startViewTransition"]>[0]) => {
      const transicion = original(argumento);
      if (argumento && typeof argumento === "object" && argumento.types?.includes("nav-tab")) {
        void transicion.ready
          .then(() => {
            pseudos.push(
              document
                .getAnimations()
                .flatMap(({ effect }) =>
                  effect instanceof KeyframeEffect && effect.pseudoElement
                    ? [effect.pseudoElement]
                    : [],
                ),
            );
          })
          .catch(() => pseudos.push([]));
      }
      return transicion;
    }) as Document["startViewTransition"];
  });
  await page.goto("/admin/partidos");
  await page.waitForLoadState("networkidle");
  await page
    .getByRole("navigation", { name: "Liga", exact: true })
    .getByRole("link", { name: "Clasificación", exact: true })
    .tap();
  await expect(page.getByRole("heading", { level: 1, name: "Clasificación" })).toBeVisible();
  const pseudos = () =>
    page.evaluate(() => (window as Window & { pseudosSeccion?: string[][] }).pseudosSeccion ?? []);
  await expect.poll(pseudos).toHaveLength(1);
  // El panel cambia con la transición de vista; la píldora de la subbarra se desliza aparte, como
  // transición CSS del ::before del carril (`usePildora`), que Safari también anima.
  expect((await pseudos())[0]).toEqual(
    expect.arrayContaining([
      "::view-transition-old(studio-seccion)",
      "::view-transition-new(studio-seccion)",
      "::before",
    ]),
  );
  expect((await pseudos())[0]).not.toContain("::view-transition-group(indicador-subnav-liga)");
});
