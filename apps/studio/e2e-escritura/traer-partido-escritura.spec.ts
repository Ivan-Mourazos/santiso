import path from "node:path";
import { createClient } from "@libsql/client";
import { equipos, partidos } from "@santiso/db/schema";
import { drizzle } from "drizzle-orm/libsql";
import { peticionesRfgf } from "./registro-rfgf";
import { DIR_ESCRITURA } from "./datos";
import { expect, test, type Page } from "@playwright/test";

test.use({ viewport: { width: 360, height: 800 } });

const BOTON = "Traer de la federación";

async function comprobarAncho(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize()!.width,
  );
}

test("Liga permite traer el partido propio o ajeno desde su ficha", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin/partidos?partido=vestiario-sin-nada");
  const fichaPropia = page.locator('[data-detalle-partido="vestiario-sin-nada"]');
  await expect(fichaPropia.getByRole("button", { name: BOTON })).toBeVisible();
  const filaPropia = page.locator('button[data-id-partido="vestiario-sin-nada"]');
  await expect(filaPropia).toHaveAttribute("aria-expanded", "true");
  await filaPropia.click();
  await expect(fichaPropia).toHaveCount(0);

  const filaAjena = page.getByRole("button", {
    name: /Escudo Escritorio Ficticio contra Escudo Móvil Ficticio/i,
  });
  await filaAjena.click();
  await expect(filaAjena).toHaveAttribute("aria-expanded", "true");
  const ficha = page.locator("[data-detalle-partido]");
  const traer = ficha.getByRole("button", { name: BOTON });
  await expect(traer).toBeVisible();
  await expect(ficha.getByRole("link", { name: "Directo" })).toHaveCount(0);
  await comprobarAncho(page);

  // El partido tiene inicio en el futuro: el servidor avisa antes de consultar a la RFGF.
  await traer.click();
  const aviso = ficha.locator('[data-kind="warning"]');
  await expect(aviso.getByRole("status")).toContainText("El partido aún puede estar en juego.");
  const carpeta = process.env.SANTISO_CAPTURAS_ESCUDOS;
  if (carpeta)
    await page.screenshot({
      path: path.join(carpeta, "e-partido-en-juego.png"),
      animations: "disabled",
    });
  await expect(traer).toBeEnabled();
});

test("Liga trae la jornada entera desde la línea de la fecha", async ({ page }) => {
  await page.goto("/admin/partidos?partido=vestiario-sin-nada");
  const traer = page.getByRole("navigation", { name: "Jornada" }).getByRole("button", {
    name: "Traer la jornada",
  });
  await expect(traer).toBeVisible();
  await comprobarAncho(page);
  const antes = peticionesRfgf().length;
  await traer.click();
  await expect(page.getByRole("status").filter({ hasText: /Jornada \d+|federación|publicad/ }).first()).toBeVisible();
  await expect(traer).toHaveText("Traer la jornada");
  expect(peticionesRfgf().length).toBeGreaterThan(antes);
  await comprobarAncho(page);
});

