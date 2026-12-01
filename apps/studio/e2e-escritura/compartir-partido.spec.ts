import path from "node:path";
import { expect, test } from "@playwright/test";
import { abrirDb, schema, urlArchivo } from "@santiso/db";
import { eq } from "drizzle-orm";
import { DIR_ESCRITURA } from "./datos";

test.use({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true });

test("Compartir espera todos los archivos y permite reintentar un fallo HTTP", async ({ page }) => {
  const partidoId = "vestiario-sin-nada";
  const clave = "carteles/e2e-compartir.png";
  const { db, cerrar } = await abrirDb(urlArchivo(path.join(DIR_ESCRITURA, "santiso.db")));
  const [cartel] = await db
    .insert(schema.cartelesPartido)
    .values({
      partidoId,
      paso: "partido",
      formato: "publicacion",
      clave,
      generadoEn: "2026-11-30",
      huella: "ficticia",
      peticion: {},
    })
    .returning({ id: schema.cartelesPartido.id });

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
    const url = `**/media/${clave}`;
    let descargas = 0;
    let fallar!: () => void;
    const espera = new Promise<void>((resolver) => {
      fallar = resolver;
    });
    await page.route(url, async (route) => {
      if (++descargas === 1) {
        await espera;
        await route.fulfill({ status: 503, body: "No disponible" });
      } else {
        await route.fulfill({ contentType: "image/png", body: "PNG" });
      }
    });

    await page.goto(`/admin/partidos?partido=${partidoId}`);
    const ficha = page.getByRole("region", { name: "Carteles del partido" });
    const compartir = ficha.getByRole("button", { name: "Compartir Cartel de partido" });
    await expect(compartir).toBeDisabled();
    await expect(compartir).toHaveText("Preparando…");
    fallar();
    await expect(ficha.getByRole("alert")).toHaveText("No se pudo preparar el cartel para compartir.");
    await expect(compartir).toBeDisabled();
    await ficha.getByRole("button", { name: "Reintentar" }).tap();
    await expect(compartir).toBeEnabled();
    await compartir.tap();
    await expect(page.locator("body")).toHaveAttribute(
      "data-compartido",
      JSON.stringify({ activo: true, archivos: [["partido-publicacion.png", "image/png", 3]] }),
    );
    expect(descargas).toBe(2);
  } finally {
    await db.delete(schema.cartelesPartido).where(eq(schema.cartelesPartido.id, cartel!.id));
    cerrar();
  }
});
