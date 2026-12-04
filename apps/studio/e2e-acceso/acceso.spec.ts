import { expect, test, type Browser, type Page } from "@playwright/test";

/**
 * El recorrido completo del acceso, en orden: cada paso parte de lo que dejó el anterior
 * (primero no hay usuarios, luego el administrador crea al míster…).
 */
test.describe.configure({ mode: "serial" });

const ADMIN = { nombre: "Iván Ficticio", usuario: "mou", clave: "portero-2026" };
const MISTER = { nombre: "Dani Ficticio", usuario: "dani", clave: "mister-2026" };

async function entrar(page: Page, usuario: string, clave: string) {
  await page.goto("/entrar");
  await page.getByLabel("Usuario").fill(usuario);
  await page.getByLabel("Contraseña").fill(clave);
  await page.getByRole("button", { name: "Entrar" }).click();
}

async function sesionDe(browser: Browser, quien: { usuario: string; clave: string }) {
  const contexto = await browser.newContext();
  const page = await contexto.newPage();
  await entrar(page, quien.usuario, quien.clave);
  // Con `next dev`, la primera redirección tras entrar puede tardar más de los 5 s por defecto.
  await expect(page).toHaveURL(/\/admin\/inicio/, { timeout: 15_000 });
  return { contexto, page };
}

/**
 * Abre la hoja «Más» de la barra del móvil. Con `next dev` la pantalla puede tardar en estar
 * lista para responder y el primer toque perderse: se repite hasta que la hoja se abre.
 */
