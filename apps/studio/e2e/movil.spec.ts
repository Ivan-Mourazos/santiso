import { expect, test, type Page } from "@playwright/test";

const SECCIONES = [
  "inicio",
  "partidos",
  "federacion",
  "calendario",
  "clasificacion",
  "estadisticas",
  "liga",
  "jugadores",
  "tecnicos",
  "directiva",
  "multas",
  "alineacion",
  "carteles",
  "equipos",
  "patrocinadores",
  "temporadas",
  "ajustes-graficos",
  "usuarios",
] as const;

async function abrir(page: Page, seccion: string) {
  // Solo consulta. No se pulsa ninguna acción que guarde en la base real.
  await page.goto(`/admin/${seccion}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByText(/^(Preparando sección|Cargando sección)…$/)).toBeHidden();
  await page.waitForLoadState("networkidle");
}

async function comprobarAncho(page: Page) {
  const medidas = await page.evaluate(() => ({
    viewport: innerWidth,
    documento: document.documentElement.scrollWidth,
    cuerpo: document.body.scrollWidth,
    contenido: document.querySelector("main")!.scrollWidth,
    anchoContenido: document.querySelector("main")!.clientWidth,
  }));
  expect(medidas.documento).toBeLessThanOrEqual(medidas.viewport);
  expect(medidas.cuerpo).toBeLessThanOrEqual(medidas.viewport);
  expect(medidas.contenido).toBeLessThanOrEqual(medidas.anchoContenido);
}

for (const seccion of SECCIONES) {
  test(`${seccion}: sin desbordamiento ni errores de consola`, async ({ page, browserName }) => {
    const errores: string[] = [];
    page.on("pageerror", (error) => errores.push(error.message));
    page.on("console", (mensaje) => {
      if (mensaje.type() !== "error") return;
      const texto = mensaje.text();
      // WebKit saca como errores los avisos de la CSP en ensayo (`Report-Only`), que no
      // bloquea nada. Una CSP obligatoria o una excepción de la página siguen haciendo fallar.
      if (browserName === "webkit" && (
        texto.startsWith("[Report Only] ") ||
        texto === "The Content Security Policy directive 'frame-ancestors' is ignored when delivered in a report-only policy." ||
        (texto.startsWith("The Content Security Policy '") &&
         texto.includes("was delivered in report-only mode, but does not specify a 'report-to'"))
      )) return;
      errores.push(texto);
    });
    await abrir(page, seccion);
    await comprobarAncho(page);
    expect(errores).toEqual([]);
  });
}

for (const ancho of [360, 390]) {
  test(`calendario: tarjetas y campos táctiles a ${ancho}px`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 844 });
    await abrir(page, "calendario");
    await comprobarAncho(page);
    // Cada partido es una tarjeta plegada: marcador a la vista y el resto al desplegar.
    const partido = page.locator("main section[data-abierta]").first();
    if ((await partido.count()) > 0) {
      expect((await partido.boundingBox())!.height).toBeLessThanOrEqual(170);
      await expect(partido.getByLabel("Campo", { exact: true })).toBeHidden();
      await partido.getByRole("button", { name: /^Ver campo, fecha y estado de / }).click();
      await expect(partido.getByLabel("Campo", { exact: true })).toBeVisible();
      await expect(partido.getByLabel("Fecha y hora", { exact: true })).toBeVisible();
    }
    const controles = page.locator("main input:visible, main select:visible, main button:visible");
    for (const control of await controles.all()) {
      const rect = (await control.boundingBox())!;
      expect(rect.width).toBeGreaterThanOrEqual(44);
      expect(rect.height).toBeGreaterThanOrEqual(44);
      expect(rect.x).toBeGreaterThanOrEqual(0);
      expect(rect.x + rect.width).toBeLessThanOrEqual(ancho + 1);
      if (await control.evaluate((el) => el.matches("input, select"))) {
        expect(
          await control.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
        ).toBeGreaterThanOrEqual(16);
      }
    }
  });
}

for (const ancho of [360, 390]) {
  test(`marco táctil y barra inferior a ${ancho}px`, async ({ page, browserName }) => {
    // Las capturas consecutivas pueden cerrar WebKit en Windows. Aquí se mide el marco táctil.
    if (browserName === "webkit" && process.platform === "win32") {
      await page.emulateMedia({ reducedMotion: "reduce" });
    }
    await page.setViewportSize({ width: ancho, height: 844 });
    await abrir(page, "equipos");
    const menuButton = page
      .getByRole("navigation", { name: "Accesos rápidos" })
      .getByRole("link", { name: "Inicio", exact: true });
    const menuBox = (await menuButton.boundingBox())!;
    expect(menuBox.height).toBeGreaterThanOrEqual(44);
    expect(menuBox.y).toBeGreaterThan(650);
    // La barra va pegada abajo, de lado a lado y translúcida (estilo G): 92 % de fondo y lo de
    // debajo desenfocado, para que el contenido no se lea a través de ella.
    const barra = await menuButton.evaluate((boton) => {
      const caja = boton.parentElement!;
      const rect = caja.getBoundingClientRect();
      return {
        izquierda: rect.left,
        derecha: rect.right,
        fondo: rect.bottom,
        color: getComputedStyle(caja).backgroundColor,
        desenfoque: getComputedStyle(caja).backdropFilter,
      };
    });
    expect(barra.izquierda).toBe(0);
    expect(barra.derecha).toBe(ancho);
    expect(barra.fondo).toBe(844);
    const alfa = Number(/,\s*([\d.]+)\)$/.exec(barra.color)?.[1] ?? 1);
    expect(alfa).toBeGreaterThanOrEqual(0.9);
    expect(barra.desenfoque).toContain("blur");
    const categories = page.getByRole("group", { name: "Categoría deportiva" });
    for (const category of ["Senior", "Veteranos"]) {
      expect(
        (await categories.getByRole("button", { name: category }).boundingBox())!.height,
      ).toBeGreaterThanOrEqual(44);
    }
    const campo = page.getByLabel("Buscar equipo", { exact: true });
    expect((await campo.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(
      await campo.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
    ).toBeGreaterThanOrEqual(16);
    // Equipo abre siempre Plantilla del Senior y su subbarra permite ir a Convocatoria de un toque.
    const equipo = page
      .getByRole("navigation", { name: "Accesos rápidos" })
      .getByRole("button", { name: "Equipo", exact: true });
    await expect(equipo).not.toHaveAttribute("aria-haspopup");
    await equipo.tap();
    await expect(page).toHaveURL(/\/admin\/jugadores$/);
    const subnavEquipo = page.getByRole("navigation", { name: "Equipo", exact: true });
    await subnavEquipo.getByRole("link", { name: "Convocatoria", exact: true }).tap();
    await expect(page).toHaveURL(/\/admin\/convocatoria$/);
    await menuButton.tap();
    await expect(page).toHaveURL(/\/admin\/inicio$/);
  });
}

for (const ancho of [360, 390]) {
  test(`clasificación: columnas, detalle y borrador de zonas a ${ancho}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: ancho, height: 844 });
    await abrir(page, "clasificacion");
    const tabla = page.getByRole("table", { name: /^Clasificación de / });
    await expect(tabla).toBeVisible();
    // La competición predeterminada puede ser una copa que todavía no ha empezado.
    const conResultados = tabla.locator("tbody tr").filter({
      has: page.locator("td:nth-child(5)").filter({ hasText: /^[1-9]\d*$/ }),
    });
    const competicion = page.getByRole("combobox", { name: "Competición", exact: true });
    if (!(await conResultados.count()) && (await competicion.count())) {
      const { actual, opciones } = await competicion.evaluate((el: HTMLSelectElement) => ({
        actual: el.value,
        opciones: [...el.options].map((opcion) => ({ id: opcion.value, nombre: opcion.text })),
      }));
      for (const { id, nombre } of opciones) {
        if (id === actual) continue;
        await competicion.selectOption(id);
        await expect(page.getByRole("table", { name: `Clasificación de ${nombre}` })).toBeVisible();
        await expect(tabla).not.toHaveAttribute("aria-busy", "true");
        if (await conResultados.count()) break;
      }
    }
    await expect(tabla.getByRole("columnheader")).toHaveText([
      "#",
      "Escudo",
      "Equipo",
      "PTS",
      "PJ",
    ]);
    const detalle = conResultados.first().getByRole("button", { name: /^Ver estadísticas de / });
    // Tocar un equipo abre su ficha en una hoja: números, forma, lo que le queda y goleadores.
    await detalle.click();
    const ficha = page.getByRole("dialog");
    await expect(ficha.getByRole("region", { name: /^Estadísticas de / })).toContainText(
      "Goles a favor",
    );
    await expect(ficha.getByRole("region", { name: "Últimos resultados" })).toBeVisible();
    await comprobarAncho(page);
    await ficha.getByRole("button", { name: "Cerrar ficha" }).click();
    await expect(ficha).toBeHidden();
    await page.getByRole("button", { name: "Zonas de la clasificación", exact: true }).click();
    const dialogo = page.getByRole("dialog", { name: "Zonas de la clasificación", exact: true });
    // Solo borrador local: no se pulsa Guardar zonas contra datos reales.
    await dialogo.getByRole("button", { name: "Añadir zona", exact: true }).click();
    const rect = (await dialogo.boundingBox())!;
    expect(rect.width).toBeLessThanOrEqual(ancho);
    for (const control of await dialogo
      .locator("input:visible, select:visible, button:visible")
      .all()) {
      const box = (await control.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.x + box.width).toBeLessThanOrEqual(ancho + 1);
    }
    await dialogo.getByRole("button", { name: "Cancelar", exact: true }).click();
    await page
      .getByRole("dialog", { name: "Confirmar acción" })
      .getByRole("button", { name: "Confirmar" })
      .click();
    await expect(dialogo).toBeHidden();
    await comprobarAncho(page);
  });
}

