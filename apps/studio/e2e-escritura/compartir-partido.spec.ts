import path from "node:path";
import { createClient } from "@libsql/client";
import { expect, test } from "@playwright/test";
import { cartelesPartido } from "@santiso/db/schema";
import { inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { DIR_ESCRITURA } from "./datos";

test.use({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true });

// El cartel de partido suelto se retiró el 02/12/2026; el guardado por partido sigue en
// Convocatoria (hasta el lote 4), que comparte por el mismo camino: se prueba ahí.
test("Compartir espera el archivo guardado y permite reintentar un fallo HTTP", async ({ page }) => {
  const partidoId = "vestiario-sin-nada";
  const clave = "carteles/e2e-compartir";
  const ruta = path.join(DIR_ESCRITURA, "santiso.db").replaceAll("\\", "/");
  const cliente = createClient({ url: `file:${ruta}`, timeout: 5000 });
  const db = drizzle(cliente);
  let ids: string[] = [];
  try {
    const carteles = await db
      .insert(cartelesPartido)
      .values(
        (["publicacion"] as const).map((formato) => ({
          partidoId,
          paso: "convocatoria" as const,
          formato,
          clave: `${clave}-${formato}.png`,
          generadoEn: "2026-11-30",
          huella: "ficticia",
          peticion: {},
        })),
      )
      .returning({ id: cartelesPartido.id });
    ids = carteles.map((cartel) => cartel.id);

    await page.addInitScript(() => {
      Object.defineProperty(navigator, "canShare", { value: () => true });
      Object.defineProperty(navigator, "share", {
        value: async ({ files }: ShareData) => {
          document.body.dataset.compartido = JSON.stringify({
            activo: navigator.userActivation.isActive,
            archivos: files?.map((f) => [f.name, f.type, f.size]),
          });
        },
      });
    });
    let descargas = 0;
    let falloPendiente = true;
    let fallar!: () => void;
    const espera = new Promise<void>((resolver) => {
      fallar = resolver;
    });
    await page.route(`**/media/${clave}-*.png`, async (route) => {
      descargas += 1;
      if (falloPendiente && route.request().url().endsWith("-publicacion.png")) {
        falloPendiente = false;
        await espera;
        await route.fulfill({ status: 503, body: "No disponible" });
      } else {
        await route.fulfill({ contentType: "image/png", body: "PNG" });
      }
    });

    const pngPartidos: string[] = [];
    const registrarPng = (request: import("@playwright/test").Request) => {
      if (/\.png(?:\?|$)/i.test(request.url())) pngPartidos.push(request.url());
    };
    await page.goto("/admin/partidos?categoria=Senior&competicion=vestiario-copa&j=1");
    const fila = page.locator(`button[data-id-partido="${partidoId}"]`);
    await expect(fila).toBeVisible();
    page.on("request", registrarPng);
    await fila.tap();
    const detalle = page.locator(`[data-detalle-partido="${partidoId}"]`);
    await expect(detalle).toBeVisible();
    await expect(detalle.getByRole("region", { name: "Carteles del partido" })).toHaveCount(0);
    await page.waitForLoadState("networkidle");
    expect(pngPartidos).toEqual([]);
    expect(descargas).toBe(0);
    page.off("request", registrarPng);

    await page.goto(`/admin/convocatoria?partido=${partidoId}`);
    const ficha = page.getByRole("region", { name: "Convocatoria: carteles guardados" });
    const compartir = ficha.getByRole("button", { name: "Compartir: Publicación", exact: true });
    await expect(compartir).toBeDisabled();
    await expect(compartir).toHaveText("Preparando…");
    fallar();
    await expect(ficha.getByRole("alert")).toHaveText(
      "No se pudo preparar el cartel para compartir.",
    );
    await expect(compartir).toBeDisabled();
    await ficha.getByRole("button", { name: "Reintentar" }).tap();
    await expect(compartir).toBeEnabled();
    await compartir.tap();
    await expect(page.locator("body")).toHaveAttribute(
      "data-compartido",
      JSON.stringify({
        activo: true,
        archivos: [["convocatoria-publicacion.png", "image/png", 3]],
      }),
    );
    expect(descargas).toBe(2);
  } finally {
    try {
      if (ids.length > 0) await db.delete(cartelesPartido).where(inArray(cartelesPartido.id, ids));
    } finally {
      cliente.close();
    }
  }
});