async function abrirMasMovil(page: Page) {
  const boton = page
    .getByRole("navigation", { name: "Accesos rápidos" })
    .getByRole("button", { name: "Más", exact: true });
  await expect(async () => {
    if ((await page.getByRole("dialog").count()) === 0) await boton.click();
    await expect(page.getByRole("dialog")).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
}

test("sin sesión no se ve nada: ni pantallas, ni datos, ni imágenes", async ({ page, request }) => {
  await page.goto("/admin/multas");
  await expect(page).toHaveURL(/\/entrar$/);
  await page.goto("/render/cartel");
  await expect(page).toHaveURL(/\/entrar$/);
  expect((await request.get("/api/estado")).status()).toBe(401);
  expect((await request.get("/media/equipos/no-existe.png")).status()).toBe(401);
  expect((await request.post("/api/carteles/png", { data: {} })).status()).toBe(401);
  expect((await request.get("/api/multas/pdf")).status()).toBe(401);
  expect((await request.get("/api/avisos")).status()).toBe(401);
  // Las acciones de servidor son POST a una página: tampoco pasan.
  expect((await request.post("/admin/multas", { data: "[]" })).status()).toBe(401);
});

test("una cookie inventada no abre nada", async ({ browser, baseURL }) => {
  const contexto = await browser.newContext();
  await contexto.addCookies([
    { name: "santiso_sesion", value: "inventada", url: baseURL! },
  ]);
  const page = await contexto.newPage();
  await page.goto("/admin/multas");
  await expect(page).toHaveURL(/\/entrar$/);
  expect((await contexto.request.get("/api/estado")).status()).toBe(401);
  expect((await contexto.request.get("/media/equipos/no-existe.png")).status()).toBe(401);
  expect((await contexto.request.get("/api/multas/pdf")).status()).toBe(401);
  await contexto.close();
});

test("la primera vez se crea el administrador y se entra", async ({ page }) => {
  await page.goto("/entrar");
  await expect(page.getByRole("heading", { name: "Crea el administrador" })).toBeVisible();
  await page.getByLabel("Tu nombre").fill(ADMIN.nombre);
  await page.getByLabel("Usuario").fill(ADMIN.usuario);
  await page.getByLabel("Contraseña", { exact: true }).fill(ADMIN.clave);
  await page.getByLabel("Repite la contraseña").fill("otra-distinta");
  await page.getByRole("button", { name: "Crear y entrar" }).click();
  await expect(page.locator('p[role="alert"]')).toHaveText("Las dos contraseñas no coinciden.");
  await page.getByLabel("Repite la contraseña").fill(ADMIN.clave);
  await page.getByRole("button", { name: "Crear y entrar" }).click();
  await expect(page).toHaveURL(/\/admin\/inicio/, { timeout: 15_000 });
  await expect(page.getByText(ADMIN.nombre)).toBeVisible();

  // Ya hay alguien: la pantalla de entrada deja de ofrecer crear el administrador.
  const otro = await page.context().browser()!.newContext();
  const ajena = await otro.newPage();
  await ajena.goto("/entrar");
  await expect(ajena.getByRole("heading", { name: "UD Santiso Studio" })).toBeVisible();
  await expect(ajena.getByLabel("Tu nombre")).toHaveCount(0);
  await otro.close();
});

test("el proxy HTTPS recibe una cookie Secure y las cabeceras de protección", async ({ browser }) => {
  const contexto = await browser.newContext({ extraHTTPHeaders: { "X-Forwarded-Proto": "https" } });
  try {
    const page = await contexto.newPage();
    await entrar(page, ADMIN.usuario, ADMIN.clave);
    await expect(page).toHaveURL(/\/admin\/inicio/, { timeout: 15_000 });
    const cookie = (await contexto.cookies()).find(c => c.name === "santiso_sesion");
    expect(cookie).toMatchObject({ secure: true, httpOnly: true, sameSite: "Lax" });
    for (const ruta of ["/admin/inicio", "/api/estado"]) {
      const respuesta = await page.goto(ruta);
      expect(respuesta?.status()).toBe(200);
      expect(new URL(page.url()).pathname).toBe(ruta);
      const h = (await respuesta!.allHeaders());
      expect(h["x-powered-by"]).toBeUndefined();
      expect(h["x-content-type-options"]).toBe("nosniff");
      expect(h["referrer-policy"]).toBe("same-origin");
      expect(h["x-frame-options"]).toBe("DENY");
      expect(h["permissions-policy"]).toBe("camera=(), microphone=(), geolocation=()");
      expect(h["content-security-policy"]).toBeUndefined();
      expect(h["content-security-policy-report-only"]).toContain("frame-ancestors 'none'");
    }
  } finally {
    await contexto.close();
  }
});

test("el administrador crea al míster", async ({ browser }) => {
  const { contexto, page } = await sesionDe(browser, ADMIN);
  // Con sesión, la pantalla de entrada manda al panel.
  await page.goto("/entrar");
  await expect(page).toHaveURL(/\/admin\/inicio/, { timeout: 15_000 });
  await page.getByText("Más", { exact: true }).filter({ visible: true }).click();
  await page.getByRole("link", { name: "Usuarios" }).click();
  await expect(page.getByRole("heading", { name: "Quién puede entrar" })).toBeVisible();
  await page.getByRole("button", { name: "Añadir usuario", exact: true }).click();
  await page.getByRole("textbox", { name: "Nombre", exact: true }).fill(MISTER.nombre);
  await page.getByRole("textbox", { name: "Usuario", exact: true }).fill(MISTER.usuario);
  await page.getByLabel("Contraseña inicial").fill(MISTER.clave);
  await page.getByRole("button", { name: "Crear usuario" }).click();
  const ficha = page.getByRole("listitem").filter({ hasText: MISTER.nombre });
  await expect(ficha.getByText(MISTER.usuario, { exact: true })).toBeVisible();
  await expect(ficha.getByText("Cuerpo técnico", { exact: true })).toBeVisible();
  await contexto.close();
});

test("el míster entra, usa el día a día y no ve lo del administrador", async ({ browser }) => {
  const contexto = await browser.newContext();
  const page = await contexto.newPage();
  await entrar(page, MISTER.usuario, "no-es-esta");
  await expect(page.locator('p[role="alert"]')).toHaveText("Usuario o contraseña incorrectos.");
  await expect(page).toHaveURL(/\/entrar$/);
  await page.getByLabel("Contraseña").fill(MISTER.clave);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page).toHaveURL(/\/admin\/inicio/, { timeout: 15_000 });

  const menu = page.getByRole("navigation", { name: "Navegación principal" });
  await expect(menu.getByRole("link", { name: "Multas" })).toBeVisible();
  await menu.getByText("Más", { exact: true }).click();
  await expect(menu.getByRole("link", { name: "Mi cuenta" })).toBeVisible();
  for (const reservada of ["Temporadas", "Ajustes gráficos", "Usuarios", "Directiva", "Equipos", "Federación", "Patrocinadores y logos"]) {
    await expect(menu.getByRole("link", { name: reservada, exact: true })).toHaveCount(0);
  }
  for (const seccion of ["usuarios", "directiva", "equipos", "federacion", "patrocinadores"]) {
    await page.goto(`/admin/${seccion}`);
    await expect(page.getByText("Esta sección es solo para el administrador.")).toBeVisible();
  }
  await expect(page.getByRole("heading", { name: "Quién puede entrar" })).toHaveCount(0);

  // Lo suyo sí funciona: los datos cargan con su sesión.
  expect((await contexto.request.get("/api/estado")).status()).toBe(200);
  await page.goto("/admin/multas");
  await expect(page.getByRole("heading", { name: "Multas", level: 1 })).toBeVisible();
  await contexto.close();
});

test("el míster crea, quita e inscribe un rival desde Amistosos", async ({ browser }) => {
  const { contexto, page } = await sesionDe(browser, MISTER);
  await page.goto("/admin/calendario?categoria=Senior");
  const abrir = page.getByRole("button", { name: "Rivales…" });
  // En una competición con enlace federativo los rivales los trae la federación: no hay hoja.
  await page.getByLabel("Competición", { exact: true }).selectOption({ label: "Copa Vestiario Ficticia" });
  await expect(page.getByText("Competición federada")).toBeVisible();
  await expect(abrir).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Abrir Federación" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Ver partidos en Liga" })).toBeVisible();
  await page.getByLabel("Competición", { exact: true }).selectOption({ label: "Liga 26/27" });
  await abrir.click();
  const hoja = page.getByRole("dialog");
  await hoja.getByLabel("Nombre del rival").fill("Rival Amistoso de Prueba");
  await hoja.getByRole("button", { name: "Crear e inscribir rival" }).click();
  await expect(hoja).toHaveCount(0);
  for (const alta of [false, true]) {
    await abrir.click();
    await hoja.getByLabel("Rival", { exact: true }).selectOption({ label: alta ? "Rival Amistoso de Prueba" : "Rival Amistoso de Prueba · inscrito" });
    await hoja.getByRole("button", { name: alta ? "Inscribir rival" : "Quitar de la competición", exact: true }).click();
    await expect(hoja).toHaveCount(0);
  }
  await contexto.close();
});

