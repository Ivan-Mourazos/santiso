import { expect, test, type Locator, type Page } from "@playwright/test";

// Todas las interacciones de escritura usan la base temporal de la configuración escritura.
const LOCAL = "U.D. Santiso de Proba Móbil con Nome Moi Longo";
const VISITANTE = "Rival de Consulta Móbil con Nome Moi Longo";
test.use({
  viewport: { width: 390, height: 844 },
  timezoneId: "Europe/Madrid",
  hasTouch: true,
  isMobile: true,
});

test("los enlaces antiguos abren Veteranos y conservan la temporada", async ({ page, request }) => {
  const respuesta = await request.get(
    "/admin/jugadores?categoria=Veteranos&temporada=temporada-anterior",
    { maxRedirects: 0 },
  );
  expect(respuesta.status()).toBe(307);
  const destino = new URL(respuesta.headers().location!, respuesta.url());
  expect(destino.pathname).toBe("/admin/veteranos");
  expect(destino.searchParams.get("temporada")).toBe("temporada-anterior");

  await page.goto("/admin/veteranos");
  await expect(page.getByRole("heading", { name: "Plantilla de Veteranos", level: 1 })).toBeVisible();
  await expect(
    page.getByRole("group", { name: "Categoría deportiva" }).getByRole("button", { name: "Veteranos" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("navigation", { name: "Liga" }).getByRole("link", { name: "Clasificación" }),
  ).toHaveAttribute("href", "/admin/clasificacion?categoria=Veteranos");
  await expect(page.getByRole("main").getByRole("link", { name: "Archivo de temporadas" }))
    .toHaveAttribute("href", "/admin/archivo?categoria=Veteranos");
  await page.getByRole("button", { name: "Senior", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/partidos(?:\?|$)/);
  await expect(page.getByRole("button", { name: "Senior", exact: true })).toHaveAttribute("aria-pressed", "true");
});

/** Elige temporada y competición; donde van en la hoja de filtros, la abre y la cierra. */
async function elegirConsulta(page: Page, enHoja: boolean) {
  const abrirHoja = page.getByRole("button", { name: /^Filtros: / });
  const hoja = page.getByRole("dialog", { name: "Filtros" });
  const zona = enHoja ? hoja : page;
  if (enHoja) await abrirHoja.click();
  await zona.getByLabel("Temporada", { exact: true }).selectOption({ label: "2025/26" });
  if (enHoja) {
    // En Calendario cambiar de temporada recarga la sección y la hoja se cierra: se reabre.
    await expect(page.getByRole("button", { name: /^Filtros: 2025\/26/ })).toBeAttached();
    if (!(await hoja.isVisible())) await abrirHoja.click();
  }
  const competicion = zona.getByLabel("Competición", { exact: true });
  await expect(competicion.locator("option", { hasText: "Copa Móvil Consulta" })).toHaveCount(1);
  await competicion.selectOption({ label: "Copa Móvil Consulta" });
  if (enHoja) {
    await hoja.getByRole("button", { name: "Listo" }).click();
    // La hoja sale con una transición: hasta que acaba sigue contando como visible.
    await expect(hoja).toBeHidden();
  }
}

async function abrirConsulta(page: Page, seccion: string) {
  await page.goto(`/admin/${seccion}?categoria=Veteranos`);
  await elegirConsulta(page, seccion === "calendario" || seccion === "estadisticas");
}

async function comprobarControles(page: Page, contenedor: Locator) {
  for (const control of await contenedor
    .locator("input:visible, select:visible, button:visible, a:visible")
    .all()) {
    // Un control puede desaparecer entre la lista y la medida (la sección se re-pinta al
    // llegar los datos): si ya no se ve, no hay nada que medir.
    const rect = await control.boundingBox();
    if (!rect) continue;
    expect(rect.width).toBeGreaterThanOrEqual(44);
    expect(rect.height).toBeGreaterThanOrEqual(44);
    expect(rect.x).toBeGreaterThanOrEqual(0);
    expect(rect.x + rect.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
    if (await control.evaluate((el) => el.matches("input, select"))) {
      expect(
        await control.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
      ).toBeGreaterThanOrEqual(16);
    }
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize()!.width,
  );
}

test("calendario móvil guarda marcador, campo y fecha y mantiene tarjeta con contexto", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 844 });
  await abrirConsulta(page, "calendario");
  const tarjeta = page.getByRole("region", { name: `${LOCAL} - ${VISITANTE}`, exact: true });
  await expect(tarjeta).toBeVisible();
  await comprobarControles(page, tarjeta);
  await comprobarControles(page, page.getByRole("region", { name: "Qué se ve", exact: true }));
  // Campo, fecha y estado están plegados: se despliegan para editarlos.
  await tarjeta.getByRole("button", { name: /^Ver campo, fecha y estado de / }).click();
  await comprobarControles(page, tarjeta);
  const goles = tarjeta.getByLabel(`Goles de ${LOCAL}`);
  const originales = await goles.inputValue();
  const nuevos = originales === "2" ? "3" : "2";
  await goles.fill(nuevos);
  await tarjeta
    .getByLabel("Campo", { exact: true })
    .selectOption({ label: "Campo de Consulta Móbil con Nome Moi Longo" });
  await tarjeta.getByLabel("Fecha y hora", { exact: true }).fill("2025-11-02T17:30");
  await tarjeta.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(page.getByText("Cambios guardados", { exact: true })).toBeVisible();
  await page.reload();
  await expect(goles).toHaveValue(nuevos);
  await expect(tarjeta.getByLabel("Fecha y hora", { exact: true })).toHaveValue("2025-11-02T17:30");
  await expect(tarjeta.getByLabel("Campo", { exact: true }).locator("option:checked")).toHaveText(
    "Campo de Consulta Móbil con Nome Moi Longo",
  );
  await page.getByRole("button", { name: "Partidos del Santiso", exact: true }).click();
  // En móvil solo se ven el último jugado y los siguientes: los de antes se despliegan.
  await expect(page.getByRole("region", { name: "Partidos del Santiso" })).toBeVisible();
  await expect(page.getByText("Cargando jornadas…")).toHaveCount(0);
  const anteriores = page.getByRole("button", { name: /^Ver anteriores/ });
  if (!(await tarjeta.first().isVisible()) && (await anteriores.count()) > 0) {
    await anteriores.click();
  }
  // La jornada va en la línea de resumen de la fila, junto a fecha y campo.
  await expect(
    tarjeta
      .first()
      .getByText(/Jornada 1/)
      .first(),
  ).toBeVisible();
  await comprobarControles(page, tarjeta.first());
});

test("clasificación móvil de Veteranos prioriza columnas y despliega detalle", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 844 });
  await abrirConsulta(page, "clasificacion");
  const tabla = page.getByRole("table", {
    name: "Clasificación de Copa Móvil Consulta",
    exact: true,
  });
  await expect(tabla.getByRole("cell", { name: LOCAL, exact: true })).toBeVisible();
  await expect(tabla.getByRole("columnheader")).toHaveText([
    "#",
    "Escudo",
    "Equipo",
    "PTS",
    "PJ",
  ]);
  const detalle = tabla.getByRole("button", { name: `Ver estadísticas de ${LOCAL}`, exact: true });
  await detalle.click();
  const ficha = page.getByRole("dialog", { name: LOCAL, exact: true });
  await expect(
    ficha.getByRole("region", { name: `Estadísticas de ${LOCAL}`, exact: true }),
  ).toContainText("Goles a favor");
  await comprobarControles(page, tabla);
  await ficha.getByRole("button", { name: "Cerrar ficha" }).click();
  await expect(ficha).toBeHidden();
  await expect(page.getByRole("button", { name: "Zonas de la clasificación" })).toHaveCount(0);
});

