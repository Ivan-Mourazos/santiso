import { expect, test } from "@playwright/test";

test("Archivo avisa del fallo de lectura y vuelve a consultar al reintentar", async ({ page }) => {
  let cortar = true;
  await page.route("**/admin/archivo**", async (ruta) => {
    if (cortar && ruta.request().method() === "POST") return ruta.abort();
    return ruta.fallback();
  });
  await page.goto("/admin/archivo");
  const aviso = page.getByRole("alert").filter({ hasText: "No se pudo cargar el archivo" });
  await expect(aviso).toBeVisible();
  cortar = false;
  const consulta = page.waitForResponse(
    (r) => r.url().includes("/admin/archivo") && r.request().method() === "POST" && r.ok(),
  );
  await aviso.getByRole("button", { name: "Reintentar" }).click();
  await consulta;
  await expect(
    page.locator("main details").first().or(page.getByText(/^Sin temporadas pasadas/)),
  ).toBeVisible();
  await expect(aviso).toBeHidden();
});

test("cuando la lectura falla, la pantalla lo dice en vez de inventarse datos", async ({
  page,
}) => {
  // Las Server Actions son POST a la propia ruta. Cortarlas simula la base de datos caída.
  await page.route("**/admin**", async (ruta) => {
    if (ruta.request().method() === "POST") return ruta.abort();
    return ruta.fallback();
  });

  await page.goto("/admin");
  await page.getByText("Equipos", { exact: true }).first().click();

  await expect(page.getByRole("alert").first()).toBeVisible({ timeout: 15000 });
  await expect(page.getByRole("alert").first()).toContainText("No se pudieron cargar");

  // Y lo que importa: ni rastro del catálogo inventado que había hasta la 2C.
  await expect(page.getByText("Tercera Futgal - Gr. 3")).toHaveCount(0);
});

test("si Inicio no puede leer la semana, lo dice y deja reintentar", async ({ page }) => {
  let cortar = true;
  await page.route("**/admin**", async (ruta) => {
    if (cortar && ruta.request().method() === "POST") return ruta.abort();
    return ruta.fallback();
  });
  await page.goto("/admin/inicio");
  const aviso = page.getByRole("alert").filter({ hasText: "No se pudieron cargar los partidos" });
  await expect(aviso).toBeVisible({ timeout: 15000 });
  cortar = false;
  await aviso.getByRole("button", { name: "Reintentar" }).click();
  await expect(aviso).toBeHidden();
  await expect(
    page.locator("[data-partido-inicio]").or(page.getByText("Sin partidos del Santiso")).first(),
  ).toBeVisible({ timeout: 15000 });
});

test("si no se pueden buscar los carteles de un partido, lo dice y deja reintentar", async ({
  page,
}) => {
  let cortar = false;
  await page.route("**/admin**", async (ruta) => {
    if (cortar && ruta.request().method() === "POST") return ruta.abort();
    return ruta.fallback();
  });
  await page.goto("/admin/partidos?categoria=Veteranos");
  const jornada = page.getByRole("navigation", { name: "Jornada" });
  await expect(jornada.getByText(/^Jornada \d+$/)).toBeVisible({ timeout: 15000 });
  // Uno ya pasado: el de la jornada que toca va arriba, en su tarjeta.
  const anterior = jornada.getByRole("button", { name: "Jornada anterior" });
  test.skip(!(await anterior.isEnabled()), "Sin jornadas anteriores en los datos");
  const antes = await jornada.getByText(/^Jornada \d+$/).textContent();
  await anterior.click();
  await expect(jornada.getByText(/^Jornada \d+$/)).not.toHaveText(antes!);
  const nuestro = page.locator("button[data-propio]").first();
  test.skip((await nuestro.count()) === 0, "El Santiso descansó esa jornada");
  cortar = true;
  await nuestro.click();
  const carteles = page
    .locator("[data-detalle-partido]")
    .getByRole("region", { name: "Carteles del partido" });
  await expect(carteles.getByRole("alert")).toContainText("No se pudo conectar", {
    timeout: 15000,
  });
  cortar = false;
  await carteles.getByRole("button", { name: "Reintentar" }).click();
  await expect(carteles.getByRole("alert")).toHaveCount(0);
  await expect(carteles.getByText("Buscando los carteles guardados…")).toHaveCount(0, {
    timeout: 15000,
  });
});