test("Amistosos remite una competición federada a Federación", async ({ page }) => {
  await page.goto("/admin/calendario");
  await page.getByRole("button", { name: /^Filtros/ }).click();
  await page.getByLabel("Competición", { exact: true }).selectOption("vestiario-copa");
  const enlace = page.getByRole("link", { name: "Abrir Federación" });
  await expect(enlace).toBeVisible();
  await expect(page.getByRole("button", { name: BOTON })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Añadir partido" })).toHaveCount(0);
  await comprobarAncho(page);
  await enlace.click();
  await expect(page).toHaveURL(/\/admin\/federacion\?competicion=vestiario-copa/);
});

test("Resultado y Cronoloxía muestran el botón cuando el partido está enlazado", async ({
  page,
}) => {
  for (const plantilla of ["despues", "resumo", "cronoloxia"]) {
    await page.goto(`/admin/carteles?plantilla=${plantilla}&partido=vestiario-sin-nada`);
    await expect(page.getByRole("button", { name: BOTON })).toBeVisible();
    await comprobarAncho(page);
  }

  await page.goto("/admin/carteles?plantilla=despues&partido=convocatoria-e2e");
  await expect(page.getByRole("region", { name: "Partido del cartel" })).toBeVisible();
  await expect(page.getByRole("button", { name: BOTON })).toHaveCount(0);
});

test("Veteranos trae el partido desde Liga y abre el cartel sin importar el acta", async ({ page }) => {
  const id = "veteranos-federado-e2e";
  await page.goto(`/admin/partidos?partido=${id}`);
  await expect(page.getByRole("button", { name: "Veteranos", exact: true })).toHaveAttribute("aria-pressed", "true");
  const ficha = page.locator(`[data-detalle-partido="${id}"]`);
  await expect(ficha).toBeVisible();
  await expect(ficha.getByRole("button", { name: BOTON })).toBeVisible();
  await expect(page.getByRole("button", { name: "Traer la jornada" })).toBeVisible();
  await expect(ficha.getByRole("link", { name: "Directo" })).toHaveCount(0);

  await page.goto(`/admin/carteles?plantilla=despues&categoria=Veteranos&partido=${id}`);
  await expect(page.getByRole("region", { name: "Partido del cartel" })).toContainText("Veteranos");
  await expect(page.getByRole("button", { name: BOTON })).toHaveCount(0);
});

for (const [width, height] of [
  [360, 800],
  [1280, 720],
] as const) {
  for (const tema of ["claro", "oscuro"]) {
    test(`Cobertura y mensaje de federación a ${width} en ${tema}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.addInitScript((valor) => localStorage.setItem("santiso-tema", valor), tema);
      for (const [partido, texto, nombre] of [
        ["vestiario-resultado", "Sin goles ni tarjetas", "leida"],
        ["vestiario-acta", "Faltan datos del acta", "incompleta"],
        ["federacion-ajeno-e2e", "Aún no publicada", "traer"],
      ] as const) {
        await page.goto("/admin/partidos?partido=" + partido);
        const detalle = page.locator(`[data-detalle-partido="${partido}"]`);
        if (nombre === "traer") await detalle.getByRole("button", { name: BOTON }).click();
        const mensaje = detalle.getByText(texto, { exact: false }).first();
        await expect(mensaje).toBeVisible();
        await mensaje.scrollIntoViewIfNeeded();
        await comprobarAncho(page);
        if (process.env.SANTISO_CAPTURAS_PARTIDOS)
          await page.screenshot({
            path: path.join(
              process.env.SANTISO_CAPTURAS_PARTIDOS,
              `${nombre}-${width}x${height}-${tema}.png`,
            ),
            animations: "disabled",
          });
      }
    });
  }
}

test("Traer acta corrige el marcador y conserva abierta la fila", async ({page}) => {
  const cliente = createClient({url: `file:${path.join(DIR_ESCRITURA, "santiso.db")}`});
  const db = drizzle(cliente);
  try {
    await db.transaction(async (tx) => {
      await tx.insert(equipos).values([
        {id:"l1-local", nombre:"Equipo Local", clave:"l1-local", categoria:"Senior"},
        {id:"l1-visitante", nombre:"Equipo Visitante", clave:"l1-visitante", categoria:"Senior"},
      ]);
      await tx.insert(partidos).values({id:"l1-correccion", jornadaId:"vestiario-j1",
        equipoLocalId:"l1-local", equipoVisitanteId:"l1-visitante", golesLocal:1, golesVisitante:0,
        fecha:"2001-06-07T17:00", estado:"finalizado"});
    });
    await page.goto("/admin/partidos?partido=l1-correccion");
    const detalle = page.locator('[data-detalle-partido="l1-correccion"]');
    const antes = peticionesRfgf().length;
    await detalle.getByRole("button", {name: BOTON}).click();
    await expect(detalle.getByText(/Marcador corregido de 1–0 a 8–2/)).toBeVisible();
    const peticiones = peticionesRfgf().slice(antes);
    expect(peticiones.map(({ orden, tipo, url }) => [orden, tipo, new URL(url).pathname])).toEqual([
      [antes + 1, "html", "/pnfg/NPcd/NFG_CmpJornada"],
      [antes + 2, "pdf", "/pnfg/NPcd/NFG_CmpPartido"],
    ]);
    expect(peticiones[1]!.instante - peticiones[0]!.instante).toBe(1500);
    const fila = page.locator('button[data-id-partido="l1-correccion"]');
    await expect(fila).toHaveAttribute("aria-expanded", "true");
    await expect(fila).toHaveAccessibleName(/Equipo Local 8–2 Equipo Visitante/);
  } finally {
    cliente.close();
  }
});
