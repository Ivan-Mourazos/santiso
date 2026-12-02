import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

test.describe.configure({ mode: "serial" });

const RUTA = "/admin/directo?partido=directo-e2e";

async function abrir(page: Page) {
  await page.goto(RUTA);
  await expect(page.getByLabel("Marcador")).toBeVisible({ timeout: 30000 });
}

/** Apunta un evento desde su botón grande. */
async function apuntar(
  page: Page,
  tipo: "Gol" | "Amarilla" | "Roja" | "Cambio",
  opciones: { rival?: boolean; jugador?: RegExp; sale?: RegExp; dorsal?: string; minuto?: string },
) {
  await page.getByRole("button", { name: tipo, exact: true }).click();
  const hoja = page.getByRole("dialog");
  if (opciones.rival) await hoja.getByRole("button", { name: "Rival", exact: true }).click();
  if (opciones.jugador) await hoja.getByRole("button", { name: opciones.jugador }).click();
  if (opciones.sale) await hoja.getByRole("button", { name: opciones.sale }).click();
  if (opciones.dorsal)
    await hoja
      .getByLabel(/dorsal del rival/)
      .first()
      .fill(opciones.dorsal);
  if (opciones.minuto) await hoja.getByLabel("Minuto").fill(opciones.minuto);
  await hoja.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(hoja).toBeHidden();
}

