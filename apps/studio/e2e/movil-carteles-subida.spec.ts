import { expect, test } from "@playwright/test";
import sharp from "sharp";

/**
 * Subir una foto propia desde el móvil: una grande (como las de la cámara) se reduce sola, se ve
 * en el cartel, se puede encuadrar y viaja en la exportación. Nada se guarda: la petición del PNG
 * se responde aquí.
 */
async function fotoGrande() {
  // 4000 × 3000 con ruido: varios MB, como una foto de móvil.
  const ruido = Buffer.alloc(4000 * 3000 * 3);
  for (let i = 0; i < ruido.length; i += 997) ruido[i] = (i * 31) % 255;
  return sharp(ruido, { raw: { width: 4000, height: 3000, channels: 3 } })
    .jpeg({ quality: 95 })
    .toBuffer();
}

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXioAAAAASUVORK5CYII=",
  "base64",
);

// La foto de fondo decorativa se retiró el 02/12/2026; las fotos editoriales (Fichaje, Lotaría y
// Celebración) siguen pasando por la misma reducción. Fichaje es la que lleva la foto a todo el
// cartel: aquí se prueba con ella.
test("carteles: foto grande del fichaje, reducida al tamaño del cartel y encuadrable", async ({
  page,
}) => {
  const peticiones: { plantilla: string; datos: { foto?: { url: string; zoom: number } | null } }[] =
    [];
  await page.route("**/api/carteles/png", async (ruta) => {
    peticiones.push(ruta.request().postDataJSON());
    await ruta.fulfill({ contentType: "image/png", body: PNG });
  });
  await page.goto("/admin/carteles?plantilla=fichaxe");
  await page
    .locator("label", { hasText: "Subir la foto del jugador" })
    .locator("input")
    .setInputFiles({ name: "fichaxe.jpg", mimeType: "image/jpeg", buffer: await fotoGrande() });
  const foto = page.locator('[data-vista-cartel] img[src^="data:image/jpeg"]');
  await expect(foto).toBeVisible({ timeout: 20000 });
  const medidas = await foto.evaluate((img: HTMLImageElement) => [
    img.naturalWidth,
    img.naturalHeight,
  ]);
  expect(medidas).toEqual([2160, 1620]);

  await page.getByLabel("Zoom", { exact: true }).fill("2");
  await expect(foto).toHaveCSS("transform", /matrix\(2, 0, 0, 2/);

  // En el móvil el PNG se prepara solo con el cartel a la vista; en el PC, con «Preparar».
  await page.locator("[data-vista-cartel]").scrollIntoViewIfNeeded();
  const preparar = page.getByRole("button", { name: "Preparar", exact: true });
  if ((await preparar.isVisible()) && (await preparar.isEnabled()))
    await preparar.click().catch(() => undefined);
  await expect.poll(() => peticiones.length, { timeout: 30000 }).toBeGreaterThan(0);
  const ultima = peticiones.at(-1)!;
  expect(ultima.plantilla).toBe("fichaxe");
  expect(ultima.datos.foto!.url.startsWith("data:image/jpeg")).toBe(true);
  expect(ultima.datos.foto!.url.length).toBeLessThan(6_000_000);
  expect(ultima.datos.foto!.zoom).toBe(2);
  const ancho = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(ancho).toBeLessThanOrEqual(page.viewportSize()!.width);
});