test("clasificación móvil Senior guarda varias zonas", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 844 });
  await page.goto("/admin/clasificacion?categoria=Senior");
  await page.getByLabel("Competición", { exact: true }).selectOption({ label: "Copa Convocatoria" });
  const tabla = page.getByRole("table", { name: "Clasificación de Copa Convocatoria" });
  await expect(tabla).toBeVisible();
  await page.getByRole("button", { name: "Zonas de la clasificación", exact: true }).click();
  const dialogo = page.getByRole("dialog", { name: "Zonas de la clasificación", exact: true });
  for (let i = 1; i <= 2; i++) {
    await dialogo.getByRole("button", { name: "Añadir zona", exact: true }).click();
    await dialogo.getByLabel(`Nombre de la zona ${i}`).fill(`Zona móvil ${i}`);
  }
  await dialogo.getByLabel("Color de la zona 2").selectOption("#ef4444");
  await comprobarControles(page, dialogo);
  await dialogo.getByRole("button", { name: "Guardar zonas", exact: true }).click();
  await expect(page.getByText("Zonas guardadas", { exact: true })).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("list", { name: "Zonas de la clasificación", exact: true }),
  ).toContainText("Zona móvil 2");
  await expect(tabla.getByRole("cell", { name: / · Zona móvil 1$/ })).toBeVisible();
});

