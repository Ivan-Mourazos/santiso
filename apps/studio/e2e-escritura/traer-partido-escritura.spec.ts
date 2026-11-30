import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

test.use({ viewport: { width: 360, height: 800 } });

const BOTON = "Traer de la federación";

async function comprobarAncho(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize()!.width,
  );
}

test("Liga permite traer el partido propio o ajeno desde su ficha", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin/partidos?partido=vestiario-sin-nada");
  const fichaPropia = page.locator('[data-detalle-partido="vestiario-sin-nada"]');
  await expect(fichaPropia.getByRole("button", { name: BOTON })).toBeVisible();
  const filaPropia = page.locator('button[data-id-partido="vestiario-sin-nada"]');
  await expect(filaPropia).toHaveAttribute("aria-expanded", "true");
  await filaPropia.click();
  await expect(fichaPropia).toHaveCount(0);

  const filaAjena = page.getByRole("button", {
    name: /Escudo Escritorio Ficticio contra Escudo Móvil Ficticio/i,
  });
  await filaAjena.click();
  await expect(filaAjena).toHaveAttribute("aria-expanded", "true");
  const ficha = page.locator("[data-detalle-partido]");
  const traer = ficha.getByRole("button", { name: BOTON });
  await expect(traer).toBeVisible();
  await expect(ficha.getByRole("link", { name: "Directo" })).toHaveCount(0);
  await comprobarAncho(page);

  // El partido tiene inicio en el futuro: el servidor avisa antes de consultar a la RFGF.
  await traer.click();
  const aviso = ficha.locator('[data-kind="warning"]');
  await expect(aviso.getByRole("status")).toContainText("El partido aún puede estar en juego.");
  const carpeta = process.env.SANTISO_CAPTURAS_ESCUDOS;
  if (carpeta)
    await page.screenshot({
      path: path.join(carpeta, "e-partido-en-juego.png"),
      animations: "disabled",
    });
  await expect(traer).toBeEnabled();
});

test("Amistosos remite una competición federada a Federación", async ({ page }) => {
  await page.goto("/admin/calendario");
  await page.getByRole("button", { name: /^Filtros/ }).click();
  await page.getByLabel("Competición", { exact: true }).selectOption("vestiario-copa");
  const enlace = page.getByRole("link", { name: "Abrir Federación" });
  await expect(enlace).toBeVisible();
  await expect(page.getByRole("button", { name: BOTON })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Añadir partido" })).toHaveCount(0);
  await comprobarAncho(page);
  await enlace.click();
  await expect(page).toHaveURL(/\/admin\/federacion\?competicion=vestiario-copa/);
});

test("Resultado y Cronoloxía muestran el botón cuando el partido está enlazado", async ({
  page,
}) => {
  for (const plantilla of ["despues", "resumo", "cronoloxia"]) {
    await page.goto(`/admin/carteles?plantilla=${plantilla}&partido=vestiario-sin-nada`);
    await expect(page.getByRole("button", { name: BOTON })).toBeVisible();
    await comprobarAncho(page);
  }

  await page.goto("/admin/carteles?plantilla=despues&partido=convocatoria-e2e");
  await expect(page.getByRole("region", { name: "Partido del cartel" })).toBeVisible();
  await expect(page.getByRole("button", { name: BOTON })).toHaveCount(0);
});