test("solo el administrador puede abrir el editor de zonas", async ({ browser }) => {
  for (const quien of [ADMIN, MISTER]) {
    const { contexto, page } = await sesionDe(browser, quien);
    await page.goto("/admin/clasificacion?categoria=Senior");
    await expect(page.getByRole("table", { name: /Clasificación/ })).toBeVisible();
    const boton = page.getByRole("button", { name: "Zonas de la clasificación" });
    if (quien === ADMIN) {
      await boton.click();
      await expect(page.getByRole("dialog", { name: "Zonas de la clasificación" })).toBeVisible();
    } else await expect(boton).toHaveCount(0);
    await contexto.close();
  }
});

test("Archivo y Veteranos conservan los permisos de ambos roles", async ({ browser }) => {
  for (const quien of [ADMIN, MISTER]) {
    const { contexto, page } = await sesionDe(browser, quien);
    try {
      await page.goto("/admin/archivo?categoria=Senior");
      const partido = page.getByRole("listitem").filter({ hasText: "Antigo Rival Ficticio" });
      const grupo = page.locator("summary").filter({ hasText: /grupo ficticio 1/i });
      await expect(grupo).toBeVisible();
      let datos = "";
      await page.route("**/admin/archivo**", async (ruta) => {
        if (ruta.request().method() !== "POST") return ruta.continue();
        const respuesta = await ruta.fetch();
        datos = await respuesta.text();
        await ruta.fulfill({ response: respuesta });
      });
      await grupo.click();
      await expect(partido).toBeVisible();
      expect(datos).toContain("Antigo Rival Ficticio");
      if (quien === ADMIN) {
        expect(datos).toContain("VELLO GOLEADOR, XAN");
        await expect(partido).toContainText("VELLO GOLEADOR, XAN 23'");
      } else {
        expect(datos).not.toContain("VELLO GOLEADOR, XAN");
        await expect(partido).not.toContainText("VELLO GOLEADOR, XAN");
      }

      const menu = page.getByRole("navigation", { name: "Navegación principal" });
      await expect(menu.getByRole("region", { name: "Club", exact: true })
        .getByRole("link", { name: "Archivo de temporadas" })).toHaveAttribute("aria-current", "page");
      await menu.getByRole("link", { name: "Clasificación de Veteranos" }).click();
      await expect(page.getByLabel("Temporada", { exact: true }).locator("option:checked"))
        .toHaveText("2026/27 (activa)");
      await expect(page.getByRole("table", { name: /Clasificación de Liga Veteranos/ })).toBeVisible();
      await expect(page.getByRole("button", { name: "Zonas de la clasificación" })).toHaveCount(0);
      const carteles = page.getByRole("main").getByRole("link", { name: "Carteles", exact: true });
      if (quien === ADMIN) await expect(carteles).toHaveAttribute("href", "/admin/carteles?categoria=Veteranos");
      else await expect(carteles).toHaveCount(0);
    } finally {
      await contexto.close();
    }
  }
});

