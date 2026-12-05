import { access, mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { schema, type ConexionDb } from "@santiso/db";
import { crearDbPrueba } from "@santiso/db/testing";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  clubesSinOriginal,
  codigoTemporadaEscudos,
  descargarEscudos,
  contarEscudosPropuestos,
  escudosParaRevisar,
  generarSiguienteEscudo,
  recuperarEscudosHuerfanos,
  registrarEscudosObservados,
  reiniciarPausaEscudos,
  revisarEscudo,
} from "./escudos";
import { coloresEscudo, dibujarEscudoGenerico, inicialesEscudo } from "./escudo-generico";
import { quitarFondoBlanco } from "./fondo-escudo";
import { crearDescargador } from "./descargador";
import { finDelLimite, generadorCodex, LimiteCodex } from "./generador-escudos";

vi.mock("@/lib/server/db", () => ({ exigirSesion: async () => {} }));

const { equipos, rfgfEscudos: escudos, rfgfClubes: clubes } = schema;
let conexion: ConexionDb;
let raiz: string;
beforeEach(async () => {
  conexion = await crearDbPrueba();
  raiz = await mkdtemp(path.join(os.tmpdir(), "santiso-test-escudo-"));
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  conexion.cerrar();
  await rm(raiz, { recursive: true, force: true });
});

it("exige host federativo, MIME de imagen y un máximo de 2 MB durante la descarga", async () => {
  const fetchSimulado = vi
    .fn()
    .mockResolvedValueOnce(
      new Response("no es una imagen", { headers: { "content-type": "text/html" } }),
    )
    .mockResolvedValueOnce(
      new Response(new Uint8Array(2 * 1024 * 1024 + 1), {
        headers: { "content-type": "image/png" },
      }),
    );
  vi.stubEnv("STUDIO_RFGF_RED", "0");
  vi.stubGlobal("santisoFixtureRfgf", fetchSimulado);
  await expect(
    crearDescargador().imagen("https://futgal.es.example.test/escudo.png"),
  ).rejects.toThrow("fuera de la federación");
  const url = "https://www.futgal.es/escudo.png";
  await expect(crearDescargador().imagen(url)).rejects.toThrow("no devolvió una imagen");
  await expect(crearDescargador().imagen(url)).rejects.toThrow("supera los 2 MB");
  expect(fetchSimulado).toHaveBeenCalledTimes(2);
});

it("admite el CDN de escudos solo para imágenes en la ruta federativa", async () => {
  const fetchSimulado = vi.fn(
    async () =>
      new Response(new Uint8Array([1, 2]), {
        headers: { "content-type": "image/jpeg" },
      }),
  );
  vi.stubEnv("STUDIO_RFGF_RED", "0");
  vi.stubGlobal("santisoFixtureRfgf", fetchSimulado);
  const d = crearDescargador();
  await expect(d.html(URL_JORNADA)).rejects.toThrow("fuera de la federación");
  await expect(d.imagen(URL_JORNADA.replace("/Clubes/", "/Otros/"))).rejects.toThrow(
    "fuera de la federación",
  );
  expect(await d.imagen(URL_JORNADA)).toEqual(Buffer.from([1, 2]));
  expect(fetchSimulado).toHaveBeenCalledExactlyOnceWith(
    new URL(URL_JORNADA),
    expect.objectContaining({
      headers: { "user-agent": expect.any(String) },
    }),
  );
});

