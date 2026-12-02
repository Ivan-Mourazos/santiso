import { expect, test } from "@playwright/test";
test("Liga conserva Veteranos y Equipo o Directiva limpian la categoría", async ({ page }) => {
  await page.goto("/admin/partidos?categoria=Veteranos");
  await expect(
    page
      .getByRole("group", { name: "Categoría deportiva" })
      .getByRole("button", { name: "Veteranos" }),
  ).toHaveAttribute("aria-pressed", "true");
  await page
    .getByRole("navigation", { name: "Liga" })
    .getByRole("link", { name: "Clasificación", exact: true })
    .click();
  await expect(page).toHaveURL(/\/admin\/clasificacion\?categoria=Veteranos/);
  const principal = page.getByRole("navigation", { name: "Navegación principal" });
  const veteranos = principal.getByRole("region", { name: "Consulta de Veteranos" });
  await expect(veteranos.getByRole("link", { name: "Goleadores de Veteranos" })).toHaveAttribute(
    "href",
    "/admin/liga?categoria=Veteranos",
  );
  await expect(page.getByRole("main").getByRole("link", { name: "Archivo de temporadas" }))
    .toHaveAttribute("href", "/admin/archivo?categoria=Veteranos");
  await veteranos.getByRole("link", { name: "Plantilla de Veteranos" }).click();
  await expect(page).toHaveURL(/\/admin\/veteranos/);
  await page.getByRole("button", { name: "Senior", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/partidos(?:\?|$)/);
  await expect(page.getByRole("button", { name: "Senior", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page
    .getByRole("navigation", { name: "Navegación principal" })
    .getByRole("link", { name: "Plantilla", exact: true })
    .click();
  await expect(page).toHaveURL(/\/admin\/jugadores$/);
  await expect(page.getByRole("group", { name: "Categoría deportiva" })).toHaveCount(0);
  await page.getByRole("navigation", { name: "Navegación principal" }).getByText("Más", { exact: true }).click();
  await expect(principal.getByRole("region", { name: "Club", exact: true })
    .getByRole("link", { name: "Archivo de temporadas" })).toHaveAttribute("href", "/admin/archivo");
  await page.getByRole("link", { name: "Directiva", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/directiva$/);
  await expect(page.getByRole("group", { name: "Categoría deportiva" })).toHaveCount(0);
  await page.goto("/admin/calendario?categoria=Veteranos");
  await page.reload();
  await expect(
    page
      .getByRole("group", { name: "Categoría deportiva" })
      .getByRole("button", { name: "Veteranos" }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.goBack();
  await expect(
    page.getByRole("heading", { name: "Directiva", exact: true, level: 1 }),
  ).toBeVisible();
});
test("Amistosos y torneos remite las competiciones federadas a Federación", async ({ page }) => {
  await page.goto("/admin/temporadas");
  await page
    .getByRole("navigation", { name: "Navegación principal" })
    .getByRole("link", { name: "Amistosos y torneos", exact: true })
    .click();
  await expect(page).toHaveURL(/\/admin\/calendario/);
  const selector = page.getByLabel("Competición", { exact: true });
  await expect(selector).toBeEnabled();
  const federacion = page.getByRole("link", { name: "Abrir Federación", exact: true });
  const alta = page.getByRole("region", { name: "Añadir partido" });
  const manual = alta.or(page.getByRole("button", { name: "Crear jornadas", exact: true }));
  await expect(federacion.or(manual)).toBeVisible();

  const elegida = await selector.inputValue();
  const alternativas = await selector.locator("option").evaluateAll((opciones) =>
    opciones.map((opcion) => (opcion as HTMLOptionElement).value),
  );
  for (const id of alternativas) {
    if (await federacion.isVisible()) break;
    if (id === elegida) continue;
    const url = new URL(page.url());
    url.searchParams.set("competicion", id);
    url.searchParams.delete("jornada");
    await page.goto(url.href);
    await expect(federacion.or(manual)).toBeVisible();
  }
  await expect(federacion).toBeVisible();
  await expect(alta).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Jornadas…", exact: true })).toBeDisabled();
  await expect(federacion).toHaveAttribute(
    "href",
    new RegExp(`/admin/federacion\\?competicion=${encodeURIComponent(await selector.inputValue())}`),
  );
});
for (const width of [360, 390])
  test(`navegación móvil por la hoja de «Más» a ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/admin/temporadas");
    await page
      .getByRole("navigation", { name: "Accesos rápidos" })
      .getByRole("button", { name: "Más", exact: true })
      .click();
    const hoja = page.getByRole("dialog", { name: "Más" });
    await hoja.getByRole("link", { name: "Ajustes gráficos", exact: true }).click();
    await expect(page).toHaveURL(/ajustes-graficos/);
    await expect(hoja).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    // Instalada en el móvil no hay botón del navegador: la flecha de la cabecera vuelve atrás.
    await page.getByRole("button", { name: "Atrás", exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/temporadas/);
  });
test("rutas desconocidas no muestran un panel incorrecto", async ({ request }) => {
  const response = await request.get("/admin/no-existe");
  expect(response.status()).toBe(404);
});

test("Equipos espera a resolver contexto antes de permitir edición", async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/admin/equipos**", async (route) => {
    if (route.request().method() === "POST") await gate;
    await route.continue();
  });
  try {
    await page.goto("/admin/equipos");
    await expect(page.getByText("Cargando contexto deportivo…")).toBeVisible();
    await expect(page.getByRole("button", { name: "Crear equipo", exact: true })).toHaveCount(0);
  } finally {
    release();
  }
  await expect(page).toHaveURL(/competicion=/);
  await page.getByRole("button", { name: "Crear equipo", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Crear equipo" });
  const input = editor.getByLabel("Nombre del equipo");
  await input.fill("Equipo pendiente");
  const confirmar = page.getByRole("dialog", { name: "Confirmar acción" });
  await editor.getByRole("button", { name: "Cancelar" }).click();
  await confirmar.getByRole("button", { name: "Cancelar" }).click();
  await expect(input).toHaveValue("Equipo pendiente");
  await editor.getByRole("button", { name: "Cancelar" }).click();
  await confirmar.getByRole("button", { name: "Confirmar" }).click();
  await expect(editor).toBeHidden();
});

test("«Mi cuenta» con el acceso apagado lo dice en vez de pedir contraseñas", async ({ page }) => {
  await page.goto("/admin/cuenta");
  await expect(page.getByText("El acceso con contraseña está apagado en esta copia")).toBeVisible();
  await expect(page.getByLabel(/contraseña/i)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Salir" })).toHaveCount(0);
});
