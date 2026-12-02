import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const RUTA = "/admin/directo?partido=directo-sync-e2e";

async function abrir(page: Page) {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto(RUTA);
  await expect(page.getByLabel("Marcador")).toBeVisible({ timeout: 30000 });
}

async function golDeUno(page: Page, minuto: string) {
  await page.getByRole("button", { name: "Gol", exact: true }).click();
  const hoja = page.getByRole("dialog");
  await hoja.getByRole("button", { name: /Marca: #1 Uno/ }).click();
  await hoja.getByLabel("Minuto").fill(minuto);
  await hoja.getByRole("button", { name: "Guardar", exact: true }).click();
}

test("dos móviles: se ve lo del otro sin recargar y avisa del repetido", async ({ browser }) => {
  // Dos móviles y varias vueltas de sincronización: no cabe en los 30 s por defecto.
  test.setTimeout(90_000);
  const delegado = await (await browser.newContext()).newPage();
  const mister = await (await browser.newContext()).newPage();
  await abrir(delegado);
  await abrir(mister);

  // El míster apunta; al delegado le aparece solo, sin recargar.
  await golDeUno(mister, "12");
  const listaDelegado = delegado.getByRole("list", { name: "Lo apuntado" });
  await expect(listaDelegado.getByRole("listitem")).toHaveCount(1, { timeout: 20000 });
  await expect(delegado.getByLabel("Marcador")).toContainText("1 – 0");

  // El delegado apunta el mismo gol: le avisa antes de guardar.
  await golDeUno(delegado, "13");
  await expect(delegado.getByText(/Parece que ya está apuntado/)).toBeVisible();
  await expect(delegado.getByText(/12' .*Gol.*#1 Uno/)).toBeVisible();
  await delegado.getByRole("button", { name: "Confirmar" }).click();
  await expect(listaDelegado.getByRole("listitem")).toHaveCount(2);
  await expect(listaDelegado.getByText("¿Repetido?")).toHaveCount(2);

  // Al míster le llegan los dos marcados; borra uno y desaparece la marca en ambos.
  const listaMister = mister.getByRole("list", { name: "Lo apuntado" });
  await expect(listaMister.getByText("¿Repetido?")).toHaveCount(2, { timeout: 20000 });
  await listaMister.getByRole("button", { name: /13'/ }).click();
  await mister.getByRole("dialog").getByRole("button", { name: "Borrar", exact: true }).click();
  await mister.getByRole("button", { name: "Confirmar" }).click();
  await expect(listaMister.getByRole("listitem")).toHaveCount(1);
  await expect(listaMister.getByText("¿Repetido?")).toHaveCount(0);
  await expect(listaDelegado.getByRole("listitem")).toHaveCount(1, { timeout: 20000 });
  await expect(listaDelegado.getByText("¿Repetido?")).toHaveCount(0);
  await expect(delegado.getByLabel("Marcador")).toContainText("1 – 0");
});

async function capturas(page: Page, estado: string) {
  const carpeta = process.env.STUDIO_CAPTURAS_DIRECTO;
  if (!carpeta) return;
  for (const [width, height] of [
    [360, 800],
    [1280, 720],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const tema of ["claro", "oscuro"]) {
      await page.evaluate((t) => {
        document.documentElement.dataset.tema = t;
      }, tema);
      await page.screenshot({
        animations: "disabled",
        path: path.join(carpeta, estado + "-" + width + "-" + tema + ".png"),
      });
    }
  }
}

test("respuesta perdida, cola durante envío y conciliación entre dos móviles", async ({
  browser,
}) => {
  test.setTimeout(120000);
  const a = await browser.newPage();
  const b = await browser.newPage();
  await abrir(a);
  await abrir(b);
  const pendiente = a.getByRole("status").filter({ hasText: "Pendiente en este móvil" });
  const nota = async (texto: string) => {
    await a.getByLabel("Nota rápida").fill(texto);
    await a.getByRole("button", { name: "Apuntar nota" }).click();
  };
  let liberar!: () => void;
  const espera = new Promise<void>((r) => {
    liberar = r;
  });
  let perder = true;
  await a.route("**/admin/directo*", async (ruta) => {
    if (!perder || !ruta.request().postData()?.includes("Primera observación"))
      return ruta.continue();
    perder = false;
    await ruta.fetch();
    await espera;
    await ruta.abort();
  });
  await nota("Primera observación");
  await nota("Segunda observación");
  await expect(pendiente).toContainText("(2)");
  liberar();
  await expect(pendiente).toContainText("Sin conexión");
  // Durante la confirmación del reenvío entra otra operación. Las dos se drenan sin temporizador.
  let responder!: () => void;
  const respuesta = new Promise<void>((r) => {
    responder = r;
  });
  let reenvio = true;
  await a.route("**/admin/directo*", async (ruta) => {
    if (!reenvio || !ruta.request().postData()?.includes("Primera observación"))
      return ruta.fallback();
    reenvio = false;
    const confirmacion = await ruta.fetch();
    await respuesta;
    await ruta.fulfill({ response: confirmacion });
  });
  await a.evaluate(() => window.dispatchEvent(new Event("online")));
  await nota("Tercera observación");
  await expect(pendiente).toContainText("(3)");
  responder();
  await expect(pendiente).toBeHidden();
  await b.reload();
  await expect(b.getByRole("button", { name: /Primera observación/ })).toHaveCount(1);
  await expect(b.getByRole("button", { name: /Segunda observación/ })).toHaveCount(1);
  await expect(b.getByRole("button", { name: /Tercera observación/ })).toHaveCount(1);
  await a.getByRole("button", { name: "Empezar 1ª parte" }).click();
  await expect(pendiente).toBeHidden();
  await a.getByLabel("Minuto del partido").fill("5");
  await a.getByRole("button", { name: "Ajustar minuto" }).click();
  await expect(pendiente).toBeHidden();
  await a.reload();
  await a.getByRole("button", { name: "Deshacer cambio de reloj" }).click();
  await expect(pendiente).toBeHidden();
  await expect(a.getByLabel("Cronómetro", { exact: true })).toHaveText(/^00:/);
  await capturas(a, "en-juego");
  await b.reload();
  await expect(b.getByLabel("Minuto del partido")).toBeVisible();
  await a.context().setOffline(true);
  await a.getByLabel("Minuto del partido").fill("17");
  await a.getByRole("button", { name: "Ajustar minuto" }).click();
  await b.getByLabel("Minuto del partido").fill("22");
  await b.getByRole("button", { name: "Ajustar minuto" }).click();
  await b.getByRole("button", { name: "Descanso", exact: true }).click();
  await b.getByRole("button", { name: "Empezar 2ª parte" }).click();
  await expect(b.getByRole("status").filter({ hasText: "Pendiente" })).toBeHidden();
  await capturas(a, "pendiente");
  // La aplicación sigue abierta. Salir de la libreta y reabrirla sin cobertura.
  await a.evaluate(() => history.pushState(null, "", "/admin/directo"));
  await expect(a.getByText("Abre el directo desde la ficha del partido")).toBeVisible();
  await a.evaluate((ruta) => history.pushState(null, "", ruta), RUTA);
  await expect(pendiente).toBeVisible();
  await a.context().setOffline(false);
  const conflicto = a.getByRole("region", { name: "Conflicto de libreta" });
  await expect(conflicto).toContainText("segunda");
  await conflicto.getByRole("button", { name: "Conservar versión de Studio" }).click();
  await expect(pendiente).toBeHidden();
  await a.getByRole("button", { name: /Primera observación/ }).click();
  await a.getByRole("dialog").getByLabel("Nota", { exact: true }).fill("Texto del delegado");
  await b.getByRole("button", { name: /Primera observación/ }).click();
  await b.getByRole("dialog").getByLabel("Nota", { exact: true }).fill("Texto del míster");
  await b.getByRole("dialog").getByRole("button", { name: "Guardar" }).click();
  await expect(b.getByRole("status").filter({ hasText: "Pendiente" })).toBeHidden();
  await a.getByRole("dialog").getByRole("button", { name: "Guardar" }).click();
  await expect(conflicto).toContainText("Texto del delegado");
  await expect(conflicto).toContainText("Texto del míster");
  await capturas(a, "conflicto");
  await conflicto.getByRole("button", { name: "Aplicar mi cambio" }).click();
  await expect(pendiente).toBeHidden();
  await a.getByRole("tab", { name: "Para cerrar el acta" }).click();
  await expect(a.getByRole("button", { name: "Copiar resumen" })).toBeVisible();
  await capturas(a, "copiar-resumen");
  await a.close();
  await b.close();
});
