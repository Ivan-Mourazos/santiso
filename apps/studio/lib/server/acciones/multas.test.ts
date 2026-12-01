import { resumirBote } from "../../multas/modelo";
import { eq, sql } from "drizzle-orm";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** BD con temporada activa, un jugador y un entrenador. */
async function entorno() {
  const dir = mkdtempSync(path.join(tmpdir(), "santiso-multas-"));
  process.env.SANTISO_DATA_DIR = dir;
  vi.resetModules();
  globalThis.santisoConexionDb = undefined;
  const bd = await import("@santiso/db");
  const { db, cerrar } = await bd.abrirDb(bd.urlArchivo(path.join(dir, "santiso.db")));
  await bd.migrarBd(db);
  const s = bd.schema;
  const [temporada] = await db
    .insert(s.temporadas)
    .values({ nombre: "2026/27", activa: true })
    .returning({ id: s.temporadas.id });
  const [jugador] = await db
    .insert(s.jugadores)
    .values({ nombre: "Brais Rei", apodo: "Bareto" })
    .returning({ id: s.jugadores.id });
  await db.insert(s.jugadoresTemporada).values({
    temporadaId: temporada!.id,
    jugadorId: jugador!.id,
    categoria: "Senior",
    dorsal: 9,
  });
  const [mister] = await db
    .insert(s.staff)
    .values({ nombre: "Manuel Adestrador" })
    .returning({ id: s.staff.id });
  await db.insert(s.staffTemporada).values({
    temporadaId: temporada!.id,
    staffId: mister!.id,
    tipo: "tecnico",
    categoria: "Senior",
    cargo: "Entrenador",
  });
  cerrar();
  return {
    acciones: await import("./multas"),
    jugador: `jugador:${jugador!.id}`,
    mister: `staff:${mister!.id}`,
  };
}

