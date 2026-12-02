import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, expect, it, vi } from "vitest";
import type { EventoDirecto } from "@/lib/directo/tipos";

const anterior = process.env.SANTISO_DATA_DIR;
afterEach(async () => {
  const conexion = await globalThis.santisoConexionDb;
  conexion?.cerrar();
  globalThis.santisoConexionDb = undefined;
  if (anterior === undefined) delete process.env.SANTISO_DATA_DIR;
  else process.env.SANTISO_DATA_DIR = anterior;
  vi.restoreAllMocks();
});

async function preparar() {
  process.env.SANTISO_DATA_DIR = mkdtempSync(path.join(tmpdir(), "santiso-directo-"));
  vi.resetModules();
  globalThis.santisoConexionDb = undefined;
  const bd = await import("@santiso/db");
  const { db, cerrar } = await bd.abrirDb(
    bd.urlArchivo(path.join(process.env.SANTISO_DATA_DIR, "santiso.db")),
  );
  await bd.migrarBd(db);
  const s = bd.schema;
  const [t] = await db.insert(s.temporadas).values({ nombre: "2026/27", activa: true }).returning();
  const [c] = await db
    .insert(s.competiciones)
    .values({ temporadaId: t!.id, nombre: "Liga", categoria: "Senior" })
    .returning();
  const [club, rival] = await db
    .insert(s.equipos)
    .values([
      { nombre: "Santiso", clave: "santiso", categoria: "Senior", esPropio: true },
      { nombre: "Rival", clave: "rival", categoria: "Senior" },
    ])
    .returning();
  const [jornada] = await db
    .insert(s.jornadas)
    .values({ competicionId: c!.id, numero: 1 })
    .returning();
  const [p, otro] = await db
    .insert(s.partidos)
    .values([
      { jornadaId: jornada!.id, equipoLocalId: rival!.id, equipoVisitanteId: club!.id },
      { jornadaId: jornada!.id, equipoLocalId: club!.id, equipoVisitanteId: rival!.id },
    ])
    .returning();
  const personas = await db
    .insert(s.jugadores)
    .values([{ nombre: "Brais" }, { nombre: "Iago" }, { nombre: "Pablo" }])
    .returning();
  await db.insert(s.jugadoresTemporada).values(
    personas.map((j, i) => ({
      temporadaId: t!.id,
      categoria: "Senior" as const,
      jugadorId: j.id,
      dorsal: [9, 6, 1][i]!,
    })),
  );
  cerrar();
  const acciones = await import("./directo");
  const { db: conexion } = await (await import("@/lib/server/db")).obtenerDb();
  return { s, p: p!, otro: otro!, personas, acciones, db: conexion };
}

const evento = (extra: Partial<EventoDirecto> = {}): EventoDirecto => ({
  id: "m-1",
  tipo: "gol",
  lado: "propio",
  propia: false,
  parte: 1,
  minuto: 23,
  jugadorId: null,
  jugadorSaleId: null,
  dorsal: 9,
  dorsalSale: null,
  nota: "",
  ...extra,
});

it("cargarDirecto sin libreta: reloj inicial, sin eventos y plantilla ordenada por dorsal", async () => {
  const { p, acciones } = await preparar();
  const r = await acciones.cargarDirecto(p.id);
  expect(r.ok).toBe(true);
  if (!r.ok) return;
  expect(r.datos.reloj).toMatchObject({ estado: "previo", duracionParte: 45 });
  expect(r.datos.eventos).toEqual([]);
  expect(r.datos.jugadores.map((j) => j.dorsal)).toEqual([1, 6, 9]);
  expect(r.datos.partido).toMatchObject({
    local: "Rival",
    visitante: "Santiso",
    somosLocal: false,
    categoria: "Senior",
  });
  expect(await acciones.cargarDirecto("no-existe")).toMatchObject({ ok: false });
});

it("con convocatoria solo salen los convocados", async () => {
  const { s, p, personas, acciones, db } = await preparar();
  await db.insert(s.partidoConvocatorias).values({ partidoId: p.id });
  await db.insert(s.partidoConvocados).values({ partidoId: p.id, jugadorId: personas[0]!.id });
  const r = await acciones.cargarDirecto(p.id);
  expect(r.ok && r.datos.jugadores).toEqual([{ id: personas[0]!.id, nombre: "Brais", dorsal: 9 }]);
});

