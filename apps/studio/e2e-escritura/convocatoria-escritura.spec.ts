import { createClient } from "@libsql/client";
import { ajustes, competiciones, equipos } from "@santiso/db/schema";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { join } from "node:path";
import { DIR_ESCRITURA } from "./datos";
import { prepararPng } from "./png";
import { expect, test } from "@playwright/test";

test.describe.configure({ mode: "serial" });

test("guardar convocatoria, su cartel en vivo (vestuario y pública, 4:5 y 9:16) y pasar convocados al once", async ({
  page,
}) => {
  const errores: string[] = [];
  page.on("pageerror", (e) => errores.push(e.message));
  await page.setViewportSize({ width: 390, height: 844 });
  const ruta = "/admin/convocatoria?partido=convocatoria-e2e";
  await page.goto(ruta);
  // «Uno» viene de una expulsión: la propuesta lo deja fuera, pero se le puede convocar a mano.
  await expect(page.getByText("2 de 3 convocados")).toBeVisible({ timeout: 30000 });
  const plantilla = page.getByRole("list", { name: "Plantilla Senior" });
  await page
    .getByRole("list", { name: "No disponibles" })
    .getByRole("button", { name: "Convocar: Uno Aliñación Ficticio" })
    .click();
  await plantilla.getByRole("button", { name: "Convocar: Tres Aliñación Ficticio" }).click();
  await page.getByLabel("Hora de quedada", { exact: true }).fill("16:00");
  await page.getByLabel("Lugar de quedada", { exact: true }).fill("Campo Calendario");
  await page.getByLabel("Equipación", { exact: true }).fill("Amarela");
  await page.getByLabel("Nota", { exact: true }).fill("Puntualidade");
  // Desde el 16/11/2026 no hay «Guardar» suelto: se guarda al pasar al once.
  await page.getByRole("button", { name: "Guardar y pasar al once inicial", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/alineacion\?.*partido=convocatoria-e2e/);
  await page.goto(ruta);
  await expect(page.getByText("2 de 3 convocados")).toBeVisible({ timeout: 30000 });
  await expect(page.getByLabel("Hora de quedada", { exact: true })).toHaveValue("16:00");
  await expect(page.getByLabel("Lugar de quedada", { exact: true })).toHaveValue(
    "Campo Calendario",
  );
  await expect(page.getByLabel("Equipación", { exact: true })).toHaveValue("Amarela");
  await expect(page.getByLabel("Nota", { exact: true })).toHaveValue("Puntualidade");
  // El cartel no tiene guardado propio (lote 4): se pinta en vivo con lo guardado y se prepara
  // el PNG al momento. En el PC, con «Preparar».
  await page.setViewportSize({ width: 1280, height: 900 });
  const cartel = page.getByRole("region", { name: "Convocatoria: cartel" });
  const vista = cartel.getByRole("region", { name: "Vista previa: Convocatoria" });
  const lienzo = vista.locator("[data-vista-cartel]");
  const estado = vista.getByRole("status");
  const vestuario = cartel.getByRole("button", { name: "Vestuario WhatsApp", exact: true });
  await expect(vestuario).toHaveAttribute("aria-pressed", "true");
  await expect(estado).toHaveText("");
  await expect(lienzo).toContainText("16:00 · Campo Calendario");
  await expect(lienzo).toContainText("Puntualidade");
  expect(await prepararPng(page, vista)).toEqual([2160, 2700]);
  await expect(vista.getByRole("button", { name: "Descargar", exact: true })).toBeEnabled();
  // Pública (Instagram): sin quedada ni nota interna; la equipación sí.
  await cartel.getByRole("button", { name: "Pública Instagram", exact: true }).click();
  await expect(lienzo).not.toContainText("Campo Calendario");
  await expect(lienzo).not.toContainText("Puntualidade");
  await expect(lienzo).toContainText("Amarela");
  await expect(cartel.getByRole("button", { name: "Copiar texto para Instagram" })).toBeVisible();
  await cartel.getByRole("button", { name: "Historia 9:16", exact: true }).click();
  expect(await prepararPng(page, vista)).toEqual([2160, 3840]);
  // Lo que se edita se ve al momento, pero no se comparte hasta guardarlo.
  await vestuario.click();
  await page.getByLabel("Hora de quedada", { exact: true }).fill("16:30");
  await expect(lienzo).toContainText("16:30 · Campo Calendario");
  await expect(estado).toHaveText("Guarda la convocatoria para compartir el cartel.");
  await expect(vista.getByRole("button", { name: "Compartir", exact: true })).toBeDisabled();
  await expect(vista.getByRole("button", { name: "Preparar", exact: true })).toBeDisabled();
  await cartel.getByRole("button", { name: "Guardar convocatoria", exact: true }).click();
  await expect(page.getByText("Convocatoria guardada")).toBeVisible();
  await expect(estado).toHaveText("");
  await page.reload();
  await expect(page.getByLabel("Hora de quedada", { exact: true })).toHaveValue("16:30", {
    timeout: 30000,
  });
  await page.getByRole("button", { name: "Pasar al once inicial", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/alineacion\?.*partido=convocatoria-e2e/);
  // En el once, los convocados esperan en el banquillo; el no convocado no sale.
  const banco = page.getByRole("region", { name: "Banquillo" });
  await expect(
    banco.getByRole("button", { name: /^Suplente: Uno Aliñación Ficticio/ }),
  ).toBeVisible({
    timeout: 30000,
  });
  await expect(banco.getByRole("button", { name: /^Suplente: Dous/ })).toBeVisible();
  await expect(
    banco.getByRole("button", { name: /^Suplente: Tres Aliñación Ficticio/ }),
  ).toHaveCount(0);
  expect(errores).toEqual([]);
});

test("guardado pendiente no redirige tras abandonar convocatoria", async ({ page }) => {
  await page.goto("/admin/convocatoria?partido=convocatoria-e2e");
  const lista = page.getByRole("list", { name: "Plantilla Senior" });
  await expect(lista).toBeVisible({ timeout: 30000 });
  await lista.getByRole("button", { name: "Convocar: Tres Aliñación Ficticio" }).click();
  let anunciar!: () => void;
  let liberar!: () => void;
  let completar!: () => void;
  const recibida = new Promise<void>((r) => {
    anunciar = r;
  });
  const espera = new Promise<void>((r) => {
    liberar = r;
  });
  const entregada = new Promise<void>((r) => {
    completar = r;
  });
  await page.route("**/admin/convocatoria?**", async (route) => {
    if (route.request().method() !== "POST" || !route.request().headers()["next-action"])
      return route.continue();
    const respuesta = await route.fetch();
    anunciar();
    await espera;
    await route.fulfill({ response: respuesta });
    completar();
  });
  await page.getByRole("button", { name: "Guardar y pasar al once inicial", exact: true }).click();
  await recibida;
  page.once("dialog", (d) => d.accept());
  await page.getByRole("link", { name: "Partidos", exact: true }).first().click();
  await expect(page).toHaveURL(/\/admin\/partidos/);
  liberar();
  await entregada;
  await page.waitForLoadState("networkidle");
  await expect(page).toHaveURL(/\/admin\/partidos/);
});

test("avisa de expulsados y apercibidos al convocar", async ({ page }) => {
  const errores: string[] = [];
  page.on("pageerror", (e) => errores.push(e.message));
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/admin/convocatoria?partido=convocatoria-e2e");
  const avisos = page.getByRole("region", { name: "Sanciones y apercibidos" });
  await expect(avisos).toHaveCount(0);
  // Los nombres de la federación se reconocen en la plantilla: la marca sale junto al jugador.
  const plantilla = page.getByRole("list", { name: "Plantilla Senior" });
  const uno = page
    .getByRole("list", { name: "No disponibles" })
    .getByRole("button", { name: "Convocar: Uno Aliñación Ficticio, expulsado" });
  await expect(uno).toContainText("Expulsado");
  await expect(
    plantilla.getByRole("button", { name: "Convocar: Tres Aliñación Ficticio, apercibido" }),
  ).toContainText("Apercibido");
  await expect(
    plantilla.getByRole("button", { name: "Convocar: Dous", exact: true }),
  ).toBeVisible();

  // Desde el 16/11/2026 el once ya no repite las sanciones: se avisan aquí, al convocar.
  expect(errores).toEqual([]);
});

test("el aviso de un acta pendiente se comparte con Liga y Plantilla", async ({ page }) => {
  const cliente = createClient({ url: `file:${join(DIR_ESCRITURA, "santiso.db")}` });
  const db = drizzle(cliente);
  const marca = eq(ajustes.id, "rfgf:marcador:convocatoria-avisos");
  const [original] = await db.select().from(ajustes).where(marca);
  try {
    await db
      .update(ajustes)
      .set({ valor: { local: 1, visitante: 1, cobertura: "solo_marcador" } })
      .where(marca);
    await page.goto("/admin/convocatoria?partido=convocatoria-e2e");
    const aviso = page.getByText("Pendiente de confirmar", { exact: true });
    await expect(aviso).toBeVisible();
    await expect(page.getByText("Expulsado", { exact: true })).toHaveCount(0);
    await page.goto("/admin/jugadores");
    await expect(aviso).toBeVisible();
    const [copa] = await db
      .select()
      .from(competiciones)
      .where(eq(competiciones.nombre, "Copa Convocatoria"));
    const [equipo] = await db
      .select()
      .from(equipos)
      .where(eq(equipos.nombre, "Norte Convocatoria"));
    await page.goto(
      `/admin/liga?vista=tarjetas&avisos=1&competicion=${copa!.id}&equipo=${equipo!.id}`,
    );
    await expect(page.getByLabel("Equipo", { exact: true })).toHaveValue(equipo!.id);
    await expect(page.getByRole("tab", { name: "Tarjetas" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(page.getByRole("button", { name: /Solo avisos/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(aviso).toBeVisible();
    await expect(page.getByText(/Sin leer: 1/)).toBeVisible();
  } finally {
    await db.update(ajustes).set({ valor: original!.valor }).where(marca);
    cliente.close();
  }
});