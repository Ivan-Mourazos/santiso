import { schema as s, type ConexionDb } from "@santiso/db";
import { crearDbPrueba } from "@santiso/db/testing";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { leerClasificacion } from "./clasificacion";
import { pantallaJornada } from "./jornada";
import { pantallaLiga } from "./liga";
import { fichaEquipo, partidosDeLiga } from "./partidos-liga";
import { listarPartidos } from "./calendario";

let conexion: ConexionDb;

beforeEach(async () => {
  conexion = await crearDbPrueba();
  const { db } = conexion;
  await db.insert(s.temporadas).values([
    { id: "pasada", nombre: "2025/26" },
    { id: "activa", nombre: "2026/27", activa: true },
  ]);
  await db.insert(s.equipos).values([
    {
      id: "santiso",
      nombre: "U.D. Santiso F.C.",
      clave: "santiso",
      categoria: "Senior",
      esPropio: true,
    },
    { id: "vet", nombre: "Santiso Solaina", clave: "vet", categoria: "Veteranos", esPropio: true },
    {
      id: "rival",
      nombre: "Rival Ficticio",
      clave: "rival",
      categoria: "Senior",
      escudo: "equipos/r.webp",
    },
    { id: "otro", nombre: "Otro Ficticio", clave: "otro", categoria: "Senior" },
    { id: "rvet", nombre: "Rival Veterano", clave: "rvet", categoria: "Veteranos" },
  ]);
  await db.insert(s.competiciones).values([
    { id: "liga", temporadaId: "activa", categoria: "Senior", nombre: "Liga" },
    { id: "ligav", temporadaId: "activa", categoria: "Veteranos", nombre: "Liga V" },
    { id: "vieja", temporadaId: "pasada", categoria: "Senior", nombre: "Liga vieja" },
  ]);
  await db.insert(s.competicionEquipos).values([
    { competicionId: "liga", equipoId: "santiso" },
    { competicionId: "liga", equipoId: "rival" },
    { competicionId: "liga", equipoId: "otro" },
    { competicionId: "ligav", equipoId: "vet" },
    { competicionId: "ligav", equipoId: "rvet" },
  ]);
  await db.insert(s.jornadas).values([
    { id: "j1", competicionId: "liga", numero: 1 },
    { id: "j2", competicionId: "liga", numero: 2 },
    { id: "jv", competicionId: "ligav", numero: 3 },
    { id: "jx", competicionId: "vieja", numero: 1 },
  ]);
  await db.insert(s.partidos).values([
    // Semana del 21 al 27/09/2026: jugado con acta, visitante.
    {
      id: "jugado",
      jornadaId: "j1",
      equipoLocalId: "rival",
      equipoVisitanteId: "santiso",
      golesLocal: 1,
      golesVisitante: 3,
      estado: "finalizado",
      fecha: "2026-09-27T17:00",
    },
    // Misma semana, veteranos, sin acta todavía.
    {
      id: "sin-acta",
      jornadaId: "jv",
      equipoLocalId: "vet",
      equipoVisitanteId: "rvet",
      golesLocal: 0,
      golesVisitante: 0,
      estado: "finalizado",
      fecha: "2026-09-26T18:00",
    },
    // Otro partido de la liga sin el Santiso: no sale.
    {
      id: "ajeno",
      jornadaId: "j1",
      equipoLocalId: "otro",
      equipoVisitanteId: "rival",
      fecha: "2026-09-27T12:00",
    },
    // Semana siguiente.
    {
      id: "siguiente",
      jornadaId: "j2",
      equipoLocalId: "santiso",
      equipoVisitanteId: "otro",
      fecha: "2026-10-04T17:00",
    },
    // Misma fecha pero de la temporada pasada: no sale.
    {
      id: "viejo",
      jornadaId: "jx",
      equipoLocalId: "santiso",
      equipoVisitanteId: "rival",
      fecha: "2026-09-27T10:00",
    },
  ]);
  await db.insert(s.jugadores).values([
    { id: "ana", nombre: "Ana Pérez Ficticia", apodo: "Anita" },
    { id: "bea", nombre: "Bea Ruiz Ficticia" },
  ]);
  await db.insert(s.partidoParticipaciones).values([
    { partidoId: "jugado", jugadorId: "ana", titular: true, jugo: true },
    { partidoId: "jugado", jugadorId: "bea", titular: true, jugo: true },
  ]);
  await db.insert(s.partidoEventos).values([
    { id: "g1", partidoId: "jugado", tipo: "gol", lado: "propio", jugadorId: "ana", minuto: 10 },
    { id: "g2", partidoId: "jugado", tipo: "gol", lado: "propio", jugadorId: "ana", minuto: 50 },
    {
      id: "g3",
      partidoId: "jugado",
      tipo: "gol",
      lado: "propio",
      propia: true,
      nombreRival: "X",
      minuto: 70,
    },
    { id: "g4", partidoId: "jugado", tipo: "gol", lado: "rival", nombreRival: "Y", minuto: 80 },
    {
      id: "t1",
      partidoId: "jugado",
      tipo: "tarjeta_amarilla",
      lado: "propio",
      jugadorId: "bea",
      minuto: 30,
    },
    {
      id: "t2",
      partidoId: "jugado",
      tipo: "tarjeta_amarilla",
      lado: "rival",
      nombreRival: "Z",
      minuto: 31,
    },
  ]);
  globalThis.santisoConexionDb = Promise.resolve(conexion);
});