test("en el móvil cada uno tiene sus pestañas", async ({ browser }) => {
  const movil = { viewport: { width: 360, height: 800 }, hasTouch: true };
  for (const [quien, esperadas, ausente] of [
    [MISTER, ["Liga", "Equipo", "Más"], "Carteles"],
    [ADMIN, ["Liga", "Equipo", "Carteles", "Más"], "Multas"],
  ] as const) {
    const contexto = await browser.newContext(movil);
    const page = await contexto.newPage();
    await entrar(page, quien.usuario, quien.clave);
    await expect(page).toHaveURL(/\/admin\/inicio/, { timeout: 15_000 });
    const pestanas = page.getByRole("navigation", { name: "Accesos rápidos" });
    await expect(pestanas.getByRole("link", { name: "Inicio", exact: true })).toHaveCount(1);
    // Cada pestaña abre su hoja; los carteles son del administrador y Multas va en «Más».
    for (const nombre of esperadas) {
      const caja = (await pestanas
        .getByRole("button", { name: nombre, exact: true })
        .boundingBox())!;
      expect(Math.round(caja.height)).toBeGreaterThanOrEqual(44);
    }
    await expect(pestanas.getByRole("button", { name: ausente, exact: true })).toHaveCount(0);
    // Ninguna etiqueta se sale de su pestaña ni ensancha la pantalla.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      360,
    );
    const desbordadas = await pestanas
      .locator("a, button")
      .evaluateAll((items) => items.filter((i) => i.scrollWidth > i.clientWidth + 1).length);
    expect(desbordadas).toBe(0);
    await abrirMasMovil(page);
    const hoja = page.getByRole("dialog");
    await expect(hoja.getByRole("link", { name: "Mi cuenta" })).toBeVisible();
    for (const nombre of [/Directiva/i, /^Equipos$/, /Patrocinadores|Logos/i]) {
      const enlace = hoja.getByRole("link", { name: nombre });
      if (quien === ADMIN) await expect(enlace).toBeVisible();
      else await expect(enlace).toHaveCount(0);
    }
    if (process.env.STUDIO_CAPTURAS_SEGURIDAD) {
      await page.screenshot({ path: `../../tmp-capturas/seguridad/mas-${quien === ADMIN ? "admin" : "tecnico"}.png`, animations: "disabled" });
    }
    await contexto.close();
  }
});

