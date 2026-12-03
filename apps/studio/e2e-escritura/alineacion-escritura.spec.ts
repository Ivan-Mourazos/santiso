import { expect, test } from "@playwright/test";
import { prepararPng } from "./png";

/**
 * Alineación antes del partido, sobre la base de juguete de `sembrar.ts`: el Norte – Sur de
 * «Copa Convocatoria» (Senior) y tres jugadores sembrados para esto. Veteranos no alinea: aunque
 * la dirección lo pida, la pantalla es la del Senior y no ofrece elegir categoría.
 */
test("elegir titulares, suplente y capitán, cartel en vivo con aviso de titulares y recuperarla al volver", async ({
  page,
}) => {
  const errores: string[] = [];
  page.on("pageerror", (error) => errores.push(error.message));

  await page.goto("/admin/alineacion?categoria=Veteranos&partido=alineacion-e2e");
  await expect(
    page.getByRole("heading", { name: /Norte Convocatoria – Sur Convocatoria/ }),
  ).toBeVisible({ timeout: 30000 });
  await expect(page.getByRole("group", { name: "Categoría deportiva" })).toHaveCount(0);
  // Desde el 16/11/2026 el once se hace en el campo: se toca un hueco y se elige en la hoja.
  const campo = page.getByRole("region", { name: "Once en el campo" });
  const hoja = page.getByRole("dialog");
  const colocar = async (hueco: string, nombre: string) => {
    await campo.getByRole("button", { name: `${hueco}: vacío. Elegir jugador` }).first().click();
    await hoja.getByRole("button", { name: new RegExp(nombre) }).click();
    await expect(hoja).toBeHidden();
  };
  const enCampo = (nombre: string) =>
    campo.getByRole("button", { name: new RegExp(`: ${nombre}( \\(capitán\\))?\\. Cambiar$`) });
  await colocar("Portero", "Uno Aliñación Ficticio");
  await colocar("Defensa", "Dous");
  // El banquillo: un toque pone de suplente.
  const tres = page
    .getByRole("region", { name: "Banquillo" })
    .getByRole("button", { name: /^Suplente: Tres/ });
  await tres.click();
  await expect(tres).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("2 / 11 titulares")).toBeVisible();
  await expect(page.getByText("1 suplente", { exact: true })).toBeVisible();

  // El capitán de la plantilla (Dous) se propone solo al entrar en el once; se puede cambiar
  // tocando a otro colocado.
  await expect(enCampo("Dous")).toHaveAccessibleName(/\(capitán\)/);
  await enCampo("Uno Aliñación Ficticio").click();
  await campo.getByRole("button", { name: "Hacer capitán" }).click();
  await expect(enCampo("Uno Aliñación Ficticio")).toHaveAccessibleName(/\(capitán\)/);
  await expect(enCampo("Dous")).not.toHaveAccessibleName(/\(capitán\)/);

  // El cartel se pinta en vivo (lote 4): sin guardado propio, se comparte lo guardado. Con dos
  // titulares avisa de los que faltan, pero no lo impide.
  const cartel = page.getByRole("region", { name: "Once inicial: cartel" });
  const vista = cartel.getByRole("region", { name: "Vista previa: Once inicial" });
  await expect(cartel.getByText("Faltan 9 titulares", { exact: true })).toBeVisible();
  await expect(vista.getByRole("status")).toHaveText(
    "Guarda la alineación para compartir el cartel.",
  );
  await expect(vista.getByRole("button", { name: "Compartir", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(page.getByText("Alineación guardada")).toBeVisible();
  await expect(vista.getByRole("status")).toHaveText("");
  // Historia 9:16 por defecto; también en publicación 4:5.
  expect(await prepararPng(page, vista)).toEqual([2160, 3840]);
  await cartel.getByRole("button", { name: "Publicación 4:5", exact: true }).click();
  expect(await prepararPng(page, vista)).toEqual([2160, 2700]);
  await expect(cartel.getByText("Faltan 9 titulares", { exact: true })).toBeVisible();

  // Al volver a entrar sigue ahí la alineación, y el cartel sale de ella.
  await page.goto("/admin/alineacion?partido=alineacion-e2e");
  await expect(vista.getByRole("status")).toHaveText("", { timeout: 30000 });
  await expect(page.getByText("2 / 11 titulares")).toBeVisible({ timeout: 30000 });
  await expect(enCampo("Uno Aliñación Ficticio")).toHaveAccessibleName(/\(capitán\)/);
  expect(errores).toEqual([]);
});

test("colocar el once en el campo: sistema, meter a un suplente en un hueco y recuperarlo", async ({
  page,
}) => {
  const errores: string[] = [];
  page.on("pageerror", (error) => errores.push(error.message));
  await page.setViewportSize({ width: 360, height: 740 });

  // Parte de la prueba anterior: Uno y Dous titulares, Tres suplente.
  await page.goto("/admin/alineacion?partido=alineacion-e2e");
  const campo = page.getByRole("region", { name: "Once en el campo" });
  await expect(campo).toBeVisible({ timeout: 30000 });
  await campo.getByRole("button",{name:"4-3-3",exact:true}).click();

  // Un hueco vacío: se elige al suplente, que entra de titular.
  await campo.getByRole("button", { name: "Delantero: vacío. Elegir jugador" }).first().click();
  const hoja = page.getByRole("dialog");
  await hoja.getByRole("button", { name: /Tres Aliñación Ficticio/ }).click();
  await expect(campo.getByRole("button", { name: "Delantero: Tres Aliñación Ficticio. Cambiar" })).toBeVisible();
  await expect(page.getByText("3 / 11 titulares")).toBeVisible();

  await page.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(page.getByText("Alineación guardada")).toBeVisible();

  await page.reload();
  await expect(campo.getByRole("button",{name:"4-3-3",exact:true})).toHaveAttribute("aria-pressed","true", { timeout: 30000 });
  await expect(
    campo.getByRole("button", { name: "Delantero: Tres Aliñación Ficticio. Cambiar" }),
  ).toBeVisible();

  // Quitar del campo lo devuelve al banco.
  await campo.getByRole("button", { name: "Delantero: Tres Aliñación Ficticio. Cambiar" }).click();
  await campo.getByRole("button", { name: "Al banco" }).click();
  await expect(page.getByText("2 / 11 titulares")).toBeVisible();
  expect(errores).toEqual([]);
});
