import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { claveNombre } from "@santiso/domain";
import type { Marca } from "@/lib/adestramentos/modelo";
async function entorno() {
  process.env.SANTISO_DATA_DIR = mkdtempSync(path.join(tmpdir(), "santiso-asistencia-"));
  vi.resetModules();
  globalThis.santisoConexionDb = undefined;
  const bd = await import("@santiso/db");
  const conexion = await bd.abrirDb(
    bd.urlArchivo(path.join(process.env.SANTISO_DATA_DIR, "santiso.db")),
  );
  await bd.migrarBd(conexion.db);
  globalThis.santisoConexionDb = Promise.resolve(conexion);
  const { db } = conexion;
  const s = bd.schema;
  const [t] = await db.insert(s.temporadas).values({ nombre: "2026/27", activa: true }).returning();
  const [j] = await db.insert(s.jugadores).values({ nombre: "Jugador Ficticio" }).returning();
  await db
    .insert(s.jugadoresTemporada)
    .values({ jugadorId: j!.id, temporadaId: t!.id, categoria: "Senior" });
  const [tecnico] = await db.insert(s.staff).values({ nombre: "Técnico Ficticio" }).returning();
  await db.insert(s.staffTemporada).values({
    staffId: tecnico!.id,
    temporadaId: t!.id,
    categoria: "Senior",
    tipo: "tecnico",
    cargo: "Entrenador",
  });
  await db.insert(s.multasConceptos).values([
    {
      nombre: "Chegar tarde (inxustificado)",
      clave: claveNombre("Chegar tarde (inxustificado)"),
      grupo: "adestramento",
      importeCentimos: 70,
    },
    {
      nombre: "Non asistencia (inxustificada)",
      clave: claveNombre("Non asistencia (inxustificada)"),
      grupo: "adestramento",
      importeCentimos: 130,
    },
  ]);
  const acciones = await import("./adestramentos");
  const marcas: Marca[] = [
    { personaClave: `jugador:${j!.id}`, estado: "tarde", justificado: false, motivo: "Tráfico" },
    { personaClave: `staff:${tecnico!.id}`, estado: "tarde", justificado: false },
  ];
  const guardar = async (id?: string) =>
    acciones.guardarAdestramento({
      id,
      actualizadoEn: id
        ? (await db.select().from(s.entrenamientos).where(eq(s.entrenamientos.id, id)))[0]
            ?.actualizadoEn
        : undefined,
      categoria: "Senior",
      fecha: "2026-11-01",
      marcas,
    });
  const alta = async () => {
    const r = await guardar();
    if (!r.ok) throw new Error(r.error);
    return r.datos.id;
  };
  return { db, s, marcas, guardar, alta, acciones, conexion };
}
describe("acciones asistencia con base temporal", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(async () => {
    (await globalThis.santisoConexionDb)?.cerrar();
    globalThis.santisoConexionDb = undefined;
    delete process.env.SANTISO_DATA_DIR;
    vi.restoreAllMocks();
  });
  it("justifica en bloque, conserva la multa pagada y quita la pendiente", async () => {
    const e = await entorno();
    await e.alta();
    const [jugador] = await e.db.select().from(e.s.jugadores);
    const [pagada] = await e.db
      .select()
      .from(e.s.multas)
      .where(eq(e.s.multas.jugadorId, jugador!.id));
    await e.db
      .update(e.s.multas)
      .set({ pagadaEn: "2026-11-02" })
      .where(eq(e.s.multas.id, pagada!.id));
    await e.acciones.guardarAdestramento({
      categoria: "Senior",
      fecha: "2026-11-02",
      marcas: e.marcas,
    });
    const { guardarBaja, justificarFaltas } = await import("./bajas");
    const entrada = {
      jugadorId: jugador!.id,
      tipo: "lesion" as const,
      zona: "rodilla" as const,
      desde: "2026-11-01",
      hasta: null,
      altaEn: null,
      estado: "baja" as const,
      nota: null,
    };
    const r = await guardarBaja(entrada);
    if (!r.ok) throw Error(r.error);
    expect((await guardarBaja(entrada)).ok).toBe(false);
    const multasJugador = () =>
      e.db.select().from(e.s.multas).where(eq(e.s.multas.jugadorId, jugador!.id));
    const asistenciasJugador = () =>
      e.db.select().from(e.s.asistencias).where(eq(e.s.asistencias.jugadorId, jugador!.id));
    const multaPagadaAntes = (await multasJugador()).find((m) => m.id === pagada!.id)!;
    const asistenciaPagadaAntes = (await asistenciasJugador()).find(
      (a) => a.multaId === pagada!.id,
    )!;
    expect(await justificarFaltas(r.datos.id)).toMatchObject({
      ok: true,
      datos: {
        total: 1,
        avisos: [
          new Date().getFullYear() === 2026
            ? "1 nov · multa pagada, no se toca"
            : "1 nov 2026 · multa pagada, no se toca",
        ],
      },
    });
    expect(await multasJugador()).toEqual([multaPagadaAntes]);
    expect(await asistenciasJugador()).toEqual(
      expect.arrayContaining([
        asistenciaPagadaAntes,
        expect.objectContaining({ justificado: true, motivo: "Lesión · Rodilla", multaId: null }),
      ]),
    );
  });
  it("alta, técnico doble desde catálogo, doble guardado y sustitución", async () => {
    const e = await entorno();
    const id = await e.alta();
    expect(
      (await e.db.select().from(e.s.multas)).map((m) => m.importeCentimos).sort((a, b) => a - b),
    ).toEqual([70, 140]);
    await e.guardar(id);
    expect(await e.db.select().from(e.s.multas)).toHaveLength(2);
    e.marcas[0]!.estado = "ausente";
    await e.guardar(id);
    expect(
      (await e.db.select().from(e.s.multas)).map((m) => m.importeCentimos).sort((a, b) => a - b),
    ).toEqual([130, 140]);
    e.marcas[0]!.justificado = true;
    await e.guardar(id);
    expect(await e.db.select().from(e.s.multas)).toHaveLength(1);
    e.marcas[1]!.estado = "presente";
    await e.guardar(id);
    expect(await e.db.select().from(e.s.multas)).toHaveLength(0);
  });
  it("pagadas intocables al cambiar y borrar; pendientes eliminadas", async () => {
    const e = await entorno();
    const id = await e.alta();
    const [m] = await e.db.select().from(e.s.multas);
    await e.db.update(e.s.multas).set({ pagadaEn: "2026-11-01" }).where(eq(e.s.multas.id, m!.id));
    e.marcas[0]!.estado = "presente";
    const r = await e.guardar(id);
    expect(r.ok && r.datos.avisos.length).toBe(1);
    expect(await e.db.select().from(e.s.multas)).toHaveLength(2);
    const borrado = await e.acciones.borrarAdestramento(id);
    expect(borrado.ok && borrado.datos.avisos.length).toBe(1);
    expect(await e.db.select().from(e.s.asistencias)).toHaveLength(0);
    expect((await e.db.select().from(e.s.multas)).map((m) => m.pagadaEn)).toEqual(["2026-11-01"]);
  });
  it("borrado manual deja FK null y no recrea al guardar ni cambiar motivo", async () => {
    const e = await entorno();
    const id = await e.alta();
    const multas = await e.db.select().from(e.s.multas);
    for (const m of multas) await e.db.delete(e.s.multas).where(eq(e.s.multas.id, m.id));
    expect((await e.db.select().from(e.s.asistencias)).every((a) => a.multaId === null)).toBe(true);
    e.marcas[0]!.motivo = "Otro motivo";
    e.marcas[1]!.estado = "ausente";
    await e.guardar(id);
    expect(await e.db.select().from(e.s.multas)).toHaveLength(0);
  });
  it("concepto inactivo o ausente avisa, conserva asistencia y no inventa importe", async () => {
    const e = await entorno();
    await e.db.update(e.s.multasConceptos).set({ activo: false });
    const r = await e.guardar();
    expect(r.ok && r.datos.avisos.length).toBe(2);
    expect(r.ok && r.datos.sinNorma).toEqual(["tardeId"]);
    expect(await e.db.select().from(e.s.asistencias)).toHaveLength(2);
    expect(await e.db.select().from(e.s.multas)).toHaveLength(0);
    await e.db.delete(e.s.multasConceptos);
    if (!r.ok) throw new Error(r.error);
    e.marcas[0]!.estado = "ausente";
    const cambio = await e.guardar(r.datos.id);
    expect(cambio.ok && cambio.datos.avisos.length).toBe(0);
  });
  it("dos móviles, fichaje posterior y cambio de fecha solo de las pendientes", async () => {
    const e = await entorno();
    const id = await e.alta();
    const [entreno] = await e.db.select().from(e.s.entrenamientos);
    const [nuevo] = await e.db.insert(e.s.jugadores).values({ nombre: "Fichaje" }).returning();
    await e.db
      .insert(e.s.jugadoresTemporada)
      .values({ jugadorId: nuevo!.id, temporadaId: entreno!.temporadaId, categoria: "Senior" });
    await e.db
      .update(e.s.multas)
      .set({ pagadaEn: "2026-11-02" })
      .where(eq(e.s.multas.jugadorId, e.marcas[0]!.personaClave.slice(8)));
    const borrador = {
      id,
      actualizadoEn: entreno!.actualizadoEn,
      categoria: "Senior",
      fecha: "2026-11-03",
      marcas: e.marcas,
    };
    expect(await e.acciones.guardarAdestramento(borrador)).toMatchObject({ ok: true });
    expect(await e.acciones.guardarAdestramento({ ...borrador, nota: "Otro móvil" })).toMatchObject(
      {
        ok: false,
        actual: { entrenamiento: { fecha: borrador.fecha }, marcas: expect.any(Array) },
      },
    );
    const filas = await e.db.select().from(e.s.multas);
    const { editarMultaPendiente } = await import("./multas");
    expect(await editarMultaPendiente(filas.find((m) => !m.pagadaEn)!)).toMatchObject({
      ok: false,
    });
    expect(filas.find((m) => m.pagadaEn)?.fecha).toBe("2026-11-01");
    expect(filas.find((m) => !m.pagadaEn)?.fecha).toBe(borrador.fecha);
    expect(await e.db.select().from(e.s.asistencias)).toHaveLength(2);
    const [actual] = await e.db.select().from(e.s.entrenamientos);
    await e.db
      .insert(e.s.entrenamientos)
      .values({ temporadaId: actual!.temporadaId, categoria: "Senior", fecha: "2026-11-04" });
    expect(
      await e.acciones.guardarAdestramento({
        ...borrador,
        actualizadoEn: actual!.actualizadoEn,
        fecha: "2026-11-04",
      }),
    ).toMatchObject({ ok: false, error: expect.stringContaining("Ya hay") });
    expect(
      await e.acciones.guardarAdestramento({
        ...borrador,
        actualizadoEn: actual!.actualizadoEn,
        marcas: [
          ...e.marcas,
          { personaClave: `jugador:${nuevo!.id}`, estado: "presente", justificado: false },
        ],
      }),
    ).toMatchObject({ ok: true });
    expect(await e.db.select().from(e.s.asistencias)).toHaveLength(3);
  });
  it("pasar lista primero siembra una vez y usa el ID tras renombrar", async () => {
    const e = await entorno();
    await e.db.delete(e.s.multasConceptos);
    const carga = await e.acciones.cargarAdestramentos("Senior");
    if (!carga.ok) throw Error(carga.error);
    const id = carga.datos.vinculos.tardeId!;
    await e.db
      .update(e.s.multasConceptos)
      .set({ nombre: "Retraso", clave: "retraso" })
      .where(eq(e.s.multasConceptos.id, id));
    await e.alta();
    const { cargarPantallaMultas } = await import("./multas");
    const multas = await cargarPantallaMultas();
    expect(
      multas.ok && multas.datos.multas.every((m) => m.entrenamientoId && m.concepto === "Retraso"),
    ).toBe(true);
  });
  it("un nombre ambiguo queda sin vínculo y no se vuelve a inferir", async () => {
    const e = await entorno();
    await e.db.insert(e.s.multasConceptos).values({
      nombre: "Chegar tarde (inxustificado)",
      clave: "clave-antigua",
      grupo: "adestramento",
      importeCentimos: 150,
    });
    const r = await e.acciones.cargarAdestramentos("Senior");
    expect(r.ok && r.datos.vinculos.tardeId).toBeNull();
    await e.db.delete(e.s.multasConceptos).where(eq(e.s.multasConceptos.clave, "clave-antigua"));
    const guardado = await e.guardar();
    expect(guardado.ok && guardado.datos.sinNorma).toEqual(["tardeId"]);
    const { vincularNormaAsistencia, cargarPantallaMultas } = await import("./multas");
    const [norma] = await e.db.select().from(e.s.multasConceptos);
    expect(await vincularNormaAsistencia("tardeId", "inexistente")).toMatchObject({ ok: false });
    expect(await vincularNormaAsistencia("tardeId", norma!.id)).toMatchObject({ ok: true });
    const pantalla = await cargarPantallaMultas();
    expect(pantalla.ok && pantalla.datos.vinculos.tardeId).toBe(norma!.id);
    expect(await e.db.select().from(e.s.multas)).toHaveLength(0);
  });
  it("histórico conserva personas fuera de plantilla", async () => {
    const e = await entorno();
    await e.alta();
    await e.db.delete(e.s.jugadoresTemporada);
    const r = await e.acciones.cargarAdestramentos("Senior");
    expect(r.ok && r.datos.personas.length).toBe(2);
  });
  it("Veteranos queda fuera de Adestramentos y se conservan sus datos históricos", async () => {
    const e = await entorno();
    const [temporada] = await e.db.select().from(e.s.temporadas);
    const categoria = "Veteranos";
    const [entreno] = await e.db
      .insert(e.s.entrenamientos)
      .values({ temporadaId: temporada!.id, categoria, fecha: "2026-11-08" })
      .returning();
    const jugadorId = e.marcas[0]!.personaClave.slice(8);
    const [multa] = await e.db
      .insert(e.s.multas)
      .values({
        jugadorId,
        temporadaId: temporada!.id,
        fecha: entreno!.fecha,
        concepto: "Multa histórica",
        importeCentimos: 375,
      })
      .returning();
    const [asistencia] = await e.db
      .insert(e.s.asistencias)
      .values({
        entrenamientoId: entreno!.id,
        jugadorId,
        estado: "ausente",
        multaId: multa!.id,
      })
      .returning();

    const rechazo = { ok: false, error: expect.stringContaining("Senior") };
    expect(await e.acciones.cargarAdestramentos(categoria)).toMatchObject(rechazo);
    expect(
      await e.acciones.guardarAdestramento({
        categoria,
        fecha: "2026-11-09",
        marcas: [],
      }),
    ).toMatchObject(rechazo);
    expect(
      await e.acciones.guardarAdestramento({
        id: entreno!.id,
        categoria,
        fecha: entreno!.fecha,
        marcas: [],
      }),
    ).toMatchObject(rechazo);
    expect(await e.acciones.borrarAdestramento(entreno!.id)).toMatchObject({ ok: false });
    const senior = await e.acciones.cargarAdestramentos("Senior");
    expect(senior.ok && senior.datos.entrenamientos).toEqual([]);
    expect(await e.db.select().from(e.s.entrenamientos)).toEqual([entreno]);
    expect(await e.db.select().from(e.s.asistencias)).toEqual([asistencia]);
    expect(await e.db.select().from(e.s.multas)).toEqual([multa]);
  });
  it("una entrada ajena revierte toda la transaccion", async () => {
    const e = await entorno();
    e.marcas.push({ personaClave: "jugador:ajeno", estado: "ausente", justificado: false });
    expect((await e.guardar()).ok).toBe(false);
    expect(await e.db.select().from(e.s.entrenamientos)).toHaveLength(0);
    expect(await e.db.select().from(e.s.multas)).toHaveLength(0);
  });
  it("motivo pagado permanece intacto y avisa", async () => {
    const e = await entorno();
    const id = await e.alta();
    const [m] = await e.db
      .select()
      .from(e.s.multas)
      .where(eq(e.s.multas.jugadorId, e.marcas[0]!.personaClave.slice(8)));
    await e.db.update(e.s.multas).set({ pagadaEn: "2026-11-01" }).where(eq(e.s.multas.id, m!.id));
    const [pagada] = await e.db.select().from(e.s.multas).where(eq(e.s.multas.id, m!.id));
    e.marcas[0]!.motivo = "Cambio de motivo";
    const r = await e.guardar(id);
    expect(r.ok && r.datos.avisos.length).toBe(1);
    const [despues] = await e.db.select().from(e.s.multas).where(eq(e.s.multas.id, m!.id));
    expect(despues).toEqual(pagada);
  });
  it("técnico sin categoría figura una vez en Adestramentos y Multas", async () => {
    const e = await entorno();
    // Compatibilidad con filas NULL: el CHECK actual solo permite NULL para directiva.
    // Omite exclusivamente CHECK durante esta siembra de la base temporal.
    await e.db.run(sql`PRAGMA ignore_check_constraints = ON`);
    try {
      await e.db.update(e.s.staffTemporada).set({ categoria: null });
    } finally {
      await e.db.run(sql`PRAGMA ignore_check_constraints = OFF`);
    }
    const asistencia = await e.acciones.cargarAdestramentos("Senior");
    expect(
      asistencia.ok && asistencia.datos.actuales.filter((c) => c === e.marcas[1]!.personaClave),
    ).toHaveLength(1);
    const { cargarPantallaMultas } = await import("./multas");
    const multas = await cargarPantallaMultas();
    expect(
      multas.ok && multas.datos.personas.filter((p) => p.clave === e.marcas[1]!.personaClave),
    ).toHaveLength(1);
  });
  it("quitar ultima plantilla de jugador con asistencias conserva histórico y caja", async () => {
    const e = await entorno();
    await e.alta();
    await e.db.update(e.s.multas).set({ pagadaEn: "2026-11-02" });
    const [inscripcion] = await e.db.select().from(e.s.jugadoresTemporada);
    const { quitarJugadorDeTemporada } = await import("./jugadores");
    expect(await quitarJugadorDeTemporada(inscripcion!.id)).toEqual({ ok: true, datos: null });
    expect(await e.db.select().from(e.s.jugadores)).toHaveLength(1);
    expect(await e.db.select().from(e.s.jugadoresTemporada)).toHaveLength(0);
    const asistencias = await e.db.select().from(e.s.asistencias);
    expect(asistencias).toHaveLength(2);
    const multas = await e.db.select().from(e.s.multas);
    expect(multas.filter((m) => m.pagadaEn).reduce((s, m) => s + m.importeCentimos, 0)).toBe(210);
  });
  it("quitar ultimo papel de tecnico con asistencias conserva histórico y caja", async () => {
    const e = await entorno();
    await e.alta();
    await e.db.update(e.s.multas).set({ pagadaEn: "2026-11-02" });
    const [inscripcion] = await e.db.select().from(e.s.staffTemporada);
    const { quitarMiembroStaffDeTemporada } = await import("./staff");
    expect(await quitarMiembroStaffDeTemporada(inscripcion!.id)).toEqual({ ok: true, datos: null });
    expect(await e.db.select().from(e.s.staff)).toHaveLength(1);
    expect(await e.db.select().from(e.s.staffTemporada)).toHaveLength(0);
    const asistencias = await e.db.select().from(e.s.asistencias);
    expect(asistencias).toHaveLength(2);
    const multas = await e.db.select().from(e.s.multas);
    expect(multas.filter((m) => m.pagadaEn).reduce((s, m) => s + m.importeCentimos, 0)).toBe(210);
  });
  it("fuera de lista omite fila en alta, retira pendiente y conserva pagada al editar", async () => {
    const e = await entorno();
    const jugadorClave = e.marcas[0]!.personaClave;
    const staffClave = e.marcas[1]!.personaClave;
    const alta = await e.acciones.guardarAdestramento({
      categoria: "Senior",
      fecha: "2026-11-01",
      marcas: [e.marcas[0]!],
      fuera: [staffClave],
    });
    expect(alta.ok).toBe(true);
    if (!alta.ok) throw new Error(alta.error);
    expect(await e.db.select().from(e.s.asistencias)).toHaveLength(1);
    expect(await e.db.select().from(e.s.multas)).toHaveLength(1);

    // Añade al técnico con multa y luego saca al jugador (pendiente) y al técnico (pagada).
    const [e1] = await e.db.select().from(e.s.entrenamientos);
    const ambos = await e.acciones.guardarAdestramento({
      id: alta.datos.id,
      actualizadoEn: e1!.actualizadoEn,
      categoria: "Senior",
      fecha: "2026-11-01",
      marcas: e.marcas,
    });
    expect(ambos.ok).toBe(true);
    await e.db
      .update(e.s.multas)
      .set({ pagadaEn: "2026-11-02" })
      .where(eq(e.s.multas.staffId, staffClave.slice(6)));

    const [e2] = await e.db.select().from(e.s.entrenamientos);
    const fueraAmbos = await e.acciones.guardarAdestramento({
      id: alta.datos.id,
      actualizadoEn: e2!.actualizadoEn,
      categoria: "Senior",
      fecha: "2026-11-01",
      marcas: [],
      fuera: [jugadorClave, staffClave],
    });
    expect(fueraAmbos.ok && fueraAmbos.datos.avisos).toHaveLength(1);
    expect(await e.db.select().from(e.s.asistencias)).toHaveLength(0);
    const restantes = await e.db.select().from(e.s.multas);
    expect(restantes).toHaveLength(1);
    expect(restantes[0]?.pagadaEn).toBe("2026-11-02");
  });
  it("reincorporar no regenera la multa perdonada ni duplica la cobrada", async () => {
    const e = await entorno();
    const id = await e.alta();
    await e.db
      .delete(e.s.multas)
      .where(eq(e.s.multas.jugadorId, e.marcas[0]!.personaClave.slice(8)));
    const [cobrada] = await e.db.update(e.s.multas).set({ pagadaEn: "2026-11-02" }).returning();
    const [antes] = await e.db.select().from(e.s.entrenamientos);
    const borrador = {
      id,
      actualizadoEn: antes!.actualizadoEn,
      categoria: "Senior",
      fecha: antes!.fecha,
    };
    expect(
      await e.acciones.guardarAdestramento({
        ...borrador,
        marcas: [],
        fuera: e.marcas.map((m) => m.personaClave),
      }),
    ).toMatchObject({ ok: true });
    const nueva = await e.acciones.guardarAdestramento({
      categoria: "Senior",
      fecha: antes!.fecha,
      marcas: e.marcas,
    });
    expect(nueva).toMatchObject({
      ok: false,
      actual: {
        entrenamiento: { id },
        marcas: [],
        previasFuera: expect.arrayContaining([
          expect.objectContaining({ personaClave: e.marcas[0]!.personaClave, multaId: null }),
          expect.objectContaining({
            personaClave: e.marcas[1]!.personaClave,
            pagadaEn: "2026-11-02",
          }),
        ]),
      },
    });
    expect(await e.guardar(id)).toMatchObject({ ok: true });
    expect(await e.db.select().from(e.s.multas)).toEqual([cobrada]);
    expect((await e.db.select().from(e.s.asistencias)).map((a) => a.multaId).sort()).toEqual(
      [cobrada!.id, null].sort(),
    );
    expect(await e.db.select().from(e.s.ajustes)).toHaveLength(1);
  });
});