it("envía los dos pasos, el nombre oficial y la nota por stdin y limpia la carpeta temporal", async () => {
  const directorio = path.join(raiz, "CLI ficticio");
  await mkdir(directorio);
  const js = path.join(directorio, "codex.js");
  await writeFile(
    js,
    `
    const fs = require("node:fs");
    const args = process.argv.slice(2);
    const orden = fs.readFileSync(0, "utf8");
    fs.copyFileSync(args.at(-2), "escudo.png");
    fs.writeFileSync("descripcion.json", JSON.stringify({ cwd: process.cwd(), args, orden }));
  `,
  );
  let entrada = js;
  if (process.platform === "win32") {
    entrada = path.join(raiz, "codex.cmd");
    await writeFile(entrada, 'node "%~dp0\\CLI ficticio\\codex.js" %*');
  }
  vi.stubEnv("STUDIO_CODEX_BIN", entrada);
  const original = path.join(raiz, "referencia.png");
  const bytes = await png();
  await writeFile(original, bytes);
  const r = await generadorCodex.generar(original, {
    club: "Victoria F.C.",
    nota: "Corrige la cinta",
  });
  const { cwd, args, orden } = JSON.parse(r.descripcion);
  expect(r.imagen).toEqual(bytes);
  expect(args).toEqual([
    "exec",
    "--skip-git-repo-check",
    "--sandbox",
    "workspace-write",
    "-c",
    'model_reasoning_effort="medium"',
    "-i",
    "original.png",
    "-",
  ]);
  expect(orden).toContain("descripcion.json");
  expect(orden).toContain("image_gen");
  expect(orden).toContain("#FFFFFF");
  expect(orden).toContain(
    'El nombre oficial del club en la federación es "Victoria F.C.". Úsalo solo para resolver letras dudosas o siglas del escudo; no añadas texto que no se vea en la imagen.',
  );
  expect(orden).toContain('"Corrige la cinta"');
  await expect(access(cwd)).rejects.toMatchObject({ code: "ENOENT" });
});

async function club(codigo: string, nombre = codigo) {
  await conexion.db.insert(clubes).values({ codigo, nombre, clave: codigo, leidoEn: "2026-11-20" });
}

async function equipo(nombre: string, datos: Partial<typeof equipos.$inferInsert> = {}) {
  const [fila] = await conexion.db
    .insert(equipos)
    .values({ nombre, clave: nombre, categoria: "Senior", ...datos })
    .returning();
  return fila!;
}

const URL_JORNADA = "https://rfgf.filesnovanet.es/pnfg/pimg/Clubes/Cruces.jpg";
const SIN_ORIGINAL = "La federación no publica un escudo para este club.";

it("reencola por URL nueva la ausencia y el genérico rechazado, y respeta los demás", async () => {
  const { db } = conexion;
  const observados = new Map<string, string>();
  for (const codigo of ["01", "02", "03", "04"]) {
    await club(codigo);
    const fila = await equipo(`Rival ${codigo}`, {
      clubCodigo: codigo,
      escudo: codigo === "04" ? "escudos/asignado.webp" : null,
    });
    observados.set(fila.id, URL_JORNADA);
  }
  await db.insert(escudos).values([
    { clubCodigo: "01", estado: "error", error: SIN_ORIGINAL },
    {
      clubCodigo: "02",
      estado: "rechazado",
      descripcion: '{ "tipo": "generico" }',
      propuesto: "escudos/generico.webp",
    },
    {
      clubCodigo: "03",
      estado: "rechazado",
      descripcion: '{"tipo":"real"}',
      original: "escudos-federacion/real.png",
    },
    { clubCodigo: "04", estado: "error", error: SIN_ORIGINAL },
  ]);
  await registrarEscudosObservados(db, observados);
  expect(await clubesSinOriginal(db)).toEqual(["01", "02"]);
  const html = vi.fn();
  const imagen = vi.fn(async () => png());
  await descargarEscudos(db, { html, imagen }, "22", raiz);
  expect(html).not.toHaveBeenCalled();
  expect(imagen.mock.calls).toEqual([[URL_JORNADA], [URL_JORNADA]]);
  expect(await db.select().from(escudos).orderBy(escudos.clubCodigo)).toMatchObject([
    { estado: "pendiente", original: expect.any(String), originalUrl: URL_JORNADA, error: null },
    {
      estado: "pendiente",
      original: expect.any(String),
      originalUrl: URL_JORNADA,
      propuesto: null,
    },
    {
      estado: "rechazado",
      descripcion: '{"tipo":"real"}',
      original: "escudos-federacion/real.png",
    },
    { estado: "error", error: SIN_ORIGINAL },
  ]);
  expect(await db.select().from(equipos).where(eq(equipos.clubCodigo, "04"))).toMatchObject([
    { escudo: "escudos/asignado.webp" },
  ]);
  await db
    .update(escudos)
    .set({ estado: "error", error: SIN_ORIGINAL, original: null })
    .where(eq(escudos.clubCodigo, "01"));
  await registrarEscudosObservados(db, observados);
  expect(await clubesSinOriginal(db)).toEqual([]);
});