test("categoría conserva contexto y diálogo de edición cabe en móvil", async ({ page }) => {
  await abrir(page, "equipos");
  await page.getByRole("button", { name: "Veteranos", exact: true }).click();
  await expect(page).toHaveURL(/categoria=Veteranos/);
  await expect(page.getByRole("button", { name: "Veteranos", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // En el móvil, crear equipo va bajo «Más opciones»: los equipos llegan de la federación.
  await page.getByRole("button", { name: "Más opciones", exact: true }).click();
  await page.getByRole("button", { name: "Crear equipo", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Crear equipo", exact: true });
  await expect(dialog).toBeVisible();
  const { height } = page.viewportSize()!;
  // La hoja ya es visible mientras se desliza desde abajo.
  await expect
    .poll(async () => {
      const box = await dialog.boundingBox();
      return box ? box.y + box.height : Infinity;
    })
    .toBeLessThanOrEqual(height);
  const box = (await dialog.boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(370);
  expect(box.height).toBeGreaterThanOrEqual(height - 24);
  expect(box.x).toBeGreaterThanOrEqual(0);
  const campo = dialog.getByRole("textbox").first();
  expect(
    await campo.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
  ).toBeGreaterThanOrEqual(16);
  await dialog.getByRole("button", { name: "Cancelar", exact: true }).click();
  await expect(dialog).toBeHidden();
});

for (const ancho of [360, 390]) {
  test(`Plantilla conserva orden y métricas al volver de la ficha a ${ancho}px`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 844 });
    await abrir(page, "jugadores");
    const tabla = page.getByRole("table",{name:/Plantilla Senior/});
    await expect(tabla).toBeVisible();
    const orden = page.getByRole("button", { name: "Goles", exact: true });
    await orden.click();
    await expect(orden).toHaveAttribute("aria-pressed", "true");
    await expect(page).toHaveURL(/orden=Goles/);
    const fila = tabla.locator("tbody tr").first();
    expect((await fila.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await fila.getByRole("link").click();
    await expect(page.getByRole("article")).toBeVisible();
    await expect(page).toHaveURL(/\/admin\/jugador\?/);
    await page.goBack();
    await expect(page).toHaveURL(/\/admin\/jugadores\?.*orden=Goles/);
    await expect(orden).toHaveAttribute("aria-pressed", "true");
    await comprobarAncho(page);
  });
}

for (const ancho of [360, 390]) {
  test(`federación: jornadas, botones y temporadas pasadas caben a ${ancho}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: ancho, height: 844 });
    await abrir(page, "federacion");
    const jornadas = page.getByRole("region", { name: "Jornadas", exact: true });
    await jornadas.locator("summary").first().click({ timeout: 30000 });
    await expect(jornadas.locator("details[data-estado]").first()).toBeVisible({ timeout: 30000 });
    // Se abre la primera jornada para ver sus partidos. Ningún «Traer»: saldría a la red.
    await jornadas.locator("details[data-estado] > summary").first().click();
    await page.locator("main details:not([open]) > summary").filter({ hasText: "Enlaces" }).click();
    for (const control of await page.locator("main input:visible, main button:visible").all()) {
      const caja = (await control.boundingBox())!;
      expect(Math.round(caja.height)).toBeGreaterThanOrEqual(44);
      expect(caja.x + caja.width).toBeLessThanOrEqual(ancho + 1);
    }
    await comprobarAncho(page);
  });
}

for (const ancho of [360, 390]) {
  test(`equipos: fila compacta con escudo y partidos a ${ancho}px`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 844 });
    await abrir(page, "equipos");
    const fila = page
      .getByRole("table", { name: /^Equipos / })
      .locator("tbody tr")
      .first();
    await expect(fila).toBeVisible();
    const escudo = (await fila.locator("td:first-child > *").boundingBox())!;
    // El escudo no se toca: basta con que se reconozca. La fila entera es una línea.
    expect(escudo.width).toBeGreaterThanOrEqual(36);
    expect(escudo.height).toBeGreaterThanOrEqual(36);
    expect((await fila.boundingBox())!.height).toBeLessThanOrEqual(64);
    // Las competiciones de cada equipo no caben en la lista: están en el editor.
    await expect(fila.locator("td:nth-child(4)")).toBeHidden();
    for (const boton of await fila.getByRole("button").all()) {
      const caja = (await boton.boundingBox())!;
      expect(Math.round(caja.width)).toBeGreaterThanOrEqual(44);
      expect(Math.round(caja.height)).toBeGreaterThanOrEqual(44);
    }
    await expect(fila.locator("td:nth-child(3)")).toHaveAttribute("aria-label", /^Partidos: \d+$/);
    expect(
      await fila
        .locator("td:nth-child(3)")
        .evaluate((el) => getComputedStyle(el, "::before").content),
    ).toBe('"Partidos: "');
    await page.getByLabel("Buscar equipo", { exact: true }).fill("zzz-sin-coincidencias");
    await expect(page.getByLabel("Buscar equipo", { exact: true })).toBeVisible();
    await comprobarAncho(page);
  });

  test(`patrocinadores: enlaces y orden táctiles a ${ancho}px`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 844 });
    await abrir(page, "patrocinadores");
    const tabla = page.getByRole("table", { name: "Patrocinadores y logos" });
    // Una línea por ficha: la web no se enseña en la lista (está en el editor) y las acciones
    // son iconos que se pueden tocar.
    const fila = tabla.locator("tbody tr").first();
    expect((await fila.boundingBox())!.height).toBeLessThanOrEqual(64);
    await expect(tabla.getByRole("link")).toHaveCount(0);
    for (const boton of await fila.getByRole("button").all()) {
      const caja = (await boton.boundingBox())!;
      expect(Math.round(caja.width)).toBeGreaterThanOrEqual(44);
      expect(Math.round(caja.height)).toBeGreaterThanOrEqual(44);
    }
    const orden = page.getByRole("list", { name: "Orden de los logos" });
    await expect(orden).toBeVisible();
    for (const boton of await orden.getByRole("button").all()) {
      const rect = (await boton.boundingBox())!;
      expect(rect.width).toBeGreaterThanOrEqual(44);
      expect(rect.height).toBeGreaterThanOrEqual(44);
    }
    await page.getByLabel("Buscar", { exact: true }).fill("zzz-sin-coincidencias");
    await expect(page.getByLabel("Buscar", { exact: true })).toBeVisible();
    await comprobarAncho(page);
  });
}

for (const ancho of [360, 390]) {
  for (const seccion of ["tecnicos", "directiva"]) {
    test(`${seccion}: fila compacta con dato principal y foto a ${ancho}px`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: 844 });
      await abrir(page, seccion);
      const fila = page.locator("main table tbody tr").first();
      await expect(fila).toBeVisible();
      const foto = fila.locator("td:first-child > *").first();
      const imagen = (await foto.boundingBox())!;
      // La foto no se toca: basta con que se reconozca. La fila entera es una línea.
      expect(imagen.width).toBeGreaterThanOrEqual(36);
      expect(imagen.height).toBeGreaterThanOrEqual(36);
      expect((await fila.boundingBox())!.height).toBeLessThanOrEqual(64);
      for (const boton of await fila.getByRole("button").all()) {
        const caja = (await boton.boundingBox())!;
        expect(Math.round(caja.width)).toBeGreaterThanOrEqual(44);
        expect(Math.round(caja.height)).toBeGreaterThanOrEqual(44);
      }
      const nombre = (await fila.locator("td:nth-child(2)").boundingBox())!;
      expect(nombre.x - (imagen.x + imagen.width)).toBeLessThanOrEqual(20);
      const buscar = page.getByLabel("Buscar", { exact: true });
      await buscar.fill("zzz-sin-coincidencias");
      await expect(buscar).toBeVisible();
      await comprobarAncho(page);
    });
  }
}

test.describe("formularios móviles también con puntero preciso", () => {
  test.use({ hasTouch: false, isMobile: false });
  for (const ancho of [360, 390]) {
    test(`temporadas: crear y activar accesibles a ${ancho}px`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: 844 });
      await abrir(page, "temporadas");
      const nombre = page.getByLabel("Nombre de temporada", { exact: true });
      expect((await nombre.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(
        await nombre.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
      ).toBeGreaterThanOrEqual(16);
      for (const boton of await page.locator("main button").all()) {
        expect((await boton.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
      await comprobarAncho(page);
    });
    test(`ajustes: selector y enlaces táctiles a ${ancho}px`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: 844 });
      await abrir(page, "ajustes-graficos");
      const selectores = page.locator("main [data-file-trigger]");
      expect(await selectores.count()).toBeGreaterThan(0);
      for (const selector of await selectores.all()) {
        expect((await selector.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
      for (const control of await page.locator("main button, main a").all()) {
        expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
      await comprobarAncho(page);
    });
  }
});
