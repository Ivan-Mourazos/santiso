import { expect, test } from "@playwright/test";

/**
 * La portada destaca el partido de cada equipo y conserva los accesos del menú inferior. Solo lee.
 */
const sinDeslizar = async (page: import("@playwright/test").Page) => {
  const ancho = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(ancho).toBeLessThanOrEqual(page.viewportSize()!.width);
};

for (const [ancho, alto] of [
  [360, 640],
  [390, 844],
] as const) {
  test(`Inicio abre el partido y da acceso a Carteles, Liga y Más a ${ancho}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: ancho, height: alto });
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/admin\/inicio/);
    // La portada destaca como máximo una tarea y conserva el acceso por tarjeta.
    const partido = page.locator("[data-partido-inicio]:not([data-descanso-inicio])").first();
    await expect(partido).toBeVisible();
    await expect(page.locator("[data-destacada]")).toHaveCount(1);
    expect(await page.locator("[data-accion-principal]").count()).toBeLessThanOrEqual(1);
    const abrir = page.locator("[data-abrir-partido]");
    if (alto >= 800) {
      for (const tarjeta of await page.locator("[data-partido-inicio]").all()) {
        const caja = (await tarjeta.boundingBox())!;
        expect(caja.y + caja.height).toBeLessThanOrEqual(alto);
      }
    }
    await expect(page.getByRole("heading", { name: "¿Qué quieres hacer?" })).toHaveCount(0);
    await sinDeslizar(page);

    // Tocar la tarjeta abre ese partido en Liga → Partidos, con su detalle.
    const enlace = partido.locator("[data-abrir-partido]");
    const destino = await enlace.getAttribute("href");
    const contexto = new URL(destino!, page.url()).searchParams;
    const id = contexto.get("partido");
    for (const parametro of ["categoria", "competicion", "j"])
      expect(contexto.get(parametro)).toBeTruthy();
    expect(id).toBeTruthy();
    await enlace.tap();
    await expect(page).toHaveURL(/\/admin\/partidos/);
    const detalle = page.locator(`[data-detalle-partido="${id}"]`);
    await expect(detalle).toBeVisible();
    await page.locator(`button[data-id-partido="${id}"]`).tap();
    await expect(detalle).toBeHidden();
    await page.goto("/admin/inicio");
    await expect(abrir.first()).toBeVisible();

    const pestanas = page.getByRole("navigation", { name: "Accesos rápidos" });
    // Carteles abre directo el catálogo; de ahí, a la plantilla elegida.
    await pestanas.getByRole("button", { name: "Carteles", exact: true }).tap();
    await expect(page).toHaveURL(/\/admin\/carteles$/);
    await page
      .getByRole("main")
      .getByRole("link", { name: /^Resultado e O Noso 11/ })
      .tap();
    await expect(page).toHaveURL(/\/admin\/carteles\?.*plantilla=despues/);
    await sinDeslizar(page);

    // Liga lleva a Partidos y su subbarra a Goleadores de un toque; Más despliega su hoja.
    await pestanas.getByRole("button", { name: "Liga", exact: true }).tap();
    await expect(page).toHaveURL(/\/admin\/partidos/);
    await page
      .getByRole("navigation", { name: "Liga", exact: true })
      .getByRole("link", { name: "Goleadores", exact: true })
      .tap();
    await expect(page).toHaveURL(/\/admin\/liga/);
    await pestanas.getByRole("button", { name: "Más", exact: true }).tap();
    await page
      .getByRole("dialog", { name: "Más" })
      .getByRole("link", { name: /^Federación/ })
      .tap();
    await expect(page).toHaveURL(/\/admin\/federacion/);
  });
}

test("inicio: la pestaña de abajo vuelve a la portada y Multas está en «Equipo»", async ({
  page,
}) => {
  await page.goto("/admin/multas");
  await page.getByRole("link", { name: "Inicio", exact: true }).last().tap();
  await expect(page).toHaveURL(/\/admin\/inicio/);
  await expect(page.locator("[data-partido-inicio]").first()).toBeVisible();
  const pestanas = page.getByRole("navigation", { name: "Accesos rápidos" });
  await expect(pestanas.getByRole("link", { name: "Multas" })).toHaveCount(0);
  await pestanas.getByRole("button", { name: "Equipo", exact: true }).tap();
  await expect(page).toHaveURL(/\/admin\/jugadores$/);
  await expect(page.getByRole("heading", { name: "Plantilla", level: 1 })).toBeVisible();
  await page
    .getByRole("navigation", { name: "Equipo", exact: true })
    .getByRole("link", { name: "Multas", exact: true })
    .tap();
  await expect(page).toHaveURL(/\/admin\/multas$/);
});