it("sustituye una propuesta genérica por el original sin esperar a que se descarte", async () => {
  const { db } = conexion;
  await club("4606", "Merza Veteranos");
  const merza = await equipo("Merza Veteranos", { clubCodigo: "4606" });
  await db.insert(escudos).values({
    clubCodigo: "4606",
    estado: "propuesto",
    propuesto: "escudos/generico.webp",
    descripcion: '{"tipo":"generico"}',
  });
  await registrarEscudosObservados(db, new Map([[merza.id, URL_JORNADA]]));
  expect(await clubesSinOriginal(db)).toEqual(["4606"]);
  const html = vi.fn();
  await descargarEscudos(db, { html, imagen: async () => png() }, "22", raiz);
  expect(html).not.toHaveBeenCalled();
  expect(await escudosParaRevisar(db)).toMatchObject([
    { original: expect.any(String), propuesto: null, generico: false },
  ]);
});

it("permite descartar o aprobar el original de un genérico asignado y protege cambios manuales", async () => {
  const { db } = conexion;
  await club("4606", "Merza Veteranos");
  const generico = "escudos/generico.webp";
  const manual = "escudos/manual.webp";
  const merza = await equipo("Merza Veteranos", { clubCodigo: "4606", escudo: generico });
  const otro = await equipo("Merza B", { clubCodigo: "4606", escudo: generico });
  await db.insert(escudos).values({
    clubCodigo: "4606",
    estado: "aceptado",
    propuesto: generico,
    descripcion: '{"tipo":"generico"}',
  });
  const html = vi.fn();
  const d = { html, imagen: vi.fn(async () => png()) };
  const leer = async () => (await escudosParaRevisar(db))[0]!;
  const asignado = async (id: string) =>
    (await db.select().from(equipos).where(eq(equipos.id, id)))[0]?.escudo;
  const observar = (url: string) => registrarEscudosObservados(db, new Map([[merza.id, url]]));
  await observar(URL_JORNADA);
  expect(await clubesSinOriginal(db)).toEqual(["4606"]);
  await descargarEscudos(db, d, "22", raiz);
  const ficha = await leer();
  expect(ficha).toMatchObject({
    estado: "propuesto",
    sustituyeGenerico: true,
    original: expect.any(String),
    propuesto: generico,
  });
  expect(await asignado(merza.id)).toBe(generico);
  expect((await revisarEscudo(db, ficha, "aceptar", null, raiz)).ok).toBe(false);
  expect((await revisarEscudo(db, ficha, "descartar", null, raiz)).ok).toBe(true);
  expect(await leer()).toMatchObject({ estado: "aceptado", sustituyeGenerico: false });
  expect(await asignado(merza.id)).toBe(generico);
  await observar(URL_JORNADA);
  expect(await clubesSinOriginal(db)).toEqual([]);

  await observar(URL_JORNADA.replace("Cruces", "Merza"));
  await descargarEscudos(db, d, "22", raiz);
  expect(html).not.toHaveBeenCalled();
  expect(d.imagen).toHaveBeenCalledTimes(2);
  await db.update(equipos).set({ escudo: manual }).where(eq(equipos.id, otro.id));
  expect((await revisarEscudo(db, await leer(), "federacion", null, raiz)).ok).toBe(true);
  expect(await asignado(merza.id)).toMatch(/^escudos\//);
  expect(await asignado(merza.id)).not.toBe(generico);
  expect(await asignado(otro.id)).toBe(manual);
  expect(await leer()).toMatchObject({ estado: "aceptado", generico: false });
});

it.each([
  { via: "cola", estado: "pendiente" },
  { via: "lista", estado: "pendiente" },
  { via: "lista", estado: "propuesto" },
  { via: "revisión", estado: "propuesto" },
] as const)("cierra desde $via la sustitución en estado $estado si todos tienen escudo manual", async ({
  via,
  estado,
}) => {
  const { db } = conexion;
  const manual = "escudos/manual.webp";
  await club("4606", "Merza Veteranos");
  await equipo("Merza Veteranos", { clubCodigo: "4606", escudo: manual, escudo3d: true });
  const [fila] = await db
    .insert(escudos)
    .values({
      clubCodigo: "4606",
      estado,
      propuesto: "escudos/generico.webp",
      descripcion: '{"tipo":"generico"}',
      original: estado === "propuesto" ? "escudos-federacion/original.png" : null,
      error: estado === "pendiente" ? SIN_ORIGINAL : null,
    })
    .returning();
  if (via === "cola") {
    const d = { html: vi.fn(), imagen: vi.fn() };
    await descargarEscudos(db, d, "22", raiz);
    expect(d.html).not.toHaveBeenCalled();
    expect(d.imagen).not.toHaveBeenCalled();
  } else if (via === "lista") {
    expect(await escudosParaRevisar(db)).toMatchObject([
      { estado: "aceptado", sustituyeGenerico: false },
    ]);
  } else {
    await mkdir(path.join(raiz, "escudos-federacion"));
    await writeFile(path.join(raiz, fila!.original!), await png());
    expect(await revisarEscudo(db, fila!, "federacion", null, raiz)).toMatchObject({ ok: true });
  }
  expect(await db.select().from(escudos)).toMatchObject([{ estado: "aceptado", error: null }]);
  expect(await db.select().from(equipos)).toMatchObject([{ escudo: manual, escudo3d: true }]);
});

it.each(["fichero", "contenido"])(
  "propone el hermano aceptado cuando coincide el %s",
  async (criterio) => {
    const { db } = conexion;
    const original = "escudos-federacion/original.png";
    const asignado = "escudos/aceptado.webp";
    const bytes = await png();
    await mkdir(path.join(raiz, "escudos-federacion"));
    await writeFile(path.join(raiz, original), criterio === "contenido" ? bytes : await png(false));
    await club("01", "Club del veterano");
    await club("02", "Club del sénior");
    await equipo("Veterano", { clubCodigo: "01", escudoJornadaUrl: URL_JORNADA });
    await equipo("Sénior", { clubCodigo: "02", escudo: asignado });
    await db.insert(escudos).values({
      clubCodigo: "02",
      estado: "aceptado",
      original,
      originalUrl:
        criterio === "fichero"
          ? URL_JORNADA.replace("rfgf.filesnovanet.es", "www.futgal.es")
          : null,
    });
    const html = vi.fn(async () => "<h2>Datos del Club</h2>");
    const imagen = vi.fn(async () => bytes);
    await descargarEscudos(db, { html, imagen }, "22", raiz);
    expect(html).toHaveBeenCalledTimes(1);
    expect(imagen).toHaveBeenCalledExactlyOnceWith(URL_JORNADA);
    const propuesta = (await escudosParaRevisar(db)).find((fila) => fila.clubCodigo === "01");
    expect(propuesta).toMatchObject({
      estado: "propuesto",
      hermano: "Sénior",
      original,
      propuesto: asignado,
    });
  },
);

it("usa la URL que llega mientras se consulta una ficha vacía", async () => {
  const { db } = conexion;
  await club("01");
  const rival = await equipo("Rival", { clubCodigo: "01" });
  const html = vi.fn(async () => {
    await registrarEscudosObservados(db, new Map([[rival.id, URL_JORNADA]]));
    return "<h2>Datos del Club</h2>";
  });
  const imagen = vi.fn(async () => png());
  await descargarEscudos(db, { html, imagen }, "22", raiz);
  expect(html).toHaveBeenCalledTimes(1);
  expect(imagen).toHaveBeenCalledExactlyOnceWith(URL_JORNADA);
});

async function png(conFondo = true) {
  const blanco = Buffer.alloc(1000 * 1000 * 3, conFondo ? 255 : 0);
  const rojo = Buffer.from([255, 0, 0]);
  for (let y = 100; y < 900; y++) {
    for (let x = 100; x < 900; x++) rojo.copy(blanco, (y * 1000 + x) * 3);
  }
  return sharp(blanco, { raw: { width: 1000, height: 1000, channels: 3 } })
    .png()
    .toBuffer();
}

it("selecciona dos clubes distintos, descarga bytes intactos y registra una ausencia sin repetir", async () => {
  const { db } = conexion;
  for (const codigo of ["01", "02", "03", "04", "05", "06"]) await club(codigo);
  await equipo("A", { clubCodigo: "01" });
  await equipo("AV", { clubCodigo: "01", categoria: "Veteranos" });
  await equipo("B", { clubCodigo: "02" });
  await equipo("C", { clubCodigo: "03" });
  await equipo("Propio", { clubCodigo: "04", esPropio: true });
  await equipo("Ya tiene escudo", { clubCodigo: "05", escudo: "escudos/viejo.webp" });
  await equipo("Ya revisado", { clubCodigo: "06" });
  await equipo("Sin club");
  await db.insert(escudos).values({ clubCodigo: "06", estado: "rechazado" });
  expect(await clubesSinOriginal(db)).toEqual(["01", "02"]);
  const bytes = await sharp({
    create: { width: 100, height: 110, channels: 3, background: "#f00" },
  })
    .jpeg()
    .toBuffer();
  const html = vi.fn(async (url: string) =>
    new URL(url).searchParams.get("codclub") === "01"
      ? '<img src="/pnfg/pimg/bandera.gif"><img src="/pnfg/pimg/Clubes/00100_Bastavales.jpg">'
      : '<img src="/pnfg/pimg/bandera.gif">',
  );
  const imagen = vi.fn(async () => bytes);
  const temporada = codigoTemporadaEscudos("2026/27");
  expect(temporada).toBe("22");
  await descargarEscudos(db, { html, imagen }, temporada!, raiz);
  expect(html).toHaveBeenCalledTimes(2);
  expect(new URL(html.mock.calls[0]![0]).searchParams.get("cod_primaria")).toBe("1000123");
  expect(imagen).toHaveBeenCalledExactlyOnceWith(
    "https://www.futgal.es/pnfg/pimg/Clubes/00100_Bastavales.jpg",
  );
  const [primero, segundo] = await db.select().from(escudos).orderBy(escudos.clubCodigo);
  expect(primero).toMatchObject({ clubCodigo: "01", estado: "pendiente" });
  expect(await readFile(path.join(raiz, primero!.original!))).toEqual(bytes);
  expect(segundo).toMatchObject({
    clubCodigo: "02",
    estado: "error",
    original: null,
    error: expect.stringMatching(/no publica/),
  });
  expect(await clubesSinOriginal(db)).toEqual(["03"]);
  await revisarEscudo(db, segundo!, "repetir", null, raiz);
  expect(await clubesSinOriginal(db)).toEqual(["02", "03"]);
});

async function encolar(codigo: string, nombre?: string) {
  const { db } = conexion;
  await club(codigo, nombre);
  await equipo(`Rival ${codigo}`, { clubCodigo: codigo, escudo3d: true });
  const original = `escudos-federacion/${codigo}.png`;
  await mkdir(path.join(raiz, "escudos-federacion"), { recursive: true });
  await writeFile(path.join(raiz, original), await png());
  const [fila] = await db
    .insert(escudos)
    .values({ clubCodigo: codigo, original, nota: "Corrige la cinta" })
    .returning();
  return fila!;
}

it("genera con candado, guarda WebP y acepta para todos los rivales sin pisar otros escudos", async () => {
  const { db } = conexion;
  const primero = await encolar("11", "Victoria F.C.");
  await equipo("Veteranos", { clubCodigo: "11", categoria: "Veteranos" });
  await equipo("Propio", { clubCodigo: "11", esPropio: true });
  await encolar("22");

  const salida = { imagen: await png(), descripcion: '{"forma":"circular"}' };
  const espera = Promise.withResolvers<typeof salida>();
  const iniciado = Promise.withResolvers<void>();
  const generar = vi.fn(() => {
    iniciado.resolve();
    return espera.promise;
  });
  const generacion = generarSiguienteEscudo(db, { generar }, raiz);
  await iniciado.promise;
  await generarSiguienteEscudo(db, { generar }, raiz);
  expect(generar).toHaveBeenCalledExactlyOnceWith(path.join(raiz, primero.original!), {
    club: "Victoria F.C.",
    nota: primero.nota,
  });
  espera.resolve(salida);
  await generacion;

  expect(await contarEscudosPropuestos(db)).toBe(1);
  const ficha = (await escudosParaRevisar(db)).find((r) => r.clubCodigo === "11")!;
  expect(ficha).toMatchObject({
    estado: "propuesto",
    intentos: 0,
    equipos: expect.arrayContaining([
      expect.objectContaining({ nombre: "Veteranos", categoria: "Veteranos" }),
    ]),
  });
  expect(
    (await db.select().from(escudos).where(eq(escudos.clubCodigo, "11")))[0]?.descripcion,
  ).toBe(salida.descripcion);
  expect(await sharp(await readFile(path.join(raiz, ficha.propuesto!))).metadata()).toMatchObject({
    format: "webp",
    hasAlpha: true,
  });
  await equipo("Lo tenía", { clubCodigo: "11", escudo: "escudos/viejo.webp", escudo3d: true });
  expect(await revisarEscudo(db, ficha, "aceptar", null, raiz)).toMatchObject({ ok: true });
  expect(await contarEscudosPropuestos(db)).toBe(0);
  expect(await revisarEscudo(db, ficha, "aceptar", null, raiz)).toMatchObject({ ok: false });
  const filas = Object.fromEntries((await db.select().from(equipos)).map((e) => [e.nombre, e]));
  expect(filas["Rival 11"]).toMatchObject({ escudo: ficha.propuesto, escudo3d: false });
  expect(filas.Veteranos).toMatchObject({ escudo: ficha.propuesto, escudo3d: false });
  expect(filas["Lo tenía"]).toMatchObject({ escudo: "escudos/viejo.webp", escudo3d: true });
  expect(filas.Propio?.escudo).toBeNull();
});

it("recupera un huérfano y pasa a error tras tres fallos, incluido un fondo que no se puede limpiar", async () => {
  const { db } = conexion;
  await encolar("33");
  await db.update(escudos).set({ estado: "generando" });
  await recuperarEscudosHuerfanos(db);
  const leer = async () => (await db.select().from(escudos))[0]!;
  expect(await leer()).toMatchObject({ estado: "pendiente", intentos: 0 });
  const salida = { imagen: await png(false), descripcion: "{}" };
  const generar = vi
    .fn()
    .mockRejectedValueOnce(new Error("Tiempo agotado"))
    .mockResolvedValue(salida);
  await generarSiguienteEscudo(db, { generar }, raiz);
  expect(await leer()).toMatchObject({ estado: "pendiente", intentos: 1, error: "Tiempo agotado" });
  await generarSiguienteEscudo(db, { generar }, raiz);
  expect(await leer()).toMatchObject({
    estado: "pendiente",
    intentos: 2,
    error: "Fondo no limpio.",
  });
  await generarSiguienteEscudo(db, { generar }, raiz);
  await generarSiguienteEscudo(db, { generar }, raiz);
  expect(await leer()).toMatchObject({ estado: "error", intentos: 3, propuesto: null });
  expect(generar).toHaveBeenCalledTimes(3);
  expect(await revisarEscudo(db, await leer(), "repetir", "Otra cinta", raiz)).toMatchObject({
    ok: true,
  });
  expect(await leer()).toMatchObject({
    estado: "pendiente",
    intentos: 0,
    error: null,
    nota: "Otra cinta",
  });
  expect(await revisarEscudo(db, await leer(), "federacion", null, raiz)).toMatchObject({
    ok: true,
  });
  const [rival] = await db.select().from(equipos);
  expect(await sharp(await readFile(path.join(raiz, rival!.escudo!))).metadata()).toMatchObject({
    format: "webp",
  });
});

it("con la cuota de ChatGPT agotada no cuenta el intento y espera hasta la hora indicada", async () => {
  const { db } = conexion;
  reiniciarPausaEscudos();
  await encolar("44");
  const ahora = new Date(2026, 10, 20, 11, 20);
  const hasta = finDelLimite("ERROR: You've hit your usage limit. try again at 11:51 AM.", ahora);
  expect([hasta.getHours(), hasta.getMinutes()]).toEqual([11, 52]);
  expect(finDelLimite("try again at 1:05 PM", ahora).getHours()).toBe(13);
  expect(finDelLimite("sin hora", ahora).getTime()).toBe(ahora.getTime() + 3_600_000);

  const generar = vi
    .fn()
    .mockRejectedValueOnce(new LimiteCodex(hasta))
    .mockResolvedValue({ imagen: await png(), descripcion: "{}" });
  const leer = async () => (await db.select().from(escudos))[0]!;
  await generarSiguienteEscudo(db, { generar }, raiz, ahora.getTime());
  expect(await leer()).toMatchObject({ estado: "pendiente", intentos: 0 });
  expect((await leer()).error).toMatch(/Cuota de ChatGPT agotada/);
  // Antes de la hora no se vuelve a lanzar Codex.
  await generarSiguienteEscudo(db, { generar }, raiz, hasta.getTime() - 1);
  expect(generar).toHaveBeenCalledTimes(1);
  await generarSiguienteEscudo(db, { generar }, raiz, hasta.getTime());
  expect(generar).toHaveBeenCalledTimes(2);
  expect(await leer()).toMatchObject({ estado: "propuesto", intentos: 0, error: null });
  reiniciarPausaEscudos();
});

it("quita el blanco exterior, conserva el interior blanco y desmezcla el borde de un círculo rojo", () => {
  const lado = 17;
  const rgb = new Uint8Array(lado * lado * 3).fill(255);
  for (let y = 0; y < lado; y++) {
    for (let x = 0; x < lado; x++) {
      const radio = Math.hypot(x - 8, y - 8);
      const i = (y * lado + x) * 3;
      if (radio > 2 && radio <= 5) rgb.set([255, 0, 0], i);
      if (radio > 5 && radio <= 6) rgb.set([255, 127, 127], i);
    }
  }
  const rgba = quitarFondoBlanco(rgb, lado, lado);
  const pixel = (x: number, y: number) => [
    ...rgba.subarray((y * lado + x) * 4, (y * lado + x) * 4 + 4),
  ];
  expect(pixel(0, 0)).toEqual([0, 0, 0, 0]);
  expect(pixel(8, 8)).toEqual([255, 255, 255, 255]);
  expect(pixel(8, 12)).toEqual([255, 0, 0, 255]);
  expect(pixel(8, 14)).toEqual([255, 0, 0, 128]);
});

it("dibuja un escudo transparente con iniciales y colores reconocidos", async () => {
  expect(inicialesEscudo("C.D. O Val das Flores S.D.")).toBe("VF");
  expect(inicialesEscudo("S.D. A Baña")).toBe("B");
  expect(coloresEscudo({ color: "#123456", color2: "#ABCDEF", camiseta: "vermella" })).toEqual([
    "#123456",
    "#abcdef",
  ]);
  expect(
    coloresEscudo({ color: null, color2: null, camiseta: "Rayas vermellas e brancas" }),
  ).toEqual(["#c8102e", "#ffffff"]);
  expect(coloresEscudo({ color: null, color2: null, camiseta: "Arlequinada" })).toEqual([
    "#20242b",
    "#f4c300",
  ]);
  const imagen = await dibujarEscudoGenerico({
    nombre: "Val das Flores",
    color: "#123456",
    color2: "#abcdef",
    camiseta: null,
  });
  const { data } = await sharp(imagen).raw().toBuffer({ resolveWithObject: true });
  const pixel = (x: number, y: number) => [
    ...data.subarray((y * 1440 + x) * 4, (y * 1440 + x) * 4 + 4),
  ];
  expect(pixel(0, 0)[3]).toBe(0);
  expect(pixel(720, 360)).toEqual([18, 52, 86, 255]);
  expect(pixel(720, 1080)).toEqual([171, 205, 239, 255]);
});

it("recoge una ausencia histórica y propone un WebP de 1200 px aunque la IA esté apagada", async () => {
  const { db } = conexion;
  await club("77", "C.D. A Baña");
  await equipo("A Baña", { clubCodigo: "77", color: "#123456" });
  await db.insert(escudos).values({
    clubCodigo: "77",
    estado: "error",
    error: "La federación no publica un escudo para este club.",
  });
  await generarSiguienteEscudo(db, null, raiz);
  const [ficha] = await escudosParaRevisar(db);
  expect(ficha).toMatchObject({ estado: "propuesto", generico: true, original: null });
  expect(await sharp(await readFile(path.join(raiz, ficha!.propuesto!))).metadata()).toMatchObject({
    format: "webp",
    width: 1200,
    height: 1200,
    hasAlpha: true,
  });
  expect((await db.select().from(equipos))[0]?.escudo).toBeNull();
  await revisarEscudo(db, ficha!, "aceptar", null, raiz);
  expect((await escudosParaRevisar(db))[0]).toMatchObject({ estado: "aceptado", generico: true });
});

it.each([
  ["Veteranos A Baña", "S.D. A Baña", true],
  ["Veteranos Bertamirans", "Bertamirans F.C.", true],
  ["Veteranos Vista Alegre S.D.", "Vista Alegre S.D.", true],
  ["Veteranos S.D. Bandeira", "S.D. Bandeira", true],
  ["Veteranos Sporting Cruces", "S.D. Cruces", false],
  ["Veteranos C.F. Lousame", "Lesende C.F. Concello de Lousame", false],
])("revisa el parentesco entre %s y %s antes de generar", async (nombre, origen, exacto) => {
  const { db } = conexion;
  await club("90", nombre);
  await club("91", origen);
  const imagen = "escudos/ya-asignado.webp";
  await equipo(origen, { clubCodigo: "91", escudo: imagen, escudo3d: true });
  await equipo(nombre, { clubCodigo: "90", categoria: "Veteranos" });
  await db.insert(escudos).values({
    clubCodigo: "90",
    estado: "error",
    error: "La federación no publica un escudo para este club.",
  });
  const generar = vi.fn();
  await generarSiguienteEscudo(db, { generar }, raiz);
  expect(generar).not.toHaveBeenCalled();
  const leer = async () => (await db.select().from(equipos).where(eq(equipos.clubCodigo, "90")))[0];
  if (exacto) {
    expect(await leer()).toMatchObject({ escudo: imagen, escudo3d: true });
    return;
  }
  expect((await leer())?.escudo).toBeNull();
  const [ficha] = await escudosParaRevisar(db);
  expect(ficha).toMatchObject({ estado: "propuesto", hermano: origen, propuesto: imagen });
  await revisarEscudo(db, ficha!, "descartar", null, raiz);
  await generarSiguienteEscudo(db, null, raiz);
  expect((await escudosParaRevisar(db))[0]).toMatchObject({ estado: "propuesto", generico: true });
});

it("reutiliza por código antes de consultar la federación", async () => {
  const { db } = conexion;
  await club("80");
  await equipo("Senior", { clubCodigo: "80", escudo: "escudos/senior.webp" });
  await equipo("Nombre distinto", { clubCodigo: "80", categoria: "Veteranos" });
  const html = vi.fn();
  await descargarEscudos(db, { html, imagen: vi.fn() }, "22", raiz);
  expect(html).not.toHaveBeenCalled();
  expect(
    (await db.select().from(equipos).where(eq(equipos.nombre, "Nombre distinto")))[0]?.escudo,
  ).toBe("escudos/senior.webp");
});
