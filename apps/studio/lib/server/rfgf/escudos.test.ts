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
  escudosParaRevisar,
  generarSiguienteEscudo,
  recuperarEscudosHuerfanos,
  reiniciarPausaEscudos,
  revisarEscudo,
} from "./escudos";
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
  vi.stubGlobal("fetch", fetchSimulado);
  await expect(
    crearDescargador().imagen("https://futgal.es.example.test/escudo.png"),
  ).rejects.toThrow("fuera de la federación");
  const url = "https://www.futgal.es/escudo.png";
  await expect(crearDescargador().imagen(url)).rejects.toThrow("no devolvió una imagen");
  await expect(crearDescargador().imagen(url)).rejects.toThrow("supera los 2 MB");
  expect(fetchSimulado).toHaveBeenCalledTimes(2);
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
  await conexion.db
    .insert(equipos)
    .values({ nombre, clave: nombre, categoria: "Senior", ...datos });
}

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
  await equipo("Lo tenía", { clubCodigo: "11", escudo: "escudos/viejo.webp", escudo3d: true });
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

  const ficha = (await escudosParaRevisar(db)).find((r) => r.clubCodigo === "11")!;
  expect(ficha).toMatchObject({
    estado: "propuesto",
    intentos: 0,
    equipos: expect.arrayContaining([{ nombre: "Veteranos", categoria: "Veteranos" }]),
  });
  expect(
    (await db.select().from(escudos).where(eq(escudos.clubCodigo, "11")))[0]?.descripcion,
  ).toBe(salida.descripcion);
  expect(await sharp(await readFile(path.join(raiz, ficha.propuesto!))).metadata()).toMatchObject({
    format: "webp",
    hasAlpha: true,
  });
  expect(await revisarEscudo(db, ficha, "aceptar", null, raiz)).toMatchObject({ ok: true });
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
