import { expect, test, type Page } from "@playwright/test";

/**
 * Calendario escribiendo de verdad sobre la base de juguete de `sembrar.ts`, en su propia
 * competición («Copa Calendario», Veteranos) para no mover los recuentos de otras pruebas.
 * Van en orden y comparten estado: es un recorrido por todo lo que la pantalla guarda.
 */
test.describe.configure({ mode: "serial" });

const partido = (page: Page, local: string, visitante: string) =>
  page.getByRole("region", { name: `${local} - ${visitante}` });
const opciones = async (page: Page, etiqueta: string) =>
  page.getByLabel(etiqueta, { exact: true }).locator("option").allTextContents();

async function confirmar(page: Page) {
  await page
    .getByRole("dialog", { name: "Confirmar acción" })
    .getByRole("button", { name: "Confirmar" })
    .click();
}

async function abrir(page: Page, jornada = "Jornada 1") {
  await page.goto("/admin/calendario?categoria=Veteranos");
  const competicion = page.getByLabel("Competición", { exact: true });
  await expect(competicion).toBeVisible({ timeout: 30000 });
  await competicion.selectOption({ label: "Copa Calendario" });
  const selector = page.getByLabel("Jornada", { exact: true });
  await expect(selector.locator("option", { hasText: jornada })).toHaveCount(1, {
    timeout: 30000,
  });
  await selector.selectOption({ label: jornada });
  await expect(page).toHaveURL(/jornada=/);
}

test("la jornada sembrada enseña su partido y la selección sobrevive a recargar", async ({
  page,
}) => {
  await abrir(page);
  await expect(partido(page, "Norte Calendario", "Sur Calendario")).toBeVisible();

  await page.reload();
  await expect(page.getByLabel("Competición", { exact: true })).toHaveValue(/.+/, {
    timeout: 30000,
  });
  await expect(
    page.getByLabel("Competición", { exact: true }).locator("option:checked"),
  ).toHaveText("Copa Calendario");
  await expect(partido(page, "Norte Calendario", "Sur Calendario")).toBeVisible();
});

test("añadir partido no ofrece equipos que ya juegan y guarda el nuevo", async ({ page }) => {
  await abrir(page);
  // Norte y Sur ya juegan en la jornada 1: ni siquiera se ofrecen.
  for (const lado of ["Local", "Visitante"]) {
    const nombres = await opciones(page, lado);
    expect(nombres.join()).not.toMatch(/Norte Calendario|Sur Calendario/);
  }

  const alta = page.getByRole("region", { name: "Añadir partido" });
  await alta.getByLabel("Local", { exact: true }).selectOption({ label: "Leste Calendario" });
  // Elegido el local, no se ofrece como visitante: un equipo no juega contra sí mismo.
  expect((await opciones(page, "Visitante")).join()).not.toContain("Leste Calendario");
  await alta.getByLabel("Visitante", { exact: true }).selectOption({ label: "Oeste Calendario" });
  await alta.getByLabel("Campo", { exact: true }).selectOption({ label: "Campo Calendario" });
  await alta.getByRole("button", { name: "Añadir partido" }).click();
  await expect(partido(page, "Leste Calendario", "Oeste Calendario")).toBeVisible();

  await abrir(page);
  await expect(partido(page, "Leste Calendario", "Oeste Calendario")).toBeVisible();
});

test("editar marcador y estado se guarda", async ({ page }) => {
  await abrir(page);
  const fila = partido(page, "Norte Calendario", "Sur Calendario");
  await fila.getByLabel("Goles de Norte Calendario").fill("2");
  await fila.getByLabel("Goles de Sur Calendario").fill("1");
  await fila.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(page.getByText("Cambios guardados")).toBeVisible();
  await fila.getByLabel("Estado", { exact: true }).selectOption("finalizado");

  await abrir(page);
  const recargada = partido(page, "Norte Calendario", "Sur Calendario");
  await expect(recargada.getByLabel("Goles de Norte Calendario")).toHaveValue("2");
  await expect(recargada.getByLabel("Goles de Sur Calendario")).toHaveValue("1");
  await expect(recargada.getByLabel("Estado", { exact: true })).toHaveValue("finalizado");
});