test("administrador y técnico pueden descargar el PDF de multas", async ({ browser }) => {
  for (const quien of [ADMIN, MISTER]) {
    const { contexto } = await sesionDe(browser, quien);
    try {
      const respuesta = await contexto.request.get("/api/multas/pdf");
      expect(respuesta.status()).toBe(200);
      expect(respuesta.headers()["content-type"]).toBe("application/pdf");
      expect(respuesta.headers()["cache-control"]).toBe("private, no-store");
      expect(respuesta.headers()["content-disposition"]).toMatch(
        /^attachment; filename="santiso-multas-2026-27-pendientes-\d{4}-\d{2}-\d{2}\.pdf"$/,
      );
      expect((await respuesta.body()).subarray(0, 5).toString()).toBe("%PDF-");
      for (const consulta of ["estado=otro", "bote=2", "estado=pagadas&estado=todas"]) {
        expect((await contexto.request.get(`/api/multas/pdf?${consulta}`)).status()).toBe(400);
      }
    } finally {
      await contexto.close();
    }
  }
});

test("el cartel se exporta a PNG con la sesión de quien lo pide", async ({ browser }) => {
  test.setTimeout(90_000);
  const { contexto } = await sesionDe(browser, MISTER);
  const escudo = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 150"><path fill="#f5c518" d="M10 5h100v80q0 40-50 60Q10 125 10 85Z"/></svg>')}`;
  const equipo = { nombre: "Río Ficticio", propio: true, escudo, color: "#f5c518", relieve: false };
  const respuesta = await contexto.request.post("/api/carteles/png", {
    data: {
      plantilla: "partido",
      formato: "publicacion",
      composicion: "diagonal",
      datos: {
        institucionales: [],
        patrocinadores: [],
        local: equipo,
        visitante: { ...equipo, nombre: "Rival Ficticio", propio: false, color: "#bd3030" },
        fecha: "2026-10-18",
        hora: "17:00",
        campo: "A Merced",
        categoria: "Senior",
        competicion: "Liga",
        jornada: "3",
        localidad: "Santiso",
      },
    },
  });
  expect(respuesta.status()).toBe(200);
  const png = await respuesta.body();
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([2160, 2700]);
  await contexto.close();
});

test("la ficha «UD Santiso»: los dos la ven, solo el administrador la edita", async ({
  browser,
}) => {
  const movil = { viewport: { width: 360, height: 800 }, hasTouch: true };
  for (const quien of [ADMIN, MISTER]) {
    const contexto = await browser.newContext(movil);
    const page = await contexto.newPage();
    try {
      await entrar(page, quien.usuario, quien.clave);
      await expect(page).toHaveURL(/\/admin\/inicio/, { timeout: 15_000 });
      // Desde «Más».
      await abrirMasMovil(page);
      await page.getByRole("dialog").getByRole("link", { name: "UD Santiso" }).click();
      await expect(page).toHaveURL(/\/admin\/equipo/);
      const directiva = page.getByRole("region", { name: "Directiva" });
      await expect(directiva.getByRole("heading", { name: /^Directiva · 2026\/27/ })).toBeVisible();
      // Que la ficha y la directiva hayan cargado: si no, «no hay botón» no probaría nada.
      await expect(page.getByText("Nuestro", { exact: true })).toBeVisible();
      await expect(directiva.getByText(/Sin directiva apuntada|Presidente/)).toBeVisible();
      const editar = page.getByRole("button", { name: "Editar escudo y colores" });
      const anadir = directiva.getByRole("button", { name: "Añadir" });
      if (quien === ADMIN) {
        await expect(editar).toBeVisible();
        await expect(anadir).toBeVisible();
        await editar.click();
        const hoja = page.getByRole("dialog");
        // El nombre lo manda la federación: «Editar» no lo ofrece.
        await expect(hoja.getByRole("textbox", { name: /Nombre/ })).toHaveCount(0);
        await hoja.getByRole("button", { name: "Cancelar" }).click();
        await expect(hoja).toHaveCount(0);
      } else {
        await expect(editar).toHaveCount(0);
        await expect(anadir).toHaveCount(0);
      }
      // Desde la Plantilla.
      await page.goto("/admin/jugadores?categoria=Senior");
      await page.getByRole("link", { name: "UD Santiso", exact: true }).click();
      await expect(page).toHaveURL(/\/admin\/equipo\?categoria=Senior/);
      await expect(directiva).toBeVisible();
    } finally {
      await contexto.close();
    }
  }
});

