import { expect, type Locator, type Page, type Route } from "@playwright/test";

/**
 * Prepara el PNG de una vista previa de cartel («Preparar», en el PC) y devuelve sus medidas
 * reales en píxeles, leídas de la cabecera IHDR del PNG que entrega el servidor. El PNG se lee
 * al pasar por la red (`route.fetch`): Chromium no siempre conserva el cuerpo de un `fetch` ya
 * consumido por la página.
 */
export async function prepararPng(page: Page, vista: Locator): Promise<[number, number]> {
  let recibido!: (png: Buffer) => void;
  const png = new Promise<Buffer>((resolver) => {
    recibido = resolver;
  });
  const interceptar = async (route: Route) => {
    const respuesta = await route.fetch();
    const cuerpo = await respuesta.body();
    expect(respuesta.status()).toBe(200);
    recibido(cuerpo);
    await route.fulfill({ response: respuesta, body: cuerpo });
  };
  await page.route("**/api/carteles/png", interceptar);
  try {
    await vista.getByRole("button", { name: "Preparar", exact: true }).click();
    const cuerpo = await png;
    await expect(vista.getByRole("button", { name: "Compartir", exact: true })).toBeEnabled({
      timeout: 60000,
    });
    return [cuerpo.readUInt32BE(16), cuerpo.readUInt32BE(20)];
  } finally {
    await page.unroute("**/api/carteles/png", interceptar);
  }
}