test("crear una jornada y marcar y quitar un descanso", async ({ page }) => {
  await abrir(page);
  await page.getByRole("button", { name: "Jornadas…" }).click();
  const dialogo = page.getByRole("dialog", { name: "Jornadas" });
  await dialogo.getByLabel("Número de jornada").fill("2");
  await dialogo.getByRole("button", { name: "Crear jornada" }).click();
  await expect(page.getByText("Jornada creada")).toBeVisible();
  await dialogo.getByRole("button", { name: "Cerrar" }).click();

  await abrir(page, "Jornada 2");
  const descansos = page.getByRole("region", { name: "Descansos" });
  await descansos
    .getByLabel("Equipo que descansa", { exact: true })
    .selectOption({ label: "Norte Calendario" });
  await descansos.getByRole("button", { name: "Marcar descanso" }).click();
  await expect(descansos.getByText("Norte Calendario")).toBeVisible();
  // Quien descansa no se ofrece para jugar.
  expect((await opciones(page, "Local")).join()).not.toContain("Norte Calendario");

  await descansos.getByRole("button", { name: "Quitar descanso de Norte Calendario" }).click();
  await confirmar(page);
  await expect(page.getByText("Descanso eliminado")).toBeVisible();
  await abrir(page, "Jornada 2");
  // Vuelve a ofrecerse en el desplegable, pero ya no figura como descanso.
  await expect(
    page
      .getByRole("region", { name: "Descansos" })
      .getByText("Ningún equipo descansa en esta jornada."),
  ).toBeVisible();
});

test("crear en lote las jornadas que faltan", async ({ page }) => {
  await abrir(page);
  await page.getByRole("button", { name: "Jornadas…" }).click();
  const dialogo = page.getByRole("dialog", { name: "Jornadas" });
  await dialogo.getByLabel("Crear hasta la jornada").fill("4");
  await dialogo.getByRole("button", { name: "Crear las que falten" }).click();
  await expect(page.getByText("Generadas 2 jornadas faltantes")).toBeVisible();

  await abrir(page);
  expect(await opciones(page, "Jornada")).toEqual([
    expect.stringContaining("Jornada 1"),
    expect.stringContaining("Jornada 2"),
    expect.stringContaining("Jornada 3"),
    expect.stringContaining("Jornada 4"),
  ]);
});

test("borrar un partido y borrar una jornada piden confirmación", async ({ page }) => {
  await abrir(page);
  await page.getByRole("button", { name: "Borrar Leste Calendario - Oeste Calendario" }).click();
  await confirmar(page);
  await expect(page.getByText("Partido eliminado")).toBeVisible();
  await abrir(page);
  await expect(partido(page, "Leste Calendario", "Oeste Calendario")).toHaveCount(0);

  await abrir(page, "Jornada 4");
  await page.getByRole("button", { name: "Borrar jornada" }).click();
  await confirmar(page);
  await expect(page.getByText("Jornada borrada")).toBeVisible();
  await abrir(page);
  expect((await opciones(page, "Jornada")).join()).not.toContain("Jornada 4");
});

