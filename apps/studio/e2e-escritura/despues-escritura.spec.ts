import { writeFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

test.use({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
  actionTimeout: 15000,
});

async function activar(page: Page, temporada: string) {
  await page.goto("/admin/temporadas");
  const fila = page.locator("main li").filter({ hasText: temporada });
  if (await fila.getByText("Activa", { exact: true }).count()) return;
  await fila
    .getByRole("button", { name: `Usar ${temporada} como temporada activa`, exact: true })
    .click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirmar", exact: true }).click();
  await expect(fila.getByText("Activa", { exact: true })).toBeVisible();
}

/**
 * Lo de después del partido se publica junto: un partido jugado de juguete (2025/26, con acta)
 * genera de una vez el Resultado y O Noso 11, colocado en el campo, y se recupera al volver.
 */
test("después del partido: resultado y O Noso 11 juntos, con el once en el campo", async ({
  page,
}) => {
  test.setTimeout(180000);
  const errores: string[] = [];
  page.on("pageerror", (error) => errores.push(error.message));
  await activar(page, "2025/26");
  try {
    await page.goto("/admin/carteles?plantilla=despues");
    const elegir = page.getByRole("region", { name: "Elige el partido" });
    await elegir
      .getByRole("group", { name: "Categoría" })
      .getByRole("button", { name: "Senior" })
      .tap();
    const jornada = elegir.getByLabel("Jornada", { exact: true });
    const id = await jornada
      .locator("option", { hasText: /Rival Uno Ficticio/i })
      .first()
      .getAttribute("value");
    expect(id).toBeTruthy();
    await page.goto(`/admin/carteles?plantilla=despues&partido=${id}`);

    // Desde el 16/11/2026 el carrusel y el campo van plegados: «Carteles» y, dentro, «Cambiar
    // el once».
    const abrirPlegables = async () => {
      await page
        .locator("main details > summary")
        .filter({ hasText: /^\s*Carteles\s*$/ })
        .click();
      await page.locator("main details > summary").filter({ hasText: "Cambiar el once" }).click();
    };
    await abrirPlegables();
    // Los dos titulares del acta ya salen colocados en el campo.
    const campo = page.getByRole("region", { name: "Once en el campo" });
    await expect(campo).toBeVisible({ timeout: 30000 });
    await expect(campo.getByRole("button", { name: /Brais Rei\. Cambiar$/ })).toBeVisible();
    await campo.getByRole("button", { name: "4-3-3", exact: true }).tap();
    await expect(page.getByText("Faltan 9 titulares")).toBeVisible();

    const carrusel = page.getByRole("region", { name: "Después del partido: carrusel" });
    await carrusel.getByRole("button", { name: "Preparar carrusel", exact: true }).tap();
    await expect(carrusel.getByRole("button", { name: "Ver en grande: Resultado" })).toBeVisible({
      timeout: 120000,
    });
    await expect(carrusel.getByRole("button", { name: "Ver en grande: O Noso 11" })).toBeVisible();
    await expect(carrusel.getByRole("button", { name: "Compartir" })).toBeVisible();

    // Al volver: los carteles no se guardan (se preparan otra vez con lo que se ve), pero la
    // colocación de después sí.
    await page.reload();
    await abrirPlegables();
    await expect(carrusel.getByRole("button", { name: "Preparar carrusel", exact: true })).toBeVisible({
      timeout: 30000,
    });
    await expect(carrusel.getByRole("button", { name: "Ver en grande: Resultado" })).toHaveCount(0);
    await expect(campo.getByRole("button", { name: "4-3-3", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(errores).toEqual([]);
  } finally {
    await activar(page, "2026/27");
  }
});

test("cobertura, once previsto con diez y pie editable en los dos formatos", async ({
  page,
}, info) => {
  test.setTimeout(240000);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/admin/carteles?plantilla=despues&partido=vestiario-jugado");
  await expect(page.getByText(/^Sin marcador\./)).toBeVisible();
  await expect(page.locator("[data-cartel]")).toHaveCount(0);
  const abrir = async (id: string) => {
    await page.goto(`/admin/carteles?plantilla=despues&partido=${id}`);
    await page
      .locator("main summary")
      .filter({ hasText: /^Carteles$/ })
      .tap();
  };
  const carrusel = page.getByRole("region", { name: "Después del partido: carrusel" });
  const exportar = async (nombre: string, formato: string) => {
    await carrusel.getByRole("button", { name: `Ver en grande: ${nombre}` }).tap();
    const dialog = page.getByRole("dialog");
    const src = await dialog.getByRole("img").getAttribute("src");
    // El PNG está en memoria (`blob:`): solo se puede leer desde la propia página.
    const base64 = await page.evaluate(async (url) => {
      const datos = new Uint8Array(await (await fetch(url)).arrayBuffer());
      let texto = "";
      for (const byte of datos) texto += String.fromCharCode(byte);
      return btoa(texto);
    }, src!);
    const bytes = Buffer.from(base64, "base64");
    expect(bytes.readUInt32BE(16) * (formato === "historia" ? 16 / 9 : 5 / 4)).toBe(
      bytes.readUInt32BE(20),
    );
    await writeFile(
      info.outputPath(
        `${nombre === "O Noso 11" ? "once" : "resultado"}-${formato}-${(await carrusel.getByRole("heading", { level: 3 }).count()) === 1 ? "pendiente" : "acta"}.png`,
      ),
      bytes,
    );
    await page.keyboard.press("Escape");
  };
  for (const [id, pendiente] of [
    ["vestiario-acta", true],
    ["vestiario-resultado", false],
  ] as const) {
    await abrir(id);
    const piezas = carrusel
      .getByRole("list", { name: "Imágenes del carrusel" })
      .locator(":scope > li");
    await expect(piezas).toHaveCount(pendiente ? 1 : 2);
    if (pendiente) {
      await expect(carrusel.getByText("Acta pendente", { exact: true })).toBeVisible();
      await expect(carrusel.getByText("SEN INCIDENCIAS REXISTRADAS")).toHaveCount(0);
    } else {
      await expect(carrusel.getByText(/Once proposto/i)).toBeVisible();
      await page.locator("summary").filter({ hasText: "Cambiar el once" }).tap();
      const campo = page.getByRole("region", { name: "Once en el campo" });
      await campo
        .getByRole("button", { name: /\. Cambiar$/ })
        .first()
        .tap();
      await campo.getByRole("button", { name: "Al banco" }).tap();
      await expect(page.getByText("Falta 1 titular", { exact: true })).toBeVisible();
      await campo.scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath("movil-editor-390.png") });
      await page.locator("summary").filter({ hasText: "Cambiar el once" }).tap();
    }
    const pie = page.getByRole("textbox", { name: "Texto para Instagram" });
    await pie.fill("Texto editado #UDSantiso");
    for (const formato of ["publicacion", "historia"]) {
      await page
        .getByRole("group", { name: "Formato del carrusel" })
        .getByRole("button", { name: formato === "historia" ? /Historia/ : /Publicación/ })
        .tap();
      await expect(pie).toHaveValue("Texto editado #UDSantiso");
      await page.getByRole("button", { name: /^(Copiar texto|Copiado)$/ }).tap();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
        "Texto editado #UDSantiso",
      );
      await carrusel
        .getByRole("button", { name: pendiente ? "Preparar resultado" : "Preparar carrusel" })
        .tap();
      const ver = carrusel.getByRole("button", {
        name: pendiente ? "Ver en grande: Resultado" : "Ver en grande: O Noso 11",
      });
      await expect(ver).toBeVisible({ timeout: 90000 });
      await piezas.first().getByRole("heading").scrollIntoViewIfNeeded();
      await page.screenshot({
        path: info.outputPath(`movil-${pendiente ? "pendiente" : "acta"}-${formato}-390.png`),
      });
      await exportar("Resultado", formato);
      if (!pendiente) await exportar("O Noso 11", formato);
    }
  }
});
