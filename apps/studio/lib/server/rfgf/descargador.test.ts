import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { crearDescargador } from "./descargador";

import { crearDbPrueba } from "@santiso/db/testing";
import { schema, type ConexionDb } from "@santiso/db";

let conexion: ConexionDb;

const url = "https://www.futgal.es/prueba";
let ahora: number;
const red = vi.fn<typeof fetch>();
beforeEach(async () => {
  conexion = await crearDbPrueba();
  globalThis.santisoConexionDb = Promise.resolve(conexion);
  ahora = 0;
  red.mockReset();
  vi.stubGlobal("fetch", red);
  vi.stubGlobal("santisoTransporteRfgf", undefined);
  vi.stubGlobal("santisoRelojRfgf", {
    ahora: () => ahora,
    esperar: async (ms: number) => {
      ahora += ms;
    },
  });
  vi.stubEnv("STUDIO_RFGF_RED", "0");
  vi.stubGlobal("santisoFixtureRfgf", red);
  vi.stubEnv("STUDIO_RFGF_AUTO", "0");
});
afterEach(() => {
  conexion.cerrar();
  globalThis.santisoConexionDb = undefined;
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("comparte sesión y pausa incluso entre operaciones simultáneas, sin duplicar un HTML corto", async () => {
  const tiempos: number[] = [];
  red.mockImplementation(async () => {
    tiempos.push(ahora);
    return new Response("<b>Club</b>", { headers: { "set-cookie": "sesion=prueba" } });
  });
  await Promise.all([crearDescargador().html(url), crearDescargador().html(url)]);
  expect(tiempos).toEqual([0, 1500]);
  expect(red.mock.calls[1]?.[1]?.headers).toMatchObject({ cookie: "sesion=prueba" });
});

it("separa unidades de fondo 20 segundos y deja el botón a 1,5 segundos", async () => {
  const tiempos: number[] = [];
  red.mockImplementation(async () => { tiempos.push(ahora); return new Response("club"); });
  await crearDescargador(1, true).html(url);
  await crearDescargador(1, true).html(url);
  await crearDescargador().html(url);
  expect(tiempos).toEqual([0, 20_000, 21_500]);
});

it("continúa la redirección interrumpida por el presupuesto del tramo", async () => {
  red.mockResolvedValueOnce(Response.redirect(url + "/destino"));
  red.mockResolvedValueOnce(new Response("club"));
  await expect(crearDescargador(1, true).html(url)).rejects.toThrow("Presupuesto");
  expect(await crearDescargador(1, true).html(url)).toBe("club");
  expect(red.mock.calls.map(([url]) => String(url))).toEqual([url, url + "/destino"]);
});

it("persiste la cuota y la reinicia en la medianoche de Madrid", async () => {
  ahora = Date.parse("2026-07-01T21:59:20Z");
  await conexion.db.insert(schema.ajustes).values({ id: "rfgf:peticiones:2026-07-01", valor: 1499 });
  red.mockImplementation(async () => new Response("club"));
  await crearDescargador(1, true).html(url);
  globalThis.santisoTransporteRfgf = undefined;
  await expect(crearDescargador(1, true).html(url)).rejects.toThrow("Límite diario");
  await crearDescargador().html(url);
  ahora = Date.parse("2026-07-01T22:00:00Z");
  await crearDescargador(1, true).html(url);
  expect(red).toHaveBeenCalledTimes(3);
});

it("descuenta redirecciones y reintentos del presupuesto de la operación", async () => {
  red.mockResolvedValueOnce(Response.redirect(url + "/destino"));
  red.mockResolvedValueOnce(
    new Response("<html></html>", { headers: { "set-cookie": "sesion=1" } }),
  );
  red.mockResolvedValueOnce(new Response("Club"));
  await expect(crearDescargador(2).html(url)).rejects.toThrow("Presupuesto");
  expect(red).toHaveBeenCalledTimes(2);
  await expect(crearDescargador(1).html(url)).resolves.toBe("Club");
});

it.each([429, 503])(
  "corta todo el transporte después de HTTP %i y vuelve a abrirlo",
  async (status) => {
    red.mockResolvedValueOnce(new Response(null, { status }));
    red.mockResolvedValueOnce(new Response("Club"));
    await expect(crearDescargador().pdf(url)).rejects.toThrow(String(status));
    expect(await conexion.db.select().from(schema.ajustes)).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "rfgf:salud:corte", valor: {
        fecha: new Date(0).toISOString(), hasta: new Date(600_000).toISOString(), motivo: `HTTP ${status}`,
      } }),
    ]));
    ahora += 599_999;
    await expect(crearDescargador().html(url)).rejects.toThrow("en pausa");
    expect(red).toHaveBeenCalledTimes(1);
    ahora++;
    await expect(crearDescargador().html(url)).resolves.toBe("Club");
  },
);

it("dos respuestas sin firma PDF abren el corte, incluso entre operaciones", async () => {
  red.mockImplementation(async () => new Response("<html>error</html>"));
  await expect(crearDescargador(1).pdf(url)).rejects.toThrow("Presupuesto");
  await expect(crearDescargador().pdf(url)).rejects.toThrow("dos veces seguidas");
  await expect(crearDescargador().imagen(url)).rejects.toThrow("en pausa");
  expect(red).toHaveBeenCalledTimes(2);
});

it("una página en blanco tras abrir sesión es la web caída: pausa, no «sin publicar»", async () => {
  red.mockImplementation(async () => new Response("", { headers: { "set-cookie": "sesion=1" } }));
  await expect(crearDescargador().html(url)).rejects.toThrow("página vacía");
  await expect(crearDescargador().html(url)).rejects.toThrow("en pausa");
  expect(red).toHaveBeenCalledTimes(2);
});

it("un PDF válido interrumpe la racha de fallos", async () => {
  for (const cuerpo of ["HTML", "%PDF-1", "HTML", "%PDF-2"]) {
    red.mockResolvedValueOnce(new Response(cuerpo));
  }
  await crearDescargador().pdf(url);
  expect(new TextDecoder().decode(await crearDescargador().pdf(url))).toBe("%PDF-2");
});

it("sin simulador se exige permiso de red", async () => {
  vi.stubEnv("STUDIO_RFGF_RED", "0");
  vi.stubGlobal("santisoFixtureRfgf", undefined);
  await expect(crearDescargador().html(url)).rejects.toThrow("desactivada");
  expect(red).not.toHaveBeenCalled();
});

it("la precarga sirve el CDN con la red apagada y registra un host imprevisto", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "santiso-simulador-"));
  vi.stubEnv("SANTISO_E2E_DIR", dir);
  vi.stubEnv("STUDIO_RFGF_RED", "0");
  vi.stubGlobal("santisoFixtureRfgf", undefined);
  try {
    await import("../../../e2e-escritura/federacion-simulada.mjs");
    const imagen = await crearDescargador().imagen(
      "https://rfgf.filesnovanet.es/pnfg/pimg/Clubes/1.png",
    );
    expect(Buffer.from(imagen.subarray(1, 4)).toString()).toBe("PNG");
    await expect(fetch("https://imprevisto.invalid/escudo.png")).rejects.toThrow("sin fixture");
    const registro = await readFile(path.join(dir, "peticiones-rfgf.jsonl"), "utf8");
    const tipos = registro.trim().split("\n").map((linea) => JSON.parse(linea).tipo);
    expect(tipos).toEqual(["imagen", "imprevista"]);
    expect(process.env.STUDIO_RFGF_RED).toBe("0");
    expect(red).not.toHaveBeenCalled();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