test("apunta en móvil, edita, borra y lo conserva al recargar", async ({ page }) => {
  const errores: string[] = [];
  page.on("pageerror", (e) => errores.push(e.message));
  await page.setViewportSize({ width: 360, height: 740 });
  await abrir(page);
  await expect(page.getByLabel("Marcador")).toContainText("0 – 0");

  await apuntar(page, "Gol", { jugador: /Marca: #1 Uno/, minuto: "12" });
  await apuntar(page, "Amarilla", { rival: true, dorsal: "7", minuto: "30" });
  await apuntar(page, "Cambio", { jugador: /Entra: #3 Tres/, sale: /Sale: #2 Dous/, minuto: "47" });
  // Somos visitantes: Sur 0 – 1 Norte.
  await expect(page.getByLabel("Marcador")).toContainText("0 – 1");
  const lista = page.getByRole("list", { name: "Lo apuntado" });
  await expect(lista.getByRole("listitem")).toHaveCount(3);
  await expect(lista).toContainText("#3 Tres Aliñación Ficticio entra · #2 Dous sale");
  await expect(lista).toContainText("Rival Amarilla · #7");
  // Sin reloj en marcha, 47 en la 1ª parte es descuento.
  await expect(lista).toContainText("45+2");

  // Editar el minuto del gol y borrar la amarilla.
  await lista.getByRole("button", { name: /Gol · #1 Uno/ }).click();
  await page.getByRole("dialog").getByLabel("Minuto").fill("14");
  await page.getByRole("dialog").getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(lista).toContainText("14'");
  await lista.getByRole("button", { name: /Amarilla · #7/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Borrar", exact: true }).click();
  await page.getByRole("button", { name: /^(Aceptar|Confirmar|Sí)/ }).click();
  await expect(lista.getByRole("listitem")).toHaveCount(2);
  await expect(page.getByRole("status").filter({ hasText: "Pendiente" })).toBeHidden({
    timeout: 15000,
  });

  await abrir(page);
  await expect(lista.getByRole("listitem")).toHaveCount(2);
  await expect(lista).toContainText("14'");
  await expect(page.getByLabel("Marcador")).toContainText("0 – 1");
  // Nada se sale de la pantalla del móvil.
  const ancho = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(ancho).toBeLessThanOrEqual(360);
  expect(errores).toEqual([]);
});

test("sin cobertura queda pendiente y se envía al volver la red", async ({ page, context }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await abrir(page);
  await context.setOffline(true);
  await apuntar(page, "Roja", { rival: true, dorsal: "5", minuto: "60" });
  await apuntar(page, "Gol", { rival: true, dorsal: "9", minuto: "61" });
  await expect(
    page.getByRole("status").filter({ hasText: "Pendiente en este móvil (2)" }),
  ).toBeVisible();
  // Dice por qué no se envía.
  await expect(page.getByRole("status").filter({ hasText: "Pendiente" })).toContainText(
    "Sin conexión",
    { timeout: 15000 },
  );
  const lista = page.getByRole("list", { name: "Lo apuntado" });
  await expect(lista.getByRole("listitem")).toHaveCount(4);
  await context.setOffline(false);
  await expect(page.getByRole("status").filter({ hasText: "Pendiente" })).toBeHidden({
    timeout: 30000,
  });
  await abrir(page);
  await expect(lista.getByRole("listitem")).toHaveCount(4);
  await expect(page.getByLabel("Marcador")).toContainText("1 – 1");
});

test("cronómetro: el minuto se pone solo y el cierre agrupa goles, tarjetas y cambios", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-11-15T16:00:00Z") });
  await page.setViewportSize({ width: 360, height: 844 });
  await abrir(page);
  // Se puede teclear otra duración (en el móvil no hay flechas).
  const duracion = page.getByLabel("Minutos por parte");
  await duracion.clear();
  await duracion.pressSequentially("40");
  await expect(duracion).toHaveValue("40");
  await duracion.clear();
  await duracion.pressSequentially("45");
  await page.getByRole("button", { name: "Empezar 1ª parte", exact: true }).click();
  await page.clock.fastForward("22:30");
  await page.getByRole("button", { name: "Amarilla", exact: true }).click();
  await expect(page.getByRole("dialog").getByLabel("Minuto")).toHaveValue("23");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Jugador: #2 Dous/ })
    .click();
  await page.getByRole("dialog").getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(page.getByLabel("Cronómetro", { exact: true })).toHaveText("22:30");

  await page.getByRole("tab", { name: "Para cerrar el acta" }).click();
  const cierre = page.getByRole("region", { name: "Para cerrar el acta" });
  await expect(cierre).toContainText("Sur Convocatoria 1 – 1 Norte Convocatoria");
  await expect(cierre).toContainText("1ª parte");
  await expect(cierre).toContainText("2ª parte");
  await expect(cierre.getByRole("heading", { level: 4 })).toHaveText([
    "Goles (2)",
    "Tarjetas (2)",
    "Cambios (1)",
  ]);
  const tarjetas = cierre.getByRole("list", { name: "Tarjetas" }).getByRole("listitem");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  if (process.env.STUDIO_CAPTURA_CIERRE === "1") {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => window.scrollTo(0, 64));
    const ruta = join(mkdtempSync(join(tmpdir(), "santiso-cierre-")), "cierre-acta.png");
    await page.screenshot({ path: ruta });
    console.log(ruta);
  }
  await expect(
    tarjetas.first().filter({ hasText: "23'" }).filter({ hasText: "Amarilla" }),
  ).toContainText(/Nosotros.*#2 Dous/);
  await expect(tarjetas.last().filter({ hasText: "Roja" })).toContainText(/Rival.*#5/);
});

test("editar el minuto tecla a tecla no cambia de parte", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await abrir(page);
  await apuntar(page, "Roja", { rival: true, dorsal: "4", minuto: "70" });
  const lista = page.getByRole("list", { name: "Lo apuntado" });
  await lista.getByRole("button", { name: /Roja · #4/ }).click();
  const minuto = page.getByRole("dialog").getByLabel("Minuto");
  await minuto.clear();
  await minuto.pressSequentially("50");
  await page.getByRole("dialog").getByRole("button", { name: "Guardar", exact: true }).click();
  const fila = lista.getByRole("listitem").filter({ hasText: "#4" });
  await expect(fila).toContainText("50'");
  await fila.getByRole("button").click();
  await page.getByRole("dialog").getByRole("button", { name: "Borrar", exact: true }).click();
  await page.getByRole("button", { name: "Confirmar" }).click();
  await expect(fila).toHaveCount(0);
});

test("la ficha del partido abre el directo", async ({ page }) => {
  await page.goto("/admin/directo");
  await expect(page.getByText("Abre el directo desde la ficha del partido")).toBeVisible({
    timeout: 30000,
  });
});

test("una nota libre se apunta, sale en la lista y en el cierre, y no cuenta como gol", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await abrir(page);
  const marcador = await page.getByLabel("Marcador").textContent();
  await page.getByRole("button", { name: "Nota", exact: true }).click();
  const hoja = page.getByRole("dialog");
  const guardar = hoja.getByRole("button", { name: "Guardar", exact: true });
  await expect(guardar).toBeDisabled();
  await hoja.getByLabel("Nota", { exact: true }).fill("El 4 rival se queja del tobillo");
  await hoja.getByLabel("Minuto").fill("33");
  await guardar.click();
  await expect(hoja).toBeHidden();

  const lista = page.getByRole("list", { name: "Lo apuntado" });
  const fila = lista.getByRole("listitem").filter({ hasText: "El 4 rival se queja del tobillo" });
  await expect(fila).toContainText("33'");
  await expect(fila).not.toContainText("Nosotros");
  await expect(page.getByLabel("Marcador")).toHaveText(marcador ?? "");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  if (process.env.STUDIO_CAPTURA_CIERRE === "1") {
    const ruta = join(mkdtempSync(join(tmpdir(), "santiso-nota-")), "libreta-nota.png");
    await page.screenshot({ path: ruta, fullPage: true });
    console.log(ruta);
  }

  // Un gol con comentario lo enseña al lado.
  await page.getByRole("button", { name: "Gol", exact: true }).click();
  await page.getByRole("dialog").getByLabel("Nota (opcional)").fill("de cabeza");
  await page.getByRole("dialog").getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(lista.getByRole("listitem").filter({ hasText: "de cabeza" })).toHaveCount(1);

  await page.reload();
  await expect(fila).toBeVisible({ timeout: 30000 });
  await page.getByRole("tab", { name: "Para cerrar el acta" }).click();
  const cierre = page.getByRole("region", { name: "Para cerrar el acta" });
  await expect(cierre.getByRole("list", { name: "Notas" })).toContainText(
    "El 4 rival se queja del tobillo",
  );
});

test("nota rápida editable y copia del cierre", async ({page,context}) => {
  await abrir(page);
  await page.getByLabel("Nota rápida").fill("Revisar el dorsal");
  await page.getByRole("button",{name:"Apuntar nota"}).click();
  await page.getByRole("button",{name:/Revisar el dorsal/}).click();
  await page.getByRole("dialog").getByLabel("Nota",{exact:true}).fill("Dorsal confirmado");
  await page.getByRole("dialog").getByRole("button",{name:"Guardar"}).click();
  await page.getByRole("tab",{name:"Para cerrar el acta"}).click();
  await context.grantPermissions(["clipboard-read","clipboard-write"]);
  await page.getByRole("button",{name:"Copiar resumen"}).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("Dorsal confirmado");
});
