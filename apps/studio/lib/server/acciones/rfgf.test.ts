import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";

const ENLACE =
  "https://www.futgal.es/pnfg/NPcd/NFG_VisCalendario_Vis?cod_primaria=1000120&codtemporada=22&codcompeticion=26990830&codgrupo=27576591";

const anterior = process.env.SANTISO_DATA_DIR;
afterEach(async () => {
  const conexion = await globalThis.santisoConexionDb;
  conexion?.cerrar();
  globalThis.santisoConexionDb = undefined;
  if (anterior === undefined) delete process.env.SANTISO_DATA_DIR;
  else process.env.SANTISO_DATA_DIR = anterior;
});

async function preparar() {
  process.env.SANTISO_DATA_DIR = mkdtempSync(path.join(tmpdir(), "santiso-rfgf-acciones-"));
  vi.resetModules();
  globalThis.santisoConexionDb = undefined;
  const bd = await import("@santiso/db");
  const { db, cerrar } = await bd.abrirDb(
    bd.urlArchivo(path.join(process.env.SANTISO_DATA_DIR, "santiso.db")),
  );
  await bd.migrarBd(db);
  const s = bd.schema;
  const [activa, pasada] = await db
    .insert(s.temporadas)
    .values([{ nombre: "2026/27", activa: true }, { nombre: "2025/26" }])
    .returning();
  const [liga] = await db
    .insert(s.competiciones)
    .values([
      { temporadaId: activa!.id, nombre: "Tercera", categoria: "Senior" },
      { temporadaId: pasada!.id, nombre: "Tercera vieja", categoria: "Senior" },
    ])
    .returning();
  const [local, visitante] = await db
    .insert(s.equipos)
    .values([
      { nombre: "C.D. Berres", clave: "c d berres", categoria: "Senior" },
      {
        nombre: "U.D. Santiso F.C.",
        clave: "u d santiso f c",
        categoria: "Senior",
        esPropio: true,
      },
    ])
    .returning();
  const [jornada] = await db
    .insert(s.jornadas)
    .values({ competicionId: liga!.id, numero: 2 })
    .returning();
  const [partido] = await db
    .insert(s.partidos)
    .values({ jornadaId: jornada!.id, equipoLocalId: local!.id, equipoVisitanteId: visitante!.id })
    .returning();
  const [jugador] = await db.insert(s.jugadores).values({ nombre: "Iago" }).returning();
  cerrar();
  const acciones = await import("./rfgf");
  const leer = async () => (await (await import("@/lib/server/db")).obtenerDb()).db;
  return { s, acciones, leer, ligaId: liga!.id, partidoId: partido!.id, jugadorId: jugador!.id };
}

it("enlaza, valida y desenlaza una competición; solo lista la temporada activa", async () => {
  const { acciones, ligaId } = await preparar();

  const inicial = await acciones.cargarPantallaFederacion("Senior", ligaId);
  expect(inicial).toMatchObject({
    ok: true,
    datos: { competiciones: [{ competicionId: ligaId, nombre: "Tercera", enlace: "", comprobadoEn: null }] },
  });

  expect(await acciones.guardarEnlaceRfgf(ligaId, "https://ejemplo.com/calendario")).toMatchObject({
    ok: false,
  });
  expect(await acciones.guardarEnlaceRfgf(ligaId, `  ${ENLACE}  `)).toEqual({
    ok: true,
    datos: null,
  });
  expect(await acciones.cargarPantallaFederacion("Senior", ligaId)).toMatchObject({
    ok: true,
    datos: { competiciones: [{ competicionId: ligaId, enlace: ENLACE }] },
  });

  // Vacío = dejar de sincronizarla.
  expect(await acciones.guardarEnlaceRfgf(ligaId, " ")).toEqual({ ok: true, datos: null });
  expect(await acciones.cargarPantallaFederacion("Senior", ligaId)).toMatchObject({ ok: true, datos: { competiciones: [{ enlace: "" }] } });
});