test("las zonas se editan en Clasificación y la tabla las pinta al guardar", async ({ page }) => {
  await page.goto("/admin/clasificacion?categoria=Veteranos");
  await page.getByLabel("Competición", { exact: true }).selectOption({ label: "Copa Calendario" });
  // Cambiar de competición remonta la pantalla: abrir antes puede usar la instancia anterior.
  await expect(
    page
      .getByRole("table", { name: "Clasificación de Copa Calendario", exact: true })
      .getByRole("cell", { name: "Norte Calendario", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Zonas de la clasificación" }).click();
  const dialogo = page.getByRole("dialog", { name: "Zonas de la clasificación" });
  await dialogo.getByRole("button", { name: "Añadir zona" }).click();
  await dialogo.getByLabel("Nombre de la zona 1").fill("Ascenso ficticio");
  await dialogo.getByLabel("Hasta el puesto (zona 1)").fill("2");
  await dialogo.getByRole("button", { name: "Guardar zonas" }).click();
  await expect(page.getByText("Zonas guardadas")).toBeVisible();
  await expect(dialogo).toHaveCount(0);
  await expect(
    page.getByRole("list", { name: "Zonas de la clasificación" }).getByText(/Ascenso ficticio/),
  ).toBeVisible();
});

test("los accesos a temporadas y competiciones llevan a su pantalla", async ({ page }) => {
  await abrir(page);
  await expect(page.getByRole("link", { name: "Gestionar temporadas" })).toHaveAttribute(
    "href",
    /\/admin\/temporadas/,
  );
  await expect(page.getByRole("link", { name: "Gestionar competiciones" })).toHaveAttribute(
    "href",
    /\/admin\/equipos/,
  );
});

test.describe("con la hora de Madrid", () => {
  // La prueba corre en la zona del club y guarda una hora de invierno (tras el 25/10) para
  // comprobar que el cambio de hora no la mueve.
  test.use({ timezoneId: "Europe/Madrid" });
  test("«Partidos del Santiso» lista la temporada entera y guarda la hora", async ({ page }) => {
    await abrir(page);
    await page.getByRole("button", { name: "Partidos del Santiso" }).click();
    await expect(page).toHaveURL(/vista=santiso/);
    const lista = page.getByRole("region", { name: "Partidos del Santiso" });
    const fila = lista.getByRole("region", { name: "Norte Calendario - Sur Calendario" });
    await expect(fila).toBeVisible({ timeout: 30000 });
    await expect(fila.getByText("Jornada 1", { exact: true })).toBeVisible();
    // Solo los del club: el partido de Leste y Oeste no sale.
    await expect(lista.getByRole("region", { name: /Leste Calendario/ })).toHaveCount(0);

    const campoFecha = fila.getByLabel("Fecha y hora", { exact: true });
    await campoFecha.fill("2026-11-15T19:00");
    // Con la máquina cargada, pulsar «Guardar» antes de que el campo registre el valor guarda
    // la fila sin cambios (y avisa de que se guardó): se espera a que el valor esté puesto.
    await expect(campoFecha).toHaveValue("2026-11-15T19:00");
    await fila.getByRole("button", { name: "Guardar", exact: true }).click();
    await expect(page.getByText("Cambios guardados")).toBeVisible();

    await page.reload();
    const recargada = page
      .getByRole("region", { name: "Partidos del Santiso" })
      .getByRole("region", { name: "Norte Calendario - Sur Calendario" });
    await expect(recargada.getByLabel("Fecha y hora", { exact: true })).toHaveValue(
      "2026-11-15T19:00",
      { timeout: 30000 },
    );
  });
});

test("el marcador sin guardar bloquea sección, categoría y atrás", async ({ page }) => {
  await abrir(page);
  // Deja una entrada de historial del propio Studio antes de ensayar Atrás.
  await page.getByRole("button", { name: "Partidos del Santiso", exact: true }).click();
  await expect(page).toHaveURL(/vista=santiso/);
  await page.getByRole("button", { name: "Por jornada", exact: true }).click();
  await expect(page).not.toHaveURL(/vista=santiso/);
  await expect(page.getByRole("button", { name: "Guardar", exact: true }).first()).toBeVisible();
  await expect(page).toHaveURL(/jornada=/);
  const destino = page.url();
  const score = page.locator('input[type="number"]').first();
  await score.fill("17");
  page.on("dialog", (dialog) => dialog.dismiss());
  for (const navegar of [
    () =>
      page
        .getByRole("navigation", { name: "Navegación principal" })
        .getByRole("link", { name: "Plantilla", exact: true })
        .click(),
    () =>
      page
        .getByRole("group", { name: "Categoría deportiva" })
        .getByRole("button", { name: "Senior", exact: true })
        .click(),
    () => page.evaluate(() => window.history.back()),
  ]) {
    const aviso = page.waitForEvent("dialog");
    await navegar();
    await aviso;
    await expect(page).toHaveURL(destino);
    await expect(score).toHaveValue("17");
  }
  await page.route("**/admin/calendario**", (route) =>
    route.request().method() === "POST" ? route.abort() : route.continue(),
  );
  await page.getByRole("button", { name: "Guardar", exact: true }).first().click();
  await expect(
    page.getByText(
      "No se pudieron guardar todos los cambios. Revisa el partido y vuelve a intentarlo.",
    ),
  ).toBeVisible();
  await expect(score).toHaveValue("17");
});

test("pulsar la sección actual conserva la guardia", async ({ page }) => {
  await abrir(page);
  await expect(page).toHaveURL(/jornada=/);
  const marcador = page.locator('input[type="number"]').first();
  await expect(marcador).toBeVisible();
  const nuevo = (await marcador.inputValue()) === "17" ? "18" : "17";
  await marcador.fill(nuevo);
  let dialogs = 0;
  page.on("dialog", async (dialog) => {
    dialogs++;
    await dialog.dismiss();
  });
  await page.getByRole("link", { name: "Amistosos y torneos", exact: true }).click();
  expect(dialogs).toBe(0);
  await page.getByRole("link", { name: "Plantilla", exact: true }).click();
  await expect.poll(() => dialogs).toBe(1);
  await expect(marcador).toHaveValue(nuevo);
});