test("cada uno se cambia su contraseña y sale", async ({ browser }) => {
  const { contexto, page } = await sesionDe(browser, MISTER);
  await page.getByRole("navigation", { name: "Navegación principal" }).getByText("Más", { exact: true }).click();
  await page.getByRole("link", { name: "Mi cuenta" }).click();
  await page.getByLabel("Contraseña actual").fill(MISTER.clave);
  await page.getByLabel("Contraseña nueva", { exact: true }).fill("mister-nueva-2026");
  await page.getByLabel("Repite la contraseña nueva").fill("mister-nueva-2026");
  await page.getByRole("button", { name: "Guardar contraseña" }).click();
  await expect(page.getByText("Contraseña cambiada")).toBeVisible();
  MISTER.clave = "mister-nueva-2026";

  await page.getByRole("region", { name: "Cerrar sesión" }).getByRole("button").click();
  await expect(page).toHaveURL(/\/entrar$/);
  await page.goto("/admin/multas");
  await expect(page).toHaveURL(/\/entrar$/);
  expect((await contexto.request.get("/api/estado")).status()).toBe(401);
  await contexto.close();
});

test("quitar el acceso echa al momento a quien estaba dentro", async ({ browser }) => {
  const mister = await sesionDe(browser, MISTER);
  const admin = await sesionDe(browser, ADMIN);
  await admin.page.getByRole("navigation", { name: "Navegación principal" }).getByText("Más", { exact: true }).click();
  await admin.page.getByRole("link", { name: "Usuarios" }).click();
  await admin.page.getByRole("button", { name: `Quitar el acceso a ${MISTER.nombre}` }).click();
  const confirmacion = admin.page.getByRole("dialog");
  await expect(confirmacion.getByText(new RegExp(`¿Quitar acceso a ${MISTER.nombre}`))).toBeVisible();
  await confirmacion.getByRole("button").last().click();
  await expect(admin.page.getByText("Sin acceso", { exact: true })).toBeVisible();

  expect((await mister.contexto.request.get("/api/estado")).status()).toBe(401);
  await mister.page.goto("/admin/multas");
  await expect(mister.page).toHaveURL(/\/entrar$/);
  await entrar(mister.page, MISTER.usuario, MISTER.clave);
  await expect(mister.page.locator('p[role="alert"]')).toHaveText(
    "Usuario o contraseña incorrectos.",
  );

  const propia = admin.page.getByRole("listitem").filter({ hasText: ADMIN.nombre });
  await expect(propia.getByRole("link", { name: "Mi cuenta" })).toBeVisible();
  await expect(propia.getByRole("button")).toHaveCount(0);
  await mister.contexto.close();
  await admin.contexto.close();
});

test("se reserva cada intento antes de verificar en paralelo", async ({ browser }) => {
  const contexto = await browser.newContext();
  try {
    const paginas = await Promise.all(Array.from({ length: 6 }, () => contexto.newPage()));
    await Promise.all(paginas.map(async (pagina) => {
      await pagina.goto("/entrar");
      await pagina.getByLabel("Usuario").fill("usuario-de-prueba");
      await pagina.getByLabel("Contraseña").fill("misma-clave-de-prueba");
    }));
    const resultados = await Promise.all(paginas.map(async (pagina) => {
      await pagina.getByRole("button", { name: "Entrar" }).click();
      const aviso = pagina.locator('p[role="alert"]');
      await expect(aviso).toBeVisible();
      return aviso.innerText();
    }));
    expect(resultados.filter((aviso) => aviso.includes("Demasiados intentos"))).toHaveLength(1);
    expect(resultados.filter((aviso) => aviso.includes("incorrectos"))).toHaveLength(5);
  } finally {
    await contexto.close();
  }
});