it("un acta por revisar sigue visible aunque ya haya participaciones", async () => {
  const { s, acciones, leer, ligaId, partidoId, jugadorId } = await preparar();
  const db = await leer();
  await db.insert(s.rfgfCompeticiones).values({ competicionId: ligaId, enlace: ENLACE });
  await db.insert(s.rfgfActas).values([
    {
      codActa: "1",
      competicionId: ligaId,
      partidoId,
      estado: "revisar",
      detalle: "no reconozco a FICHAJE NUEVO, PEPE",
    },
    { codActa: "2", competicionId: ligaId, partidoId: null, estado: "resultado", detalle: "1–0" },
  ]);

  // Un acta de otro partido no debe ocultar la incidencia de este.
  const [cruce] = await db.select().from(s.partidos);
  const [otraJornada] = await db
    .insert(s.jornadas)
    .values({ competicionId: ligaId, numero: 3 })
    .returning();
  const [otroPartido] = await db
    .insert(s.partidos)
    .values({
      jornadaId: otraJornada!.id,
      equipoLocalId: cruce!.equipoLocalId,
      equipoVisitanteId: cruce!.equipoVisitanteId,
    })
    .returning();
  await db.insert(s.partidoParticipaciones).values({
    partidoId: otroPartido!.id,
    jugadorId,
    titular: true,
    jugo: true,
  });

  expect(await acciones.cargarPantallaFederacion("Senior", ligaId)).toMatchObject({
    ok: true,
    datos: { competiciones: [
      {
        revisar: [
          {
            codActa: "1",
            partido: "C.D. Berres – U.D. Santiso F.C.",
            motivo: "no reconozco a FICHAJE NUEVO, PEPE",
          },
        ],
      },
    ] },
  });

  // No toca lo que no está por revisar.
  expect(await acciones.reintentarActaRfgf("2")).toMatchObject({ ok: false });
  expect(await db.select().from(s.rfgfActas)).toHaveLength(2);

  // Una participación local no resuelve una incidencia federativa.
  await db
    .insert(s.rfgfActas)
    .values({ codActa: "3", competicionId: ligaId, partidoId, estado: "revisar", detalle: "x" });
  await db
    .insert(s.partidoParticipaciones)
    .values({ partidoId, jugadorId, titular: true, jugo: true });
  const final = await acciones.cargarPantallaFederacion("Senior", ligaId);
  expect(final.ok && final.datos.competiciones[0]?.revisar.map(r => r.codActa)).toEqual(["1", "3"]);
});

it("enseña también lo que no llegó y lo que se leyó a medias, cada cosa con su explicación", async () => {
  const { s, acciones, leer, ligaId, partidoId } = await preparar();
  const db = await leer();
  await db.insert(s.rfgfCompeticiones).values({ competicionId: ligaId, enlace: ENLACE });
  await db.insert(s.rfgfActas).values([
    {
      codActa: "10",
      competicionId: ligaId,
      partidoId: null,
      estado: "error",
      detalle: "EQUIPO A – EQUIPO B: La federación no devolvió un PDF.",
    },
    {
      codActa: "11",
      competicionId: ligaId,
      partidoId,
      estado: "resultado",
      detalle: "Goles y tarjetas apuntados.",
      aviso: "No pude leer sus goles y tarjetas (Evento no reconocido).",
    },
    { codActa: "12", competicionId: ligaId, partidoId, estado: "resultado", detalle: "1–0" },
  ]);
  const estado = await acciones.cargarPantallaFederacion("Senior", ligaId);
  if (!estado.ok) throw new Error(estado.error);
  const revisar = estado.datos.competiciones[0]!.revisar.sort((a, b) => a.codActa.localeCompare(b.codActa));
  expect(revisar).toMatchObject([
    {
      codActa: "10",
      tipo: "red",
      partido: "EQUIPO A – EQUIPO B",
      motivo: "La federación no devolvió un PDF.",
    },
    {
      codActa: "11",
      tipo: "datos",
      partido: "C.D. Berres – U.D. Santiso F.C.",
      motivo: "No pude leer sus goles y tarjetas (Evento no reconocido).",
    },
  ]);
  expect(revisar[0]?.enlace).toContain("CodActa=10");

  const apuntes = await db.select().from(s.rfgfActas);
  // El candado ocupado no cambia la incidencia, incluso sin partido identificado.
  globalThis.santisoRedRfgfEnMarcha = {
    operacion: "traer clubes",
    competicionId: null,
    iniciadaEn: "2026-12-01T10:00:00.000Z",
  };
  try {
    expect(await acciones.reintentarActaRfgf("10")).toMatchObject({
      ok: true,
      datos: { avisos: [expect.stringContaining("Ocupada: traer clubes desde")] },
    });
  } finally {
    globalThis.santisoRedRfgfEnMarcha = undefined;
  }
  expect(await db.select().from(s.rfgfActas)).toEqual(apuntes);
});

it("carga en bloque la competición, las incidencias y la salud sin red", async () => {
  const { s, acciones, leer, ligaId, partidoId, jugadorId } = await preparar();
  const db = await leer();
  await db.insert(s.rfgfCompeticiones).values({ competicionId: ligaId, enlace: ENLACE });
  await db.insert(s.rfgfActas).values({
    codActa: "123",
    competicionId: ligaId,
    partidoId,
    estado: "error",
  });
  await db.insert(s.rfgfJugadores).values({
    codigo: "10",
    competicionId: ligaId,
    jugadorId,
    codActa: "123",
    nombre: "NOMBRE OFICIAL",
  });
  const fecha = "2026-10-12T10:00:00.000Z";
  const hasta = "2026-10-12T10:10:00.000Z";
  await db.insert(s.ajustes).values([
    { id: "rfgf:salud:exito", valor: { fecha, competicionId: ligaId } },
    { id: "rfgf:salud:fallo", valor: { fecha, errores: ["PDF ilegible"] } },
    { id: "rfgf:salud:corte", valor: { fecha, hasta, motivo: "503" } },
  ]);
  const peticiones = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Red desactivada"));
  try {
    expect(await acciones.cargarPantallaFederacion("Senior", "ausente")).toMatchObject({
      ok: true,
      datos: {
        actualId: ligaId,
        competiciones: [{ partidos: 1, revisar: [{ codActa: "123", partidoId, competicionId: ligaId, competicion: "Tercera", jornada: 2 }] }],
        salud: { automatico: false, exito: fecha, fallo: fecha, motivoFallo: "PDF ilegible", corte: fecha, hasta, motivoCorte: "503" },
        porDecidir: 0,
      },
    });
    expect(peticiones).toHaveBeenCalledTimes(0);
  } finally {
    peticiones.mockRestore();
  }
});