test("Liga de Veteranos enlaza partidos, tabla, goleadores, tarjetas, plantilla y carteles", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await abrirConsulta(page, "clasificacion");
  const liga = page.getByRole("navigation", { name: "Liga", exact: true });
  await expect(page.getByRole("table", { name: "Clasificación de Copa Móvil Consulta" })).toBeVisible();
  await liga.getByRole("link", { name: "Partidos", exact: true }).click();
  await expect(page.getByText(VISITANTE, { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: /libreta|directo/i })).toHaveCount(0);
  await liga.getByRole("link", { name: "Goleadores", exact: true }).click();
  await expect(page.getByRole("tab", { name: "Goleadores" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("list", { name: "Goleadores de la liga" }).getByText("Rival con Acta de Veteranos")).toBeVisible();
  await page.getByRole("tab", { name: "Tarjetas" }).click();
  await expect(page.getByRole("tabpanel", { name: "Tarjetas" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Tarjetas de la liga" }).getByText("Rival con Acta de Veteranos")).toBeVisible();
  await page.getByText("Cómo se calculan los avisos", { exact: true }).click();
  await expect(page.getByLabel("Amarillas por ciclo")).toHaveCount(0);
  await liga.getByRole("link", { name: "Plantilla", exact: true }).click();
  await expect(page.getByRole("table", { name: /Plantilla Veteranos/ }).getByText("Xoán Xogador")).toBeVisible();
  await expect(page.getByRole("button", { name: /Añadir jugador|Nuevo jugador/ })).toHaveCount(0);
  await page.getByRole("main").getByRole("link", { name: "Carteles", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/carteles\?categoria=Veteranos/);
  await page.goBack();
  await page.getByRole("link", { name: /^Ver ficha de Xoán Xogador/ }).click();
  await page.getByRole("button", { name: "Carrera", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Toda su carrera en la federación" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Editar|Traer cifras|Traer lo que falte/ })).toHaveCount(0);
});

test("estadísticas móviles muestran métricas principales, detalle, orden y búsqueda", async ({
  page,
}) => {
  await page.goto("/admin/estadisticas?categoria=Veteranos");
  await page.getByLabel("Temporada",{exact:true}).selectOption({label:"2025/26"});
  const tabla = page.getByRole("table", {name:/Plantilla Veteranos/});
  const fila = tabla.getByRole("row").filter({hasText:"Xoán Xogador"});
  await expect(fila.locator("td").nth(3)).toHaveText("1");
  await page.getByRole("button",{name:"Goles",exact:true}).click();
  await fila.getByRole("link").click();
  await expect(page.getByRole("article")).toBeVisible();
  await page.goBack();
  await page.getByLabel("Buscar", { exact: true }).fill("sin-coincidencias");
  await expect(
    page.getByText("Ningún jugador coincide con la búsqueda.", { exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Buscar", { exact: true })).toBeVisible();
});
