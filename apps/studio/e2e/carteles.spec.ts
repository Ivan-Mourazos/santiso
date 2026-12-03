import { expect, test, type Page } from "@playwright/test";
import { vigilarSalidasAInternet } from "./red";

/**
 * Generador de carteles contra la base de datos real. **Solo lectura**: se cambia de plantilla y
 * se escribe en el formulario, que vive en memoria; nada de esto se guarda.
 */
/** El cartel de la previsualización (motor HTML/CSS). */
const lienzo = (page: Page) => page.locator("[data-vista-cartel] [data-cartel]");
/** Desde el catálogo de Carteles, se toca el cartel por su nombre. */
async function elegir(page: Page, nombre: string, id: string) {
  await page.goto("/admin/carteles");
  await page
    .getByRole("main")
    .getByRole("link", { name: new RegExp(`^${nombre}`) })
    .click();
  await expect(page).toHaveURL(new RegExp(`plantilla=${id}`));
}

test("la pantalla monta el cartel y las acciones de cada plantilla", async ({ page }) => {
  const errores: string[] = [];
  const externas = vigilarSalidasAInternet(page);
  page.on("pageerror", (error) => errores.push(error.message));

  // Sin plantilla, el catálogo por grupos; tocando un cartel se abre su generador.
  await page.goto("/admin/carteles");
  await expect(page.getByRole("heading", { name: "Antes del partido" })).toBeVisible({
    timeout: 20000,
  });
  // El cartel de partido suelto se retiró el 02/12/2026: lo cubre el carrusel de Próximos.
  await expect(
    page.getByRole("main").getByRole("link", { name: /^Cartel de partido/ }),
  ).toHaveCount(0);
  await elegir(page, "Próximos partidos", "proximos");
  await expect(page.getByRole("heading", { level: 1, name: "Próximos partidos" })).toBeVisible();
  await expect(lienzo(page).first()).toBeVisible({ timeout: 20000 });

  // El formato, arriba y a la vista; el carrusel se prepara y se comparte desde su panel.
  await expect(
    page.getByRole("group", { name: "Formato del carrusel" }).getByRole("button"),
  ).toHaveText(["Publicación 4:5", "Historia 9:16"]);
  await expect(page.getByRole("button", { name: "Publicación 4:5", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const carrusel = page.getByRole("region", { name: "Carrusel Axenda" });
  await expect(carrusel.getByRole("button", { name: "Compartir carrusel" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Limpiar datos" })).toBeVisible();

  expect(errores).toEqual([]);
  expect(externas).toEqual([]);
});

test("cambiar de plantilla cambia el formulario y el cartel", async ({ page }) => {
  await elegir(page, "Comunicado", "comunicado");
  await expect(page.getByLabel("Título", { exact: true })).toBeVisible({ timeout: 20000 });
  await expect(lienzo(page)).toBeVisible();

  await elegir(page, "Clasificación", "clasificacion");
  // Clasificación trae además el texto listo para Instagram, sin depender de los datos.
  await expect(page.getByText("Texto para Instagram")).toBeVisible({ timeout: 20000 });
  await expect(page.getByRole("button", { name: /Copiar/ })).toBeVisible();
  await expect(lienzo(page)).toBeVisible();

  await elegir(page, "Próximos partidos", "proximos");
  await expect(lienzo(page).first()).toBeVisible();
});

test("un enlace antiguo al cartel de partido abre Próximos y corrige la dirección", async ({
  page,
}) => {
  await page.goto("/admin/carteles?plantilla=partido&partido=desconocido");
  await expect(page).toHaveURL(/plantilla=proximos/, { timeout: 20000 });
  expect(new URL(page.url()).searchParams.has("partido")).toBe(false);
  await expect(page.getByRole("heading", { level: 1, name: "Próximos partidos" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Carrusel Axenda" })).toBeVisible();
});

test("los temas retirados del anuncio abren su cartel equivalente", async ({ page }) => {
  test.setTimeout(60000);
  for (const [tema, plantilla, titulo, tipo] of [
    ["medico", "comunicado", "Comunicado", "medico"],
    ["formal", "comunicado", "Comunicado", "oficial"],
    ["despedida", "comunicado", "Comunicado", "oficial"],
    ["fichaje", "fichaxe", "Fichaje", null],
  ] as const) {
    await page.goto(`/admin/carteles?plantilla=multiusos&tema=${tema}`);
    await expect(page, tema).toHaveURL(new RegExp(`plantilla=${plantilla}`), { timeout: 20000 });
    await expect(page.getByRole("heading", { level: 1, name: titulo }), tema).toBeVisible();
    if (tipo) await expect(page.getByLabel("Qué es"), tema).toHaveValue(tipo);
  }
  // La celebración sigue siendo el anuncio, sin elegir tema.
  await page.goto("/admin/carteles?plantilla=multiusos&tema=celebracion");
  await expect(page.getByRole("heading", { level: 1, name: "Celebración" })).toBeVisible();
  await expect(page.getByLabel("Tema visual")).toHaveCount(0);
});

// Solo escritorio (decisión del usuario, 28/09/2026): de monitor pequeño en adelante.
for (const ancho of [1280, 1920]) {
  test(`la pantalla de carteles cabe a ${ancho}px`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 900 });
    await page.goto("/admin/carteles?plantilla=proximos");
    await expect(lienzo(page).first()).toBeVisible({ timeout: 20000 });
    const desborda = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(desborda).toBe(false);
  });
}

test("la clasificación en modo manual se dibuja sin errores", async ({ page }) => {
  const errores: string[] = [];
  page.on("pageerror", (error) => errores.push(error.message));
  page.on("console", (mensaje) => {
    if (mensaje.type() === "error") errores.push(mensaje.text());
  });
  await page.goto("/admin/carteles?plantilla=clasificacion");
  await expect(lienzo(page)).toBeVisible({ timeout: 20000 });
  // Hasta el arreglo, las filas manuales guardaban «puntos» y la plantilla leía «pts»: el
  // dibujo reventaba con cada fila.
  await page
    .getByRole("button", { name: "Hacerla a mano (torneos sin federación)", exact: true })
    .click();
  await page.waitForTimeout(2000);
  expect(errores).toEqual([]);
});

test("«Próximos encuentros» tiene dos huecos y con ?rellenar=1 se rellena solo", async ({
  page,
}) => {
  await page.goto("/admin/carteles?plantilla=proximos");
  await expect(page.getByLabel("Rival del partido 2", { exact: true })).toBeVisible({
    timeout: 20000,
  });
  await expect(page.getByLabel("Rival del partido 3", { exact: true })).toHaveCount(0);

  await page.goto("/admin/carteles?plantilla=proximos&rellenar=1");
  // Con partidos pendientes, el primer hueco trae rival; si no, avisa de por qué.
  const rival = page.getByLabel("Rival del partido 1", { exact: true });
  await expect
    .poll(
      async () =>
        (await rival.inputValue()) !== "" ||
        (await page
          .getByRole("status")
          .filter({ hasText: /partidos pendientes/ })
          .count()) > 0,
      { timeout: 30000 },
    )
    .toBe(true);
});

test("el cartel se previsualiza y se descarga en PNG a 2160×2700", async ({ page }) => {
  test.setTimeout(120000);
  await page.goto("/admin/carteles?plantilla=comunicado");
  await page.getByLabel("Título", { exact: true }).fill("Comunicado de proba");
  const piloto = page.getByRole("region", { name: "Previsualización del cartel" });
  await expect(piloto).toBeVisible({ timeout: 30000 });
  await expect(piloto.locator("[data-vista-cartel] [data-cartel]")).toBeVisible();
  // Sin foto de fondo (retirada el 02/12/2026): no hay nada que subir en la vista previa.
  await expect(piloto.getByText(/foto de fondo/i)).toHaveCount(0);

  await piloto.getByRole("button", { name: "Preparar", exact: true }).click();
  const [descarga] = await Promise.all([
    page.waitForEvent("download", { timeout: 90000 }),
    piloto.getByRole("button", { name: "Descargar", exact: true }).click({ timeout: 90000 }),
  ]);
  const fichero = await descarga.createReadStream();
  const trozos: Buffer[] = [];
  for await (const trozo of fichero) trozos.push(trozo as Buffer);
  const png = Buffer.concat(trozos);
  // Firma PNG y medidas de la cabecera IHDR.
  expect(png.subarray(1, 4).toString()).toBe("PNG");
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([2160, 2700]);
});

test("cada plantilla tiene su cartel en el Estudio", async ({ page }) => {
  test.setTimeout(120000);
  for (const plantilla of [
    "resumo",
    "cronoloxia",
    "proximos",
    "noso11",
    "despues",
    "multiusos",
    "clasificacion",
  ]) {
    await page.goto(`/admin/carteles?plantilla=${plantilla}`);
    // «despues» (16/11/2026): sin partido elegido aún no hay cartel que enseñar. Resultado,
    // Cronoloxía y O Noso 11 sueltos se retiraron el 18/11/2026: sus enlaces abren «despues».
    if (["despues", "resumo", "cronoloxia", "noso11"].includes(plantilla)) {
      await expect(
        page.getByRole("heading", { name: "Resultado e O Noso 11" }),
        plantilla,
      ).toBeVisible({ timeout: 30000 });
      await expect(page.getByText("Elige el partido.", { exact: true }), plantilla).toBeVisible({
        timeout: 30000,
      });
      continue;
    }
    await expect(lienzo(page).first(), plantilla).toBeVisible({ timeout: 30000 });
  }
});

test("la categoría del enlace manda al abrir el cartel", async ({ page }) => {
  // Convocatoria y Once son del Senior: el catálogo lo dice y, desde Veteranos, no los ofrece.
  await page.goto("/admin/carteles?categoria=Senior");
  const catalogo = page.getByRole("main");
  await expect(catalogo.getByRole("link", { name: /^Convocatoria · Senior/ })).toBeVisible({
    timeout: 20000,
  });
  await expect(catalogo.getByRole("link", { name: /^Once · Senior/ })).toBeVisible();
  await page.goto("/admin/carteles?categoria=Veteranos");
  await expect(catalogo.getByRole("link", { name: /^Próximos partidos/ })).toBeVisible({
    timeout: 20000,
  });
  await expect(catalogo.getByRole("link", { name: /^Convocatoria/ })).toHaveCount(0);
  await expect(catalogo.getByRole("link", { name: /^Once/ })).toHaveCount(0);
  await expect(catalogo.getByRole("link", { name: /^Próximos partidos/ })).toHaveAttribute(
    "href",
    /categoria=Veteranos/,
  );
  await page.goto("/admin/carteles?plantilla=despues&categoria=Veteranos");
  // Sin partido en el enlace, la lista de jugados empieza por esa categoría.
  const lista = page.getByRole("group", { name: "Categoría" });
  await expect(lista.getByRole("button", { name: "Veteranos" })).toHaveAttribute(
    "aria-pressed",
    "true",
    { timeout: 20000 },
  );
});

test("editar durante la exportación descarta el PNG anterior incluso con doble toque", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const original = window.fetch;
    let peticiones = 0;
    window.fetch = async (...args) => {
      if (String(args[0]) !== "/api/carteles/png") return original(...args);
      const n = ++peticiones;
      document.documentElement.dataset.peticiones = String(n);
      if (n === 1) {
        await new Promise<void>((resolve) => {
          args[1]?.signal?.addEventListener("abort", () => resolve(), { once: true });
        });
      }
      if (n === 2) return Response.json({ error: "No cabe el texto." }, { status: 422 });
      return new Response(String(n), { headers: { "content-type": "image/png" } });
    };
    Object.defineProperty(navigator, "canShare", { value: () => true });
    Object.defineProperty(navigator, "share", {
      value: async ({ files }: ShareData) => {
        document.documentElement.dataset.compartido = await files![0]!.text();
      },
    });
  });
  await page.goto("/admin/carteles?plantilla=comunicado");
  await page.waitForLoadState("networkidle");
  const titulo = page.getByLabel("Título", { exact: true });
  await titulo.fill("Primero");
  const compartir = page.getByRole("button", { name: "Compartir", exact: true });
  const preparar = page.getByRole("button", { name: "Preparar", exact: true });
  await expect(compartir).toBeDisabled();
  await preparar.evaluate((el) => {
    (el as HTMLButtonElement).click();
    (el as HTMLButtonElement).click();
  });
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-peticiones", "1");
  await titulo.fill("Segundo");
  await expect(compartir).toBeDisabled();
  await preparar.click();
  await expect(page.getByRole("alert").filter({ hasText: "No cabe el texto." })).toBeVisible();
  await expect(html).not.toHaveAttribute("data-compartido", /.+/);
  await page.getByRole("button", { name: "Reintentar preparación", exact: true }).click();
  await expect(compartir).toBeEnabled();
  await expect(html).not.toHaveAttribute("data-compartido", /.+/);
  await compartir.click();
  await expect(html).toHaveAttribute("data-compartido", "3");
  await expect(html).toHaveAttribute("data-peticiones", "3");
});

/** Tabla de Liga en pantalla: puesto, equipo y puntos de cada fila, en su orden. */
async function tablaDeLiga(page: Page, categoria: string, competicion: string) {
  await page.goto(`/admin/clasificacion?categoria=${categoria}&competicion=${competicion}`);
  const tabla = page.getByRole("table", { name: /^Clasificación de / });
  await expect(tabla.locator("tbody tr").first()).toBeVisible({ timeout: 30000 });
  await expect(tabla).not.toHaveAttribute("aria-busy", "true");
  const nombre = (await tabla.getAttribute("aria-label"))!.replace("Clasificación de ", "");
  const filas = await tabla.locator("tbody tr").evaluateAll((trs) =>
    trs.map((tr) => {
      const celdas = tr.querySelectorAll("td");
      const equipo = celdas[2]!.querySelector("button")!.firstChild!.textContent!.trim();
      return [celdas[0]!.textContent!.trim(), equipo.toUpperCase(), celdas[3]!.textContent!.trim()];
    }),
  );
  return { nombre, filas };
}

/** Tabla dibujada en el cartel: puesto, equipo y puntos, y las zonas que lleva. */
async function tablaDelCartel(page: Page) {
  const filas = lienzo(page).locator("tbody tr");
  await expect(filas.first()).toBeVisible({ timeout: 30000 });
  const leyenda = await lienzo(page).locator("caption").count();
  return {
    leyenda,
    filas: await filas.evaluateAll((trs) =>
      trs.map((tr) => {
        const celdas = tr.querySelectorAll("td");
        return [
          celdas[0]!.textContent!.trim(),
          celdas[1]!.textContent!.trim(),
          celdas[celdas.length - 1]!.textContent!.trim(),
        ];
      }),
    ),
    zonas: await lienzo(page).locator("td[data-zona]").count(),
  };
}

for (const categoria of ["Senior", "Veteranos"]) {
  test(`clasificación ${categoria}: el cartel publica la misma tabla que Liga`, async ({
    page,
  }) => {
    test.setTimeout(90000);
    await page.goto(`/admin/carteles?plantilla=clasificacion&categoria=${categoria}`);
    await expect(page.getByRole("button", { name: categoria, exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    // Abre una liga (la tabla), no la copa.
    const competicion = page.getByLabel("Competición", { exact: true });
    await expect(competicion.locator("option:checked")).toContainText("(Liga)", {
      timeout: 30000,
    });
    await expect(page.getByRole("status").filter({ hasText: "Igual que en Liga." })).toBeVisible({
      timeout: 30000,
    });
    const cartel = await tablaDelCartel(page);
    // Una lámina hasta 20 equipos: todos caben en la misma, sin aviso de recorte.
    expect(cartel.filas.length).toBeLessThanOrEqual(20);
    await expect(page.getByRole("alert").filter({ hasText: "NON CABE" })).toHaveCount(0);

    const liga = await tablaDeLiga(page, categoria, await competicion.inputValue());
    expect(cartel.filas).toEqual(liga.filas);
    // Las zonas de Liga salen en el cartel, con su leyenda, solo si Liga las tiene.
    const zonasEnLiga = await page.getByRole("list", { name: "Zonas de la clasificación" }).count();
    expect(cartel.zonas > 0).toBe(zonasEnLiga > 0);
    expect(cartel.leyenda).toBe(zonasEnLiga > 0 ? 1 : 0);
  });
}

test("fichaje: elegir un jugador inscrito rellena el cartel y se sigue escribiendo a mano", async ({
  page,
}) => {
  await page.goto("/admin/carteles?plantilla=fichaxe");
  const selector = page.getByLabel("Jugador de la plantilla (opcional)", { exact: true });
  await expect(selector).toBeVisible({ timeout: 30000 });
  // Se elige el primero de la plantilla que tenga apodo (todos los del Senior lo tienen).
  const opcion = selector.locator("optgroup option").first();
  const valor = (await opcion.getAttribute("value"))!;
  await selector.selectOption(valor);

  const grande = page.getByLabel("En grande", { exact: true });
  await expect(grande).not.toHaveValue("");
  const apodo = await grande.inputValue();
  // El nombre en grande es el `h2` del cartel (el `h1` es el de la página).
  await expect(lienzo(page).locator("h2")).toHaveText(apodo.toUpperCase());

  // Lo rellenado se puede cambiar a mano, y el cartel sigue lo escrito.
  await page.getByLabel("Detalle", { exact: true }).fill("Chega do C.D. Arzúa");
  await expect(lienzo(page)).toContainText("CHEGA DO C.D. ARZÚA");
  await expect(selector).toHaveValue(valor);
  // «Escribirlo a mano» no borra nada.
  await selector.selectOption("");
  await expect(grande).toHaveValue(apodo);

  // Con un jugador que tiene foto en su ficha, la foto pasa al cartel.
  const valores = await selector
    .locator("optgroup option")
    .evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
  const conFoto = page.getByText("Foto de su ficha", { exact: true });
  for (const v of valores) {
    await selector.selectOption(v);
    if ((await conFoto.count()) > 0) break;
  }
  await expect(conFoto).toBeVisible();
  await expect(lienzo(page).locator('img[src*="?ancho="]').first()).toBeVisible();
});

test("lotaría: al cambiar de campaña avisa y no borra lo escrito", async ({ page }) => {
  await page.goto("/admin/carteles?plantilla=loteria");
  const numero = page.getByLabel("Número", { exact: true });
  await expect(numero).toBeVisible({ timeout: 30000 });
  await numero.fill("12345");
  const aviso = page.getByRole("status").filter({ hasText: "Revísalos antes de publicar" });
  await page.getByLabel("Año de Nadal", { exact: true }).fill("2027");
  await expect(aviso).toContainText("Nadal 2027");
  await expect(aviso).toContainText("no se ha borrado nada");
  await expect(numero).toHaveValue("12345");
  await page.getByRole("button", { name: "Ya están revisados", exact: true }).click();
  await expect(aviso).toHaveCount(0);
  // Otro sorteo también es otra campaña.
  await page.getByLabel("Sorteo", { exact: true }).selectOption("neno");
  await expect(aviso).toContainText("Neno 2028");
  await expect(numero).toHaveValue("12345");
});
