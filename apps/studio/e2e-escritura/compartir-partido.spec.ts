import path from "node:path";
import { createClient } from "@libsql/client";
import { expect, test } from "@playwright/test";
import { partidoConvocados, partidoConvocatorias } from "@santiso/db/schema";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { DIR_ESCRITURA } from "./datos";

test.use({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true });

// El cartel de partido suelto se retiró el 02/12/2026 y, desde el lote 4 (03/12/2026),
// Convocatoria tampoco guarda su cartel: se pinta en vivo con lo guardado y se comparte por el
// mismo camino que el resto de la familia. Se prueba aquí.
test("Compartir espera al PNG preparado y permite reintentar un fallo", async ({ page }) => {
  const partidoId = "vestiario-sin-nada";
  const ruta = path.join(DIR_ESCRITURA, "santiso.db").replaceAll("\\", "/");
  const cliente = createClient({ url: `file:${ruta}`, timeout: 5000 });
  const db = drizzle(cliente);
  try {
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
    let intentos = 0;
    await page.route("**/api/carteles/png", async (route) => {
      intentos += 1;
      if (intentos === 1) await route.fulfill({ status: 503, body: "No disponible" });
      else await route.fulfill({ contentType: "image/png", body: "PNG" });
    });

    // La ficha del partido en Liga no baja carteles: ya no hay guardados que enseñar.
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
    page.off("request", registrarPng);

    await page.goto(`/admin/convocatoria?partido=${partidoId}`);
    const cartel = page.getByRole("region", { name: "Convocatoria: cartel" });
    const vista = cartel.getByRole("region", { name: "Vista previa: Convocatoria" });
    const compartir = vista.getByRole("button", { name: "Compartir", exact: true });
    // Una propuesta sin guardar no se comparte ni se prepara.
    await expect(vista.getByRole("status")).toHaveText(
      "Guarda la convocatoria para compartir el cartel.",
      { timeout: 30000 },
    );
    await expect(compartir).toBeDisabled();
    await cartel.getByRole("button", { name: "Guardar convocatoria", exact: true }).tap();
    await expect(page.getByText("Convocatoria guardada")).toBeVisible();
    // En el móvil el PNG se prepara solo al quedar a la vista; el fallo no se repite solo.
    await vista.scrollIntoViewIfNeeded();
    await expect(vista.getByRole("alert")).toHaveText(
      "No se pudo preparar el PNG. La vista previa sigue disponible.",
      { timeout: 30000 },
    );
    await expect(compartir).toBeDisabled();
    expect(intentos).toBe(1);
    await vista.getByRole("button", { name: "Reintentar preparación" }).tap();
    await expect(compartir).toBeEnabled();
    await compartir.tap();
    await expect(page.locator("body")).toHaveAttribute(
      "data-compartido",
      JSON.stringify({
        activo: true,
        archivos: [["convocatoria-vestuario-4x5.png", "image/png", 3]],
      }),
    );
    expect(intentos).toBe(2);
  } finally {
    try {
      // La convocatoria guardada aquí no puede quedar para otras pruebas de este partido.
      await db.delete(partidoConvocados).where(eq(partidoConvocados.partidoId, partidoId));
      await db.delete(partidoConvocatorias).where(eq(partidoConvocatorias.partidoId, partidoId));
    } finally {
      cliente.close();
    }
  }
});
