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
    page
      .locator("main details")
      .first()
      .or(page.getByText(/^Sin temporadas pasadas/)),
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

  await page.goto("/admin/equipos");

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

test("si no se puede cargar otra jornada, lo dice y deja reintentar", async ({ page }) => {
  let cortar = false;
  await page.route("**/admin**", async (ruta) => {
    if (cortar && ruta.request().method() === "POST") return ruta.abort();
    return ruta.fallback();
  });
  await page.goto("/admin/partidos?categoria=Veteranos");
  const jornada = page.getByRole("navigation", { name: "Jornada" });
  const control = jornada.getByRole("button", { name: /^Jornada \d+$/ });
  await expect(control).toBeVisible({ timeout: 15000 });
  const anterior = jornada.getByRole("button", { name: "Jornada anterior" });
  const salto = (await anterior.isEnabled())
    ? anterior
    : jornada.getByRole("button", { name: "Jornada siguiente" });
  test.skip(!(await salto.isEnabled()), "Sin otras jornadas en los datos");
  const antes = await control.textContent();
  cortar = true;
  await salto.click();
  const aviso = page.getByRole("alert").filter({ hasText: "No se pudieron cargar los partidos" });
  await expect(aviso).toBeVisible();
  cortar = false;
  await aviso.getByRole("button", { name: "Reintentar" }).click();
  await expect(aviso).toHaveCount(0);
  await expect(control).not.toHaveText(antes!);
});