it("respuesta perdida, colisión, edición y borrado concurrentes", async () => {
  const { p, acciones } = await preparar();
  const enviar = async (op: import("@/lib/directo/tipos").OperacionDirecto, aplicadas: number) =>
    expect(await acciones.aplicarDirecto(p.id, [op])).toMatchObject({
      ok: true,
      datos: { aplicadas },
    });
  const original = evento();
  const editado = evento({ nota: "Primer móvil" });
  const alternativo = evento({ nota: "Segundo móvil" });
  await enviar({ op: "guardar", evento: original }, 0);
  await enviar({ op: "guardar", base: null, evento: original }, 1);
  await enviar({ op: "guardar", base: null, evento: original }, 1);
  await enviar({ op: "guardar", base: null, evento: alternativo }, 0);
  await enviar({ op: "guardar", base: original, evento: editado }, 1);
  await enviar({ op: "guardar", base: original, evento: editado }, 1);
  await enviar({ op: "guardar", base: original, evento: alternativo }, 0);
  await enviar({ op: "borrar", id: original.id, base: original }, 0);
  await enviar({ op: "borrar", id: original.id, base: editado }, 1);
  await enviar({ op: "borrar", id: original.id, base: editado }, 1);
  await enviar({ op: "guardar", base: editado, evento: alternativo }, 0);
  expect(await acciones.refrescarDirecto(p.id)).toMatchObject({ datos: { eventos: [] } });
});

it("dos relojes parten del mismo estado y se pierde la primera respuesta", async () => {
  const { p, acciones } = await preparar();
  const { RELOJ_INICIAL: base, ejecutarPaso } = await import("@/lib/directo/reloj");
  const empezar = (instante: number) => {
    const comando = { accion: "empezar" as const, instante };
    return acciones.aplicarDirecto(p.id, [
      { op: "reloj", base, comando, reloj: ejecutarPaso(base, comando)! },
    ]);
  };
  expect(await empezar(1000)).toMatchObject({ datos: { aplicadas: 1 } });
  expect(await empezar(1000)).toMatchObject({ datos: { aplicadas: 1 } });
  expect(await empezar(1001)).toMatchObject({
    datos: { aplicadas: 0, reloj: { inicioParte: 1000 } },
  });
});

it("eventos ordenados por parte y minuto", async () => {
  const { p, acciones } = await preparar();
  await acciones.aplicarDirecto(p.id, [
    { op: "guardar", base: null, evento: evento({ id: "a", parte: 2, minuto: 50 }) },
    { op: "guardar", base: null, evento: evento({ id: "b", parte: 1, minuto: 47 }) },
    { op: "guardar", base: null, evento: evento({ id: "c", parte: 1, minuto: 10 }) },
  ]);
  const r = await acciones.cargarDirecto(p.id);
  expect(r.ok && r.datos.eventos.map((e) => e.id)).toEqual(["c", "b", "a"]);
});

it("id de otro partido: fallo y nada cambia", async () => {
  const { p, otro, acciones } = await preparar();
  await acciones.aplicarDirecto(otro.id, [{ op: "guardar", base: null, evento: evento() }]);
  const r = await acciones.aplicarDirecto(p.id, [
    { op: "guardar", base: null, evento: evento({ minuto: 80 }) },
  ]);
  expect(r).toMatchObject({ ok: false });
  const enOtro = await acciones.cargarDirecto(otro.id);
  expect(enOtro.ok && enOtro.datos.eventos[0]!.minuto).toBe(23);
  // Borrar desde otro partido tampoco toca nada.
  await acciones.aplicarDirecto(p.id, [{ op: "borrar", id: "m-1" }]);
  const sigue = await acciones.cargarDirecto(otro.id);
  expect(sigue.ok && sigue.datos.eventos).toHaveLength(1);
});

it("operación inválida: fallo y las anteriores no se aplican", async () => {
  const { p, acciones } = await preparar();
  const r = await acciones.aplicarDirecto(p.id, [
    { op: "guardar", base: null, evento: evento({ id: "a" }) },
    { op: "guardar", base: null, evento: evento({ id: "b" }) },
    { op: "guardar", base: null, evento: evento({ id: "c", tipo: "penalti" as never }) },
  ]);
  expect(r).toMatchObject({ ok: false });
  const r2 = await acciones.aplicarDirecto(p.id, [
    { op: "guardar", base: null, evento: evento({ id: "d", parte: 3 as never }) },
  ]);
  expect(r2).toMatchObject({ ok: false });
  const c = await acciones.cargarDirecto(p.id);
  expect(c.ok && c.datos.eventos).toEqual([]);
});

it("no toca el acta ni el partido; jugador borrado conserva el dorsal", async () => {
  const { s, p, personas, acciones, db } = await preparar();
  const [antes] = await db.select().from(s.partidos).where(eq(s.partidos.id, p.id));
  await acciones.aplicarDirecto(p.id, [
    { op: "guardar", base: null, evento: evento({ jugadorId: personas[2]!.id, dorsal: 1 }) },
  ]);
  expect(await db.select().from(s.partidoEventos)).toEqual([]);
  expect(await db.select().from(s.partidoParticipaciones)).toEqual([]);
  const [despues] = await db.select().from(s.partidos).where(eq(s.partidos.id, p.id));
  expect(despues).toEqual(antes);
  await db.delete(s.jugadoresTemporada).where(eq(s.jugadoresTemporada.jugadorId, personas[2]!.id));
  await db.delete(s.jugadores).where(eq(s.jugadores.id, personas[2]!.id));
  const r = await acciones.cargarDirecto(p.id);
  expect(r.ok && r.datos.eventos[0]).toMatchObject({ jugadorId: null, dorsal: 1 });
});