afterEach(() => {
  globalThis.santisoConexionDb = undefined;
  conexion.cerrar();
});

describe("pantallaJornada", () => {
  it("muestra el mismo motivo provisional en las consultas y lo retira al confirmar el acta", async () => {
    const { db } = conexion;
    const enlace =
      "https://www.futgal.es/pnfg/NPcd/NFG_VisCalendario_Vis?cod_primaria=1&codtemporada=1&codcompeticion=1&codgrupo=1";
    const motivos = async () => {
      const liga = await partidosDeLiga("ligav", 3);
      const equipo = await fichaEquipo("ligav", "rvet");
      const calendario = await listarPartidos("jv");
      const jornada = await pantallaJornada("2026-09-23");
      return [
        liga?.partidos[0]?.motivoProvisional,
        equipo?.jugados[0]?.motivoProvisional,
        calendario[0]?.motivo_provisional,
        jornada.categorias[1]?.partidos[0]?.motivoProvisional,
      ];
    };
    expect(await motivos()).toEqual([null, null, null, null]);
    await db.insert(s.rfgfCompeticiones).values({ competicionId: "ligav", enlace });
    expect(await motivos()).toEqual(Array(4).fill("sin_acta_oficial"));
    await db.insert(s.rfgfActas).values({
      codActa: "123",
      competicionId: "ligav",
      partidoId: "sin-acta",
      estado: "revisar",
    });
    expect(await motivos()).toEqual(Array(4).fill("sin_acta_oficial"));
    await db.update(s.rfgfActas).set({ estado: "resultado" });
    expect(await motivos()).toEqual(Array(4).fill("sin_acta_oficial"));
    await db.update(s.rfgfActas).set({ estado: "guardada" });
    expect(await motivos()).toEqual(Array(4).fill("sin_acta_oficial"));
    await db.update(s.rfgfActas).set({ estado: "revisar", eventos: true });
    expect(await motivos()).toEqual(Array(4).fill("sin_acta_oficial"));
    await db.delete(s.rfgfActas);
    await db.insert(s.ligaEventos).values({
      partidoId: "sin-acta",
      equipoId: "rvet",
      tipo: "amarilla",
      persona: "Jugador Ficticio",
      personaClave: "jugador ficticio",
    });
    expect(await motivos()).toEqual(Array(4).fill("sin_acta_oficial"));
    await db.insert(s.ajustes).values({
      id: "rfgf:marcador:sin-acta",
      valor: { local: 0, visitante: 0, cobertura: "leida" },
    });
    expect(await motivos()).toEqual([null, null, null, null]);
  });

  it("muestra tarjetas sin goleadores y separa los técnicos de los jugadores", async () => {
    const { db } = conexion;
    await db.insert(s.ajustes).values({
      id: "rfgf:marcador:sin-acta",
      valor: { local: 0, visitante: 0, cobertura: "leida" },
    });
    await db.insert(s.ligaEventos).values([
      {
        partidoId: "sin-acta",
        equipoId: "rvet",
        persona: "Xan",
        personaClave: "xan",
        tipo: "amarilla",
      },
      {
        partidoId: "sin-acta",
        equipoId: "rvet",
        persona: "Técnico",
        personaClave: "tecnico",
        tipo: "roja",
        tecnico: true,
      },
    ]);
    expect(await fichaEquipo("ligav", "rvet")).toMatchObject({
      goleadores: [],
      actasLeidas: 1,
      actasPendientes: 0,
      tarjetas: { amarillas: 1, rojas: 0 },
      tarjetasTecnicos: { amarillas: 0, rojas: 1 },
    });
  });

  it("la ficha agrupa grafías por personaClave y ordena resultados y próximos por fecha", async () => {
    const { db } = conexion;
    await db
      .insert(s.jornadas)
      .values([4, 8].map((numero) => ({ id: `extra${numero}`, competicionId: "liga", numero })));
    for (const [j, dia] of [
      [4, 15],
      [8, 10],
    ] as const) {
      await db.insert(s.partidos).values([
        {
          id: `jugado${j}`,
          jornadaId: `extra${j}`,
          equipoLocalId: "otro",
          equipoVisitanteId: "rival",
          estado: "finalizado",
          fecha: `2026-10-${dia}`,
          golesLocal: 0,
          golesVisitante: 1,
        },
        {
          id: `futuro${j}`,
          jornadaId: `extra${j}`,
          equipoLocalId: "rival",
          equipoVisitanteId: "otro",
          fecha: `2026-12-${dia}`,
        },
      ]);
      await db.insert(s.ligaEventos).values({
        partidoId: `jugado${j}`,
        equipoId: "rival",
        persona: j === 4 ? "Álex" : "Alex",
        personaClave: "alex",
        tipo: "gol",
      });
    }
    const ficha = await fichaEquipo("liga", "rival", "2026-11-01");
    expect(ficha?.jugados.map((p) => p.jornada)).toEqual([4, 8, 1]);
    expect(ficha?.pendientes.map((p) => p.jornada)).toEqual([8, 4]);
    expect(ficha?.goleadores).toMatchObject([{ personaClave: "alex", goles: 2 }]);
  });

  it("pantallaLiga incluye inscritos sin eventos y separa dos jugadores propios con igual apodo", async () => {
    const { db } = conexion;
    await db
      .insert(s.equipos)
      .values({
        id: "nuevo",
        nombre: "Inscrito Sin Partidos",
        clave: "nuevo",
        categoria: "Senior",
      });
    await db.insert(s.competicionEquipos).values({ competicionId: "liga", equipoId: "nuevo" });
    await db.insert(s.jugadores).values([
      { id: "j-alex-1", nombre: "Alejandro Pérez", apodo: "Álex" },
      { id: "j-alex-2", nombre: "Alejandro Rey", apodo: "Álex" },
    ]);
    await db.insert(s.jugadoresTemporada).values([
      { jugadorId: "j-alex-1", temporadaId: "activa", categoria: "Senior", dorsal: 7 },
      { jugadorId: "j-alex-2", temporadaId: "activa", categoria: "Senior", dorsal: 11 },
    ]);
    await db.insert(s.ajustes).values({
      id: "rfgf:marcador:jugado",
      valor: { local: 2, visitante: 1, cobertura: "leida" },
    });
    await db.insert(s.ligaEventos).values([
      {
        partidoId: "jugado",
        equipoId: "santiso",
        persona: "Alejandro Pérez",
        personaClave: "alejandro perez",
        tipo: "gol",
      },
      {
        partidoId: "jugado",
        equipoId: "santiso",
        persona: "Alejandro Rey",
        personaClave: "alejandro rey",
        tipo: "gol",
      },
    ]);
    const datos = await pantallaLiga("liga");
    expect(datos.equipos.some((e) => e.id === "nuevo")).toBe(true);
    const propiosGoleadores = datos.goleadores.filter((g) => g.equipoId === "santiso");
    expect(propiosGoleadores).toHaveLength(2);
    expect(propiosGoleadores.map((g) => [g.persona, g.personaClave])).toEqual([
      ["Álex", "alejandro perez"],
      ["Álex", "alejandro rey"],
    ]);
  });
  it("separa el tanteo de la libreta del marcador guardado y del oficial", async () => {
    const { db } = conexion;
    const id = "sin-acta";
    const leer = async () => (await partidosDeLiga("ligav", 3))!.partidos.find((p) => p.id === id);
    expect(await leer()).toMatchObject({ origen: "manual", cobertura: "desconocida" });
    await db
      .update(s.partidos)
      .set({ estado: "programado", golesLocal: null, golesVisitante: null })
      .where(eq(s.partidos.id, id));
    await db.insert(s.partidoDirectoEventos).values({
      id: "gol-libreta",
      partidoId: id,
      tipo: "gol",
      lado: "propio",
      propia: true,
      parte: 1,
    });
    expect(await leer()).toMatchObject({
      estado: "programado",
      origen: "libreta",
      marcadorLibreta: [0, 1],
      golesLocal: null,
      cobertura: "desconocida",
    });
    await db
      .update(s.partidos)
      .set({ estado: "finalizado", golesLocal: 0, golesVisitante: 0 })
      .where(eq(s.partidos.id, id));
    await db
      .insert(s.ajustes)
      .values({
        id: "rfgf:marcador:" + id,
        valor: { local: 0, visitante: 0, cobertura: "solo_marcador" },
      });
    expect(await leer()).toMatchObject({
      origen: "federacion",
      cobertura: "solo_marcador",
      marcadorLibreta: null,
    });
  });

  it.each(["aplazado", "cancelado", "programado"] as const)(
    "omite el aviso en un aplazado o cancelado con marcador residual, o programado sin marcador (%s)",
    async (estado) => {
      const { db } = conexion;
      await db.insert(s.rfgfCompeticiones).values({ competicionId: "ligav", enlace: "prueba" });
      await db
        .update(s.partidos)
        .set({
          estado,
          ...(estado === "programado" ? { golesLocal: null, golesVisitante: null } : {}),
        })
        .where(eq(s.partidos.id, "sin-acta"));
      expect((await listarPartidos("jv"))[0]?.motivo_provisional).toBeNull();
    },
  );

  it("encuentra próximo y último aunque no haya partido esta semana", async () => {
    const c = (await pantallaJornada("2026-09-30", "2026-09-30T12:00")).categorias[0]!;
    expect(c.proximo?.id).toBe("siguiente");
    expect(c.ultimo?.id).toBe("jugado");
    expect(c.proximo?.preparacion).toEqual({ convocatoria: null, titulares: 0, capitan: false });
  });

  it("distingue convocatoria previa de acta y cuenta solo titulares guardados", async () => {
    await conexion.db.insert(s.partidoConvocatorias).values({ partidoId: "siguiente" });
    await conexion.db
      .insert(s.partidoConvocados)
      .values({ partidoId: "siguiente", jugadorId: "ana" });
    await conexion.db.insert(s.partidoAlineaciones).values([
      { partidoId: "siguiente", jugadorId: "ana", titular: true, capitan: true },
      { partidoId: "siguiente", jugadorId: "bea", titular: false },
    ]);
    const c = (await pantallaJornada("2026-09-30", "2026-09-30T12:00")).categorias[0]!;
    expect(c.proximo?.preparacion).toEqual({ convocatoria: 1, titulares: 1, capitan: true });
  });

  it("conserva un partido sin fecha y no elige cancelados como próximos", async () => {
    await conexion.db.update(s.partidos).set({ fecha: null }).where(eq(s.partidos.id, "siguiente"));
    const c = (await pantallaJornada("2026-09-30", "2026-09-30T12:00")).categorias[0]!;
    expect(c.proximo?.id).toBe("siguiente");
    await conexion.db
      .update(s.partidos)
      .set({ estado: "cancelado" })
      .where(eq(s.partidos.id, "siguiente"));
    expect(
      (await pantallaJornada("2026-09-30", "2026-09-30T12:00")).categorias[0]!.proximo,
    ).toBeNull();
  });
  it("trae los partidos del club de esa semana y temporada, por categoría", async () => {
    const pantalla = await pantallaJornada("2026-09-23");
    expect(pantalla.semana).toEqual({ desde: "2026-09-21", hasta: "2026-09-27" });
    expect(pantalla.categorias.map((c) => c.categoria)).toEqual(["Senior", "Veteranos"]);
    const senior = pantalla.categorias[0]!.partidos.map((p) => p.id);
    expect(senior).toEqual(["jugado"]);
    expect(pantalla.categorias[1]!.partidos.map((p) => p.id)).toEqual(["sin-acta"]);
  });

  it("pone al Santiso de su lado y al rival del otro, con su escudo", async () => {
    const [p] = (await pantallaJornada("2026-09-23")).categorias[0]!.partidos;
    expect(p).toMatchObject({
      santisoLocal: false,
      santiso: "U.D. Santiso F.C.",
      rival: { nombre: "Rival Ficticio", escudoUrl: "/media/equipos/r.webp" },
      golesSantiso: 3,
      golesRival: 1,
      jornadaNumero: 1,
    });
  });

  it("expone la cobertura del acta sin contar participaciones como evidencia", async () => {
    const [p] = (await pantallaJornada("2026-09-23")).categorias[1]!.partidos;
    expect(p?.cobertura).toBe("desconocida");
  });

  it("da la posición del Santiso en la liga", async () => {
    const [p] = (await pantallaJornada("2026-09-23")).categorias[0]!.partidos;
    expect(p!.clasificacion).toEqual({ posicion: 1, puntos: 3, jugados: 1, equipos: 3 });
  });

  it("da también el puesto y los puntos del rival, de la misma tabla", async () => {
    const [p] = (await pantallaJornada("2026-09-23")).categorias[0]!.partidos;
    const { filas } = await leerClasificacion("liga");
    const nombreRival = p!.rival.nombre;
    const indice = filas.findIndex((f) => f.nombre === nombreRival);
    expect(indice).toBeGreaterThanOrEqual(0);
    expect(p!.clasificacionRival).toEqual({ posicion: indice + 1, puntos: filas[indice]!.puntos });
  });

  it("Inicio y la tabla muestran el mismo puesto cuando la federación resuelve el empate", async () => {
    const { filas } = await leerClasificacion("liga");
    const fecha = "2026-09-28T12:00:00Z";
    const oficial = [...filas].sort(
      (a, b) => Number(a.equipoId === "santiso") - Number(b.equipoId === "santiso"),
    );
    await conexion.db.insert(s.rfgfCompeticiones).values({
      competicionId: "liga",
      enlace: "prueba",
      clasificacion: {
        jornada: 2,
        comparadaEn: fecha,
        sanciones: [],
        diferencias: [],
        tabla: {
          jornada: 2,
          leidaEn: fecha,
          filas: oficial.map((fila, i) => ({
            ...fila,
            equipo: fila.nombre,
            posicion: i + 1,
            puntos: 3,
            sancion: 0,
          })),
        },
      },
    });
    const visible = await leerClasificacion("liga");
    const puesto = visible.filas.findIndex((f) => f.equipoId === "santiso") + 1;
    const [partido] = (await pantallaJornada("2026-09-23")).categorias[0]!.partidos;
    expect(visible.fuente.tipo).toBe("oficial");
    expect(puesto).toBe(3);
    expect(partido?.clasificacion?.posicion).toBe(puesto);
  });

  it("otra semana, otros partidos; una semana sin partido deja la categoría vacía", async () => {
    const pantalla = await pantallaJornada("2026-10-01");
    expect(pantalla.categorias[0]!.partidos.map((p) => p.id)).toEqual(["siguiente"]);
    expect(pantalla.categorias[1]!.partidos).toEqual([]);
  });
});