describe("multas del club", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 9, 6, 12, 0));
  });
  afterEach(() => {
    delete process.env.SANTISO_DATA_DIR;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  async function pantalla(acciones: Awaited<ReturnType<typeof entorno>>["acciones"]) {
    const r = await acciones.cargarPantallaMultas();
    if (!r.ok) throw new Error(r.error);
    return r.datos;
  }

  it("da de alta un lote con prendas, técnico al doble y recibo para deshacerlo entero", async () => {
    const { acciones, jugador, mister } = await entorno();
    const { temporada, conceptos } = await pantalla(acciones);
    const concepto = conceptos.find((c) => c.nombre === "Non traer material")!;
    const alta = await acciones.ponerMultas({
      temporadaId: temporada!.id,
      personasClaves: [jugador, mister],
      conceptoId: concepto.id,
      unidades: 1,
      opciones: ["Medias 1ª", "Peto", "Peto", "No existe"],
      fecha: "2026-10-04",
      nota: " Reposición ",
    });
    if (!alta.ok) throw new Error(alta.error);
    expect(alta.datos.importeCentimos).toBe(600);
    expect(alta.datos.temporadaId).toBe(temporada!.id);
    const { multas } = await pantalla(acciones);
    expect(alta.datos.multas).toHaveLength(2);
    for (const multa of multas) {
      expect(multa).toMatchObject({
        concepto: "Non traer material: Medias 1ª, Peto",
        fecha: "2026-10-04",
        nota: "Reposición",
        importeCentimos: multa.personaClave === mister ? 400 : 200,
        pagadaEn: null,
      });
      expect(alta.datos.multas).toContainEqual(
        expect.objectContaining({ id: multa.id, actualizadoEn: multa.actualizadoEn }),
      );
    }
    expect(await acciones.deshacerAltaMultas(alta.datos)).toEqual({ ok: true, datos: null });
    expect((await pantalla(acciones)).multas).toEqual([]);
  });

  it("valida todo el lote y la temporada antes de escribir", async () => {
    const { acciones, jugador, mister } = await entorno();
    const { temporada, conceptos } = await pantalla(acciones);
    const { db } = await (await import("../db")).obtenerDb();
    const { schema: s } = await import("@santiso/db");
    const entrada = {
      temporadaId: temporada!.id,
      personasClaves: [jugador, mister],
      conceptoId: conceptos[0]!.id,
      unidades: 1,
      fecha: "2026-10-04",
    };
    expect(await acciones.ponerMultas({ ...entrada, temporadaId: "anterior" })).toMatchObject({
      ok: false,
      error: expect.stringContaining("temporada"),
    });
    expect(
      await acciones.ponerMultas({ ...entrada, personasClaves: [jugador, jugador] }),
    ).toMatchObject({
      ok: false,
    });
    expect(
      await acciones.ponerMultas({ ...entrada, personasClaves: [jugador, "staff:ausente"] }),
    ).toMatchObject({
      ok: false,
      error: expect.stringContaining("Senior"),
    });
    await db
      .update(s.multasConceptos)
      .set({ activo: false })
      .where(eq(s.multasConceptos.id, entrada.conceptoId));
    expect(await acciones.ponerMultas(entrada)).toMatchObject({
      ok: false,
      error: expect.stringContaining("activo"),
    });
    expect((await pantalla(acciones)).multas).toEqual([]);
  });

  it("revierte el alta completa si falla la inserción de un integrante", async () => {
    const { acciones, jugador, mister } = await entorno();
    const { temporada, conceptos } = await pantalla(acciones);
    const { db } = await (await import("../db")).obtenerDb();
    await db.run(sql`CREATE TRIGGER fallar_al_insertar_tecnico BEFORE INSERT ON multas
      WHEN NEW.staff_id IS NOT NULL BEGIN SELECT RAISE(ABORT, 'fallo de prueba'); END`);
    const alta = await acciones.ponerMultas({
      temporadaId: temporada!.id,
      personasClaves: [jugador, mister],
      conceptoId: conceptos[0]!.id,
      unidades: 1,
      fecha: "2026-10-04",
    });
    expect(alta).toMatchObject({ ok: false });
    expect((await pantalla(acciones)).multas).toEqual([]);
  });

  it("rechaza deshacer si alguna cambió y distingue multas editadas, cobradas y retiradas", async () => {
    const { acciones, jugador, mister } = await entorno();
    const { temporada } = await pantalla(acciones);
    const alta = await acciones.ponerMultas({
      temporadaId: temporada!.id,
      personasClaves: [jugador, mister],
      conceptoId: "otro",
      motivo: "Multa libre",
      importeCentimos: 120,
      unidades: 1,
      fecha: "2026-10-04",
    });
    if (!alta.ok) throw new Error(alta.error);
    expect(alta.datos.importeCentimos).toBe(360);
    const { multas } = await pantalla(acciones);
    const jugadorMulta = multas.find((m) => m.personaClave === jugador)!;
    const tecnicoMulta = multas.find((m) => m.personaClave === mister)!;
    expect(jugadorMulta.importeCentimos).toBe(120);
    expect(tecnicoMulta.importeCentimos).toBe(240);
    expect(
      await acciones.editarMultaPendiente({ ...tecnicoMulta, importeCentimos: 300 }),
    ).toMatchObject({
      ok: true,
    });
    expect(await acciones.deshacerAltaMultas(alta.datos)).toMatchObject({
      ok: false,
      error: expect.stringContaining("Manuel Adestrador (modificada)"),
    });
    expect((await pantalla(acciones)).multas).toHaveLength(2);
    expect(await acciones.cambiarPagoMulta(jugadorMulta, true)).toMatchObject({ ok: true });
    expect(await acciones.quitarMulta(tecnicoMulta.id)).toMatchObject({ ok: true });
    expect(await acciones.deshacerAltaMultas(alta.datos)).toMatchObject({
      ok: false,
      error: expect.stringContaining("Bareto (cobrada), Manuel Adestrador (retirada)"),
    });
    expect((await pantalla(acciones)).multas).toEqual([
      expect.objectContaining({ id: jugadorMulta.id, pagadaEn: "2026-10-06" }),
    ]);
  });

  it("la primera vez carga las normas del club, una sola vez, y la gente de la temporada", async () => {
    const { acciones } = await entorno();
    const primera = await pantalla(acciones);
    expect(primera.conceptos).toHaveLength(13);
    expect(primera.conceptos.filter((c) => c.grupo === "partido")).toHaveLength(11);
    expect(primera.personas.map((p) => [p.nombre, p.detalle, p.adestrador])).toEqual([
      ["Bareto", "Senior · 9", false],
      ["Manuel Adestrador", "Senior · Entrenador", true],
    ]);
    expect((await pantalla(acciones)).conceptos).toHaveLength(13);
  });

  it("pone multas con el importe de las normas: doble al entrenador, por unidad la prenda", async () => {
    const { acciones, jugador, mister } = await entorno();
    const { conceptos } = await pantalla(acciones);
    const id = (nombre: string, grupo = "partido") =>
      conceptos.find((c) => c.nombre === nombre && c.grupo === grupo)!.id;
    const base = { unidades: 1, fecha: "2026-10-05" };

    expect(
      await acciones.ponerMulta({
        ...base,
        personaClave: jugador,
        conceptoId: id("Chegar tarde (inxustificado)"),
      }),
    ).toEqual({ ok: true, datos: null });
    await acciones.ponerMulta({
      ...base,
      personaClave: mister,
      conceptoId: id("Tarxeta amarela (protesta, etc.)"),
      nota: "  protestou  ",
    });
    await acciones.ponerMulta({
      ...base,
      personaClave: jugador,
      conceptoId: id("Non traer material"),
      unidades: 1,
      opciones: ["Medias 1ª", "Peto", "Algo que no existe"],
      fecha: "2026-10-04",
    });
    // Importe a mano: manda sobre las normas.
    await acciones.ponerMulta({
      ...base,
      personaClave: jugador,
      conceptoId: id("Non ir no bus"),
      importeCentimos: 1000,
      fecha: "2026-10-03",
    });

    const { multas } = await pantalla(acciones);
    expect(multas.map((m) => [m.persona, m.concepto, m.importeCentimos, m.nota])).toEqual([
      ["Manuel Adestrador", "Tarxeta amarela (protesta, etc.)", 600, "protestou"],
      // «Chegar tarde» existe en los dos grupos: este es el de partido (1,50 €).
      ["Bareto", "Chegar tarde (inxustificado)", 150, null],
      ["Bareto", "Non traer material: Medias 1ª, Peto", 200, null],
      ["Bareto", "Non ir no bus", 1000, null],
    ]);
  });

  it("rechaza altas para un jugador solo de Veteranos y conserva sus multas históricas", async () => {
    const { acciones, jugador } = await entorno();
    const { db } = await (await import("../db")).obtenerDb();
    const { schema: s } = await import("@santiso/db");
    const [temporada] = await db.select().from(s.temporadas);
    const [veterano] = await db
      .insert(s.jugadores)
      .values({ nombre: "Veterano Ficticio" })
      .returning();
    await db.insert(s.jugadoresTemporada).values({
      jugadorId: veterano!.id,
      temporadaId: temporada!.id,
      categoria: "Veteranos",
    });
    await db.insert(s.multas).values({
      jugadorId: veterano!.id,
      temporadaId: temporada!.id,
      fecha: "2026-10-04",
      concepto: "Multa histórica",
      importeCentimos: 375,
    });

    const { crearInformeMultas } = await import("../../multas/informe");
    const { leerInformeMultas } = await import("../lecturas-multas");
    const informe = crearInformeMultas(await leerInformeMultas(false), "pendientes", false);
    expect(informe.grupos[0]).toMatchObject({
      persona: "Veterano Ficticio",
      pendienteCentimos: 375,
    });
    expect(await db.select().from(s.multasConceptos)).toEqual([]);

    const personaClave = `jugador:${veterano!.id}`;
    const { personas, multas } = await pantalla(acciones);
    expect(personas.map((p) => p.clave)).toContain(jugador);
    expect(personas.map((p) => p.clave)).not.toContain(personaClave);
    expect(multas).toEqual([expect.objectContaining({ personaClave, importeCentimos: 375 })]);
    expect(
      await acciones.ponerMulta({
        personaClave,
        conceptoId: "otro",
        motivo: "Nueva multa de prueba",
        importeCentimos: 100,
        fecha: "2026-10-05",
        unidades: 1,
      }),
    ).toMatchObject({ ok: false, error: expect.stringContaining("Senior") });
    expect((await pantalla(acciones)).multas).toHaveLength(1);
  });

  it("admite un motivo que no está en las normas, con su importe a mano", async () => {
    const { acciones, jugador } = await entorno();
    const libre = { personaClave: jugador, conceptoId: "otro", unidades: 1, fecha: "2026-10-04" };
    expect(await acciones.ponerMulta({ ...libre, importeCentimos: 250 })).toMatchObject({
      ok: false,
      error: "Escribe el motivo de la multa.",
    });
    expect(await acciones.ponerMulta({ ...libre, motivo: "Non poñer bote no bar" })).toMatchObject({
      ok: false,
      error: "Escribe el importe de la multa.",
    });
    expect(
      await acciones.ponerMulta({
        ...libre,
        motivo: "  Non poñer bote no bar ",
        importeCentimos: 250,
      }),
    ).toEqual({ ok: true, datos: null });
    expect((await pantalla(acciones)).multas[0]).toMatchObject({
      concepto: "Non poñer bote no bar",
      importeCentimos: 250,
    });
  });

  it("valida persona, motivo, fecha e importe", async () => {
    const { acciones, jugador } = await entorno();
    const { conceptos } = await pantalla(acciones);
    const buena = {
      personaClave: jugador,
      conceptoId: conceptos[0]!.id,
      unidades: 1,
      fecha: "2026-10-05",
    };
    expect(await acciones.ponerMulta({ ...buena, personaClave: "" })).toMatchObject({ ok: false });
    expect(await acciones.ponerMulta({ ...buena, personaClave: "jugador:nadie" })).toMatchObject({
      ok: false,
      error: "Esa persona no está en la plantilla del Senior de esta temporada.",
    });
    expect(await acciones.ponerMulta({ ...buena, conceptoId: "nada" })).toMatchObject({
      ok: false,
    });
    expect(await acciones.ponerMulta({ ...buena, fecha: "ayer" })).toMatchObject({ ok: false });
    expect(await acciones.ponerMulta({ ...buena, importeCentimos: 0 })).toMatchObject({
      ok: false,
    });
    expect((await pantalla(acciones)).multas).toEqual([]);
  });

  it("cobrar pone la fecha de hoy, se puede deshacer, y quitar la borra", async () => {
    const { acciones, jugador } = await entorno();
    const { conceptos } = await pantalla(acciones);
    await acciones.ponerMulta({
      personaClave: jugador,
      conceptoId: conceptos[0]!.id,
      unidades: 1,
      fecha: "2026-10-05",
    });
    const [multa] = (await pantalla(acciones)).multas;
    expect(multa?.pagadaEn).toBeNull();

    expect(await acciones.editarMultaPendiente({ ...multa!, importeCentimos: 153 })).toMatchObject({
      ok: true,
    });
    expect(await acciones.cambiarPagoMulta(multa!, true)).toMatchObject({ ok: false });
    await acciones.cambiarPagoMulta((await pantalla(acciones)).multas[0]!, true);
    expect(await acciones.quitarMulta(multa!.id)).toMatchObject({ ok: false });
    expect((await pantalla(acciones)).multas[0]?.pagadaEn).toBe("2026-10-06");
    vi.setSystemTime(new Date(2026, 9, 8, 12, 0));
    const desapuntar = await acciones.cambiarPagoMulta(
      (await pantalla(acciones)).multas[0]!,
      false,
    );
    if (!desapuntar.ok) throw Error(desapuntar.error);
    expect(await acciones.deshacerPagoMulta(desapuntar.datos)).toMatchObject({ ok: true });
    expect(await acciones.deshacerPagoMulta(desapuntar.datos)).toMatchObject({ ok: false });
    expect((await pantalla(acciones)).multas[0]?.pagadaEn).toBe("2026-10-06");
    await acciones.cambiarPagoMulta((await pantalla(acciones)).multas[0]!, false);
    expect((await pantalla(acciones)).multas[0]?.pagadaEn).toBeNull();

    await acciones.quitarMulta(multa!.id);
    expect((await pantalla(acciones)).multas).toEqual([]);
  });

  it("cobra solo las pendientes de esa persona en la temporada activa y deshace solo ese cobro", async () => {
    const { acciones, jugador, mister } = await entorno();
    const { temporada } = await pantalla(acciones);
    const { db } = await (await import("../db")).obtenerDb();
    const { schema: s } = await import("@santiso/db");
    const [otra] = await db
      .insert(s.temporadas)
      .values({ nombre: "2025/26", activa: false })
      .returning();
    const base = {
      temporadaId: temporada!.id,
      jugadorId: jugador.slice(8),
      fecha: "2026-10-05",
      importeCentimos: 125,
    };
    const [primera, segunda, previa, ajena, historica] = await db
      .insert(s.multas)
      .values([
        { ...base, concepto: "Primera pendiente" },
        { ...base, concepto: "Segunda pendiente", importeCentimos: 250 },
        { ...base, concepto: "Ya pagada", pagadaEn: "2026-10-06" },
        { ...base, concepto: "Del técnico", jugadorId: null, staffId: mister.slice(6) },
        { ...base, concepto: "Otra temporada", temporadaId: otra!.id },
      ])
      .returning();
    for (const vista of [[primera!], [primera!, { ...segunda!, importeCentimos: 249 }]]) {
      expect(await acciones.cobrarPendientesPersona(jugador, vista)).toMatchObject({
        ok: false,
        actual: { importeCentimos: 375 },
      });
    }
    expect(await acciones.quitarMulta(historica!.id)).toMatchObject({ ok: false });
    expect(await acciones.cambiarPagoMulta(historica!, true)).toMatchObject({ ok: false });
    const cobro = await acciones.cobrarPendientesPersona(jugador, [primera!, segunda!]);
    if (!cobro.ok) throw new Error(cobro.error);
    expect(cobro.datos.importeCentimos).toBe(375);
    expect(cobro.datos.ids.sort()).toEqual([primera!.id, segunda!.id].sort());
    expect(cobro.datos.pagadaEn).toBe("2026-10-06");
    const pagarDeNuevo = await acciones.cobrarPendientesPersona(jugador, []);
    expect(pagarDeNuevo).toMatchObject({ ok: true, datos: { ids: [], importeCentimos: 0 } });

    // La segunda se vuelve a cobrar más tarde ese mismo día. Su nuevo cobro no se revierte.
    vi.setSystemTime(new Date(2026, 9, 6, 13, 0));
    await acciones.cambiarPagoMulta(
      (await pantalla(acciones)).multas.find((m) => m.id === segunda!.id)!,
      false,
    );
    await acciones.cambiarPagoMulta(
      (await pantalla(acciones)).multas.find((m) => m.id === segunda!.id)!,
      true,
    );
    expect(await acciones.deshacerCobroPendientes(cobro.datos)).toMatchObject({ ok: true });
    const pagos = new Map((await db.select().from(s.multas)).map((m) => [m.id, m.pagadaEn]));
    expect(pagos.get(primera!.id)).toBeNull();
    expect(pagos.get(segunda!.id)).toBe("2026-10-06");
    expect(pagos.get(previa!.id)).toBe("2026-10-06");
    expect(pagos.get(ajena!.id)).toBeNull();
    expect(pagos.get(historica!.id)).toBeNull();
  });

  it("el catálogo se edita sin tocar las multas ya puestas y no admite repetidos", async () => {
    const { acciones, jugador } = await entorno();
    const { conceptos } = await pantalla(acciones);
    const bus = conceptos.find((c) => c.nombre === "Non ir no bus")!;
    await acciones.ponerMulta({
      personaClave: jugador,
      conceptoId: bus.id,
      unidades: 1,
      fecha: "2026-10-05",
    });

    expect(
      await acciones.guardarConcepto({
        ...bus,
        nombre: "Non ir no autobús",
        importeCentimos: 2500,
      }),
    ).toEqual({ ok: true, datos: null });
    expect(
      await acciones.guardarConcepto({
        nombre: "vir en mal estado",
        grupo: "partido",
        importeCentimos: 100,
        porUnidad: false,
        activo: true,
      }),
    ).toMatchObject({ ok: false, error: "Ya hay un concepto con ese nombre en ese grupo." });
    expect(
      await acciones.guardarConcepto({
        nombre: "Móbil no vestiario",
        grupo: "partido",
        importeCentimos: 200,
        porUnidad: false,
        activo: true,
      }),
    ).toEqual({ ok: true, datos: null });

    const despues = await pantalla(acciones);
    expect(despues.conceptos).toHaveLength(14);
    expect(despues.conceptos.find((c) => c.id === bus.id)).toMatchObject({
      nombre: "Non ir no autobús",
      importeCentimos: 2500,
    });
    expect(despues.multas[0]).toMatchObject({ concepto: "Non ir no bus", importeCentimos: 2000 });
  });
  it("asigna orden incremental a normas y devuelve gastos por fecha descendente", async () => {
    const { acciones } = await entorno();
    await pantalla(acciones);
    const norma = { grupo: "partido", importeCentimos: 125, porUnidad: false, activo: true };
    for (const nombre of ["Zeta", "Alfa"])
      expect(await acciones.guardarConcepto({ ...norma, nombre })).toMatchObject({ ok: true });
    const gasto = { concepto: "Material", importeCentimos: 50 };
    for (const fecha of ["2026-10-04", "2026-10-06", "2026-10-05"])
      expect(await acciones.guardarGasto({ ...gasto, fecha })).toMatchObject({ ok: true });
    const datos = await pantalla(acciones);
    expect(datos.conceptos.slice(-2).map((c) => c.nombre)).toEqual(["Zeta", "Alfa"]);
    expect(datos.gastos.map((g) => g.fecha)).toEqual(["2026-10-06", "2026-10-05", "2026-10-04"]);
  });

  it("gastos: valida, crea, edita, borra y aísla temporadas", async () => {
    const { acciones } = await entorno();
    const base = {
      concepto: "  Cena  ",
      importeCentimos: 1500,
      fecha: "2026-10-06",
      nota: "  adelanto  ",
    };
    for (const importeCentimos of [0, -1, 0.5, Infinity])
      expect(await acciones.guardarGasto({ ...base, importeCentimos })).toMatchObject({
        ok: false,
      });
    expect(await acciones.guardarGasto({ ...base, concepto: " " })).toMatchObject({ ok: false });
    expect(await acciones.guardarGasto({ ...base, fecha: "2026-02-30" })).toMatchObject({
      ok: false,
    });
    expect(await acciones.guardarGasto(base)).toEqual({ ok: true, datos: null });
    const [gasto] = (await pantalla(acciones)).gastos;
    expect(gasto).toMatchObject({ concepto: "Cena", importeCentimos: 1500, nota: "adelanto" });
    expect(
      await acciones.guardarGasto({
        ...base,
        id: gasto!.id,
        actualizadoEn: gasto!.actualizadoEn,
        concepto: "Material",
        importeCentimos: 500,
      }),
    ).toMatchObject({ ok: true });
    expect(
      await acciones.guardarGasto({ ...base, id: gasto!.id, actualizadoEn: gasto!.actualizadoEn }),
    ).toMatchObject({ ok: false, actual: { concepto: "Material" } });
    expect((await pantalla(acciones)).gastos[0]).toMatchObject({
      concepto: "Material",
      importeCentimos: 500,
    });
    const { db } = await (await import("../db")).obtenerDb();
    const { schema: s } = await import("@santiso/db");
    const [otra] = await db
      .insert(s.temporadas)
      .values({ nombre: "2025/26", activa: false })
      .returning();
    const [ajeno] = await db
      .insert(s.boteGastos)
      .values({ ...base, temporadaId: otra!.id, importeCentimos: 9999 })
      .returning();
    const actual = await pantalla(acciones);
    expect(actual.gastos).toHaveLength(1);
    expect(resumirBote(actual.multas, actual.gastos).gastadoCentimos).toBe(500);
    expect(await acciones.guardarGasto({ ...base, id: ajeno!.id })).toMatchObject({ ok: false });
    expect(await acciones.borrarGasto(ajeno!)).toMatchObject({ ok: false, actual: null });
    expect(
      (await db.select().from(s.boteGastos).where(eq(s.boteGastos.id, ajeno!.id)))[0]!
        .importeCentimos,
    ).toBe(9999);
    expect(await acciones.borrarGasto(gasto!)).toMatchObject({
      ok: false,
      actual: { concepto: "Material" },
    });
    expect(await acciones.borrarGasto(actual.gastos[0]!)).toMatchObject({ ok: true });
    expect((await pantalla(acciones)).gastos).toEqual([]);
    await db.update(s.temporadas).set({ activa: false });
    expect(await acciones.guardarGasto(base)).toMatchObject({
      ok: false,
      error: "No hay temporada activa.",
    });
  });
});