it("una comparación antigua solo produce incidencias de tabla en una liga", async () => {
  const { s, acciones, leer, ligaId } = await preparar();
  const db = await leer();
  const [liga] = await db.select().from(s.competiciones);
  const [copa] = await db.insert(s.competiciones).values({
    temporadaId: liga!.temporadaId, categoria: "Senior", nombre: "Copa", formato: "eliminatoria",
  }).returning();
  const clasificacion = { jornada: 1, comparadaEn: "2026-10-12", diferencias: ["Un punto de diferencia"], sanciones: [] };
  await db.insert(s.rfgfCompeticiones).values([
    { competicionId: ligaId, enlace: ENLACE, clasificacion },
    { competicionId: copa!.id, enlace: ENLACE.replace("27576591", "72"), clasificacion },
  ]);
  const r = await acciones.cargarPantallaFederacion("Senior", copa!.id);
  if (!r.ok) throw new Error(r.error);
  expect(r.datos.competiciones.find(c => c.competicionId === copa!.id)?.diferencias).toEqual([]);
  expect(r.datos.competiciones.find(c => c.competicionId === ligaId)?.diferencias).toEqual(clasificacion.diferencias);
});

it("el alta, la previa, el cambio de enlace y los escudos respetan una operación en curso", async () => {
  const { acciones, ligaId } = await preparar();
  const { crearCompeticionDesdeEnlace } = await import("./competiciones");
  const { traerCalendarioRfgf } = await import("./calendario-pdf");
  const { descargarEscudos } = await import("../rfgf/escudos");
  const { conCandadoRfgf } = await import("../rfgf/candado");
  const { obtenerDb } = await import("../db");
  const { db } = await obtenerDb();
  const red = { html: vi.fn(), imagen: vi.fn() };
  await conCandadoRfgf("traer jornada", ligaId, async () => {
    const fallo = { ok: false, error: expect.stringMatching(/^Ocupada: traer jornada desde /) };
    expect(await crearCompeticionDesdeEnlace({ enlace: ENLACE, categoria: "Senior" })).toEqual(fallo);
    expect(await traerCalendarioRfgf(ligaId)).toEqual(fallo);
    expect(await acciones.guardarEnlaceRfgf(ligaId, "")).toEqual(fallo);
    expect(await acciones.comprobarCompeticionRfgf(ligaId)).toEqual(fallo);
    expect(await acciones.completarCompeticionRfgf({ competicionId: ligaId, enlace: ENLACE, temporadaId: "activa" })).toEqual(fallo);
    expect(await descargarEscudos(db, red, "1")).toMatch(/^Ocupada: traer jornada desde /);
    expect(red.html).not.toHaveBeenCalled();
    expect(red.imagen).not.toHaveBeenCalled();
  }, () => { throw new Error("Se esperaba un candado libre"); });
});

it("dos direcciones del mismo grupo no pueden vincular dos competiciones ni darlo de alta de nuevo", async () => {
  const { s, acciones, leer, ligaId } = await preparar();
  const db = await leer();
  const [liga] = await db.select().from(s.competiciones);
  const [otra] = await db.insert(s.competiciones).values({ temporadaId: liga!.temporadaId, categoria: "Senior", nombre: "Otra" }).returning();
  const alternativa = ENLACE.replace("VisCalendario_Vis", "CmpJornada").replace("codgrupo=", "CodGrupo=0") + "&CodJornada=3";
  expect(await acciones.guardarEnlaceRfgf(ligaId, ENLACE)).toMatchObject({ ok: true });
  const duplicado = { ok: false, error: expect.stringContaining("ya está enlazado") };
  expect(await acciones.guardarEnlaceRfgf(otra!.id, alternativa)).toMatchObject(duplicado);
  const { crearCompeticionDesdeEnlace } = await import("./competiciones");
  expect(await crearCompeticionDesdeEnlace({ enlace: alternativa, categoria: "Senior", nombre: "Duplicada" })).toMatchObject(duplicado);
  expect(await db.select().from(s.rfgfCompeticiones)).toHaveLength(1);
  expect((await db.select().from(s.competiciones)).map((c) => c.nombre)).not.toContain("Duplicada");
});