it("un jugador que ya no existe no atasca el lote: se guarda sin jugador y con su dorsal", async () => {
  const { p, acciones } = await preparar();
  const r = await acciones.aplicarDirecto(p.id, [
    {
      op: "guardar",
      base: null,
      evento: evento({ id: "a", jugadorId: "borrado", jugadorSaleId: "otro" }),
    },
    { op: "guardar", base: null, evento: evento({ id: "b" }) },
  ]);
  expect(r).toMatchObject({ ok: true, datos: { aplicadas: 2 } });
  const c = await acciones.cargarDirecto(p.id);
  expect(
    c.ok && c.datos.eventos.map((e) => [e.id, e.jugadorId, e.jugadorSaleId, e.dorsal]),
  ).toEqual([
    ["a", null, null, 9],
    ["b", null, null, 9],
  ]);
});

it("rechaza abrir o apuntar en directo un partido de Veteranos", async () => {
  const { s, acciones, db } = await preparar();
  const [t] = await db.select().from(s.temporadas);
  const [compVet] = await db
    .insert(s.competiciones)
    .values({ temporadaId: t!.id, nombre: "Liga Veteranos", categoria: "Veteranos" })
    .returning();
  const [clubVet, rivalVet] = await db
    .insert(s.equipos)
    .values([
      { nombre: "Santiso Vet", clave: "santiso vet", categoria: "Veteranos", esPropio: true },
      { nombre: "Rival Vet", clave: "rival vet", categoria: "Veteranos" },
    ])
    .returning();
  const [jornadaVet] = await db
    .insert(s.jornadas)
    .values({ competicionId: compVet!.id, numero: 1 })
    .returning();
  const [partidoVet] = await db
    .insert(s.partidos)
    .values({
      jornadaId: jornadaVet!.id,
      equipoLocalId: clubVet!.id,
      equipoVisitanteId: rivalVet!.id,
    })
    .returning();

  expect(await acciones.cargarDirecto(partidoVet!.id)).toEqual({
    ok: false,
    error: "Veteranos es solo de consulta.",
  });
  expect(
    await acciones.aplicarDirecto(partidoVet!.id, [
      { op: "guardar", base: null, evento: evento() },
    ]),
  ).toEqual({
    ok: false,
    error: "Veteranos es solo de consulta.",
  });
});

it("rechaza leer, refrescar y escribir un cruce entre rivales Senior", async () => {
  const { s, p, acciones, db } = await preparar();
  const [rival] = await db
    .insert(s.equipos)
    .values({
      nombre: "Segundo rival",
      clave: "segundo rival",
      categoria: "Senior",
    })
    .returning();
  await db.update(s.partidos).set({ equipoVisitanteId: rival!.id }).where(eq(s.partidos.id, p.id));
  expect(await acciones.cargarDirecto(p.id)).toMatchObject({ ok: false });
  expect(await acciones.refrescarDirecto(p.id)).toMatchObject({ ok: false });
  expect(
    await acciones.aplicarDirecto(p.id, [{ op: "guardar", base: null, evento: evento() }]),
  ).toMatchObject({ ok: false });
});

it("solo deshace un paso confirmado con el reloj aún vigente", async () => {
  const { p, acciones } = await preparar();
  const {
    RELOJ_INICIAL: base,
    ejecutarPaso,
    revisionSiguiente,
  } = await import("@/lib/directo/reloj");
  const paso = { accion: "empezar" as const, instante: 1000 };
  const primera = ejecutarPaso(base, paso)!;
  const r = await acciones.aplicarDirecto(p.id, [
    { op: "reloj", base, comando: paso, reloj: primera },
  ]);
  expect(r.ok && r.datos.firma).toBeTruthy();
  if (!r.ok || !r.datos.firma) return;
  expect(
    await acciones.aplicarDirecto(p.id, [{ op: "reloj", base, comando: paso, reloj: primera }]),
  ).toMatchObject({ datos: { aplicadas: 1, firma: r.datos.firma } });
  const comando = {
    accion: "deshacer" as const,
    instante: 1001,
    anterior: base,
    paso,
    firma: r.datos.firma,
  };
  const vuelta = { ...base, revision: revisionSiguiente(primera, 1001) };
  const deshacer = { op: "reloj" as const, base: primera, comando, reloj: vuelta };
  expect(await acciones.aplicarDirecto(p.id, [deshacer])).toMatchObject({
    datos: { aplicadas: 1, reloj: vuelta },
  });
  expect(await acciones.aplicarDirecto(p.id, [deshacer])).toMatchObject({
    datos: { aplicadas: 1 },
  });
  expect(
    await acciones.aplicarDirecto(p.id, [{ op: "reloj", base, comando: paso, reloj: primera }]),
  ).toMatchObject({ datos: { aplicadas: 0 } });
});
