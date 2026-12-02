import { expect, test } from "@playwright/test";
import { vigilarSalidasAInternet } from "./red";

test("el calendario carga jornadas y partidos desde la base de datos local", async ({ page }) => {
  const errores: string[] = [];
  const externas = vigilarSalidasAInternet(page);
  page.on("pageerror", (error) => errores.push(error.message));

  await page.goto("/admin/calendario");

  const federacion = page.getByRole("link", { name: "Abrir Federación" });
  const guardar = page.getByRole("button", { name: "Guardar", exact: true }).first();
  const crearJornadas = page.getByRole("button", { name: "Crear jornadas", exact: true });
  await expect(federacion.or(guardar).or(crearJornadas)).toBeVisible();
  await page.waitForLoadState("networkidle");
  if (await federacion.isVisible()) {
    await expect(federacion).toHaveAttribute("href", /\/admin\/federacion\?competicion=/);
    await expect(guardar).toHaveCount(0);
  }
  expect(errores).toEqual([]);
  expect(externas).toEqual([]);
});

test("«Partidos del Santiso» junta los del club de toda la temporada con su hora", async ({
  page,
}) => {
  await page.goto("/admin/calendario?categoria=Senior&vista=santiso");
  const lista = page.getByRole("region", { name: "Partidos del Santiso" });
  const federacion = page.getByRole("link", { name: "Abrir Federación" });
  // La región aparece mientras se carga la competición. Esperar al contenido definitivo.
  const fecha = lista.getByLabel("Fecha y hora", { exact: true }).first();
  await expect(federacion.or(fecha)).toBeVisible({ timeout: 30000 });
  if (await federacion.isVisible()) {
    await expect(page.getByLabel("Fecha y hora", { exact: true })).toHaveCount(0);
    return;
  }
  await expect(fecha).toBeVisible();
  // Cada fila dice su jornada y todas son del Santiso.
  const filas = lista.getByRole("region");
  const n = await filas.count();
  expect(n).toBeGreaterThan(1);
  for (let i = 0; i < n; i++) {
    await expect(filas.nth(i)).toHaveAccessibleName(/Santiso/i);
    await expect(filas.nth(i).getByText(/^Jornada \d+/)).toBeVisible();
  }
  // Sin selector de jornada en esta vista.
  await expect(page.getByLabel("Jornada", { exact: true })).toHaveCount(0);
});
