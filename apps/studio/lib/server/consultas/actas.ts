import "server-only";
import { schema } from "@santiso/db";
import { normalizarCategoria } from "@santiso/domain";
import { aliasedTable, and, asc, desc, eq, sql } from "drizzle-orm";
import type { PartidoActaDto } from "@/lib/dto";
import type { CronEvent, Player } from "@/lib/cartel/types";
import { nombreCompletoCorto } from "@/lib/cartel2/modelo";
import { partidosDeLiga, ubicacionDePartido } from "./partidos-liga";
import { urlMedia } from "@/lib/media";
import { grupoDeEnlace } from "@/lib/rfgf/enlace";
import { tablasConvocatoriaDisponibles } from "@/lib/server/consultas/convocatoria";
import { temporadaActivaId } from "@/lib/server/consultas/temporadas";
import { obtenerDb } from "@/lib/server/db";

/**
 * Partidos de una categoría con lo que los importadores necesitan mostrar: nombres de los dos
 * equipos, número de jornada y campo. La categoría la determina la competición de la jornada.
 * Solo los de la temporada activa: es el filtro que hacían antes las pantallas en el cliente.
 * Sin `categoria` devuelve las tres, que es lo que necesita el importador en lote.
 */
export async function partidosParaActa(
  categoria?: string,
  partidoId?: string,
): Promise<PartidoActaDto[]> {
  const temporadaId = await temporadaActivaId();
  if (!temporadaId) return [];
  const filtroCategoria = categoria
    ? eq(schema.competiciones.categoria, normalizarCategoria(categoria))
    : undefined;
  const local = aliasedTable(schema.equipos, "equipo_local");
  const visitante = aliasedTable(schema.equipos, "equipo_visitante");

  const { db } = await obtenerDb();
  const filas = await db
    .select({
      id: schema.partidos.id,
      categoria: schema.competiciones.categoria,
      competicionId: schema.competiciones.id,
      competicionNombre: schema.competiciones.nombre,
      enlaceRfgf: schema.rfgfCompeticiones.enlace,
      equipoLocalId: schema.partidos.equipoLocalId,
      equipoVisitanteId: schema.partidos.equipoVisitanteId,
      golesLocal: schema.partidos.golesLocal,
      golesVisitante: schema.partidos.golesVisitante,
      estado: schema.partidos.estado,
      fecha: schema.partidos.fecha,
      campoId: schema.partidos.campoId,
      nombreLocal: local.nombre,
      nombreVisitante: visitante.nombre,
      escudoLocal: local.escudo,
      escudoVisitante: visitante.escudo,
      colorLocal: local.color,
      colorVisitante: visitante.color,
      jornadaNumero: schema.jornadas.numero,
      campoNombre: schema.campos.nombre,
      campoPoblacion: schema.campos.poblacion,
      participaciones: sql<number>`(select count(*) from ${schema.partidoParticipaciones} where ${schema.partidoParticipaciones.partidoId} = ${schema.partidos.id})`,
    })
    .from(schema.partidos)
    .innerJoin(schema.jornadas, eq(schema.jornadas.id, schema.partidos.jornadaId))
    .innerJoin(schema.competiciones, eq(schema.competiciones.id, schema.jornadas.competicionId))
    .innerJoin(local, eq(local.id, schema.partidos.equipoLocalId))
    .innerJoin(visitante, eq(visitante.id, schema.partidos.equipoVisitanteId))
    .leftJoin(schema.campos, eq(schema.campos.id, schema.partidos.campoId))
    .leftJoin(
      schema.rfgfCompeticiones,
      eq(schema.rfgfCompeticiones.competicionId, schema.competiciones.id),
    )
    .where(
      and(
        eq(schema.competiciones.temporadaId, temporadaId),
        filtroCategoria,
        partidoId ? eq(schema.partidos.id, partidoId) : undefined,
      ),
    )
    .orderBy(desc(schema.partidos.fecha));

  return filas.map((f) => ({
    id: f.id,
    categoria: f.categoria,
    competicion_id: f.competicionId,
    competicion_enlazada: Boolean(f.enlaceRfgf && grupoDeEnlace(f.enlaceRfgf)),
    competicion: f.competicionNombre,
    equipo_local_id: f.equipoLocalId,
    equipo_visitante_id: f.equipoVisitanteId,
    goles_local: f.golesLocal,
    goles_visitante: f.golesVisitante,
    estado: f.estado,
    fecha: f.fecha,
    campo_id: f.campoId,
    con_acta: Number(f.participaciones) > 0,
    // Con escudo: los carteles («Próximos encuentros», «Partido») lo toman de aquí.
    equipo_local: {
      nombre: f.nombreLocal,
      escudo_url: f.escudoLocal ? urlMedia(f.escudoLocal) : null,
      color: f.colorLocal,
    },
    equipo_visitante: {
      nombre: f.nombreVisitante,
      escudo_url: f.escudoVisitante ? urlMedia(f.escudoVisitante) : null,
      color: f.colorVisitante,
    },
    jornada: { numero: f.jornadaNumero, competicion_id: f.competicionId },
    campo: f.campoNombre ? { nombre: f.campoNombre, poblacion: f.campoPoblacion } : null,
  }));
}

/** Temporada y categoría de un partido, que deciden con qué dorsal sale cada jugador. */
async function contextoDePartido(partidoId: string) {
  const { db } = await obtenerDb();
  const [contexto] = await db
    .select({
      temporadaId: schema.competiciones.temporadaId,
      categoria: schema.competiciones.categoria,
    })
    .from(schema.partidos)
    .innerJoin(schema.jornadas, eq(schema.jornadas.id, schema.partidos.jornadaId))
    .innerJoin(schema.competiciones, eq(schema.competiciones.id, schema.jornadas.competicionId))
    .where(eq(schema.partidos.id, partidoId));
  return contexto ?? null;
}

/**
 * Dorsal de cada jugador en la temporada y la categoría del partido. Si no estaba inscrito en esa
 * categoría (un sénior que ayuda a los veteranos), el de cualquier otra inscripción de ese año.
 * La consulta que lo use une `enSuCategoria` con la condición `union`.
 */
function dorsalDelPartido(
  db: Awaited<ReturnType<typeof obtenerDb>>["db"],
  contexto: NonNullable<Awaited<ReturnType<typeof contextoDePartido>>>,
) {
  const enSuCategoria = aliasedTable(schema.jugadoresTemporada, "en_su_categoria");
  // Subconsulta correlacionada con la fila de fuera; va sin alias y no choca con `enSuCategoria`.
  const enOtraCategoria = db
    .select({ dorsal: schema.jugadoresTemporada.dorsal })
    .from(schema.jugadoresTemporada)
    .where(
      and(
        eq(schema.jugadoresTemporada.jugadorId, schema.jugadores.id),
        eq(schema.jugadoresTemporada.temporadaId, contexto.temporadaId),
      ),
    )
    .orderBy(sql`${schema.jugadoresTemporada.dorsal} is null`)
    .limit(1);
  const dorsal = sql<number | null>`coalesce(${enSuCategoria.dorsal}, (${enOtraCategoria}))`;
  const union = and(
    eq(enSuCategoria.jugadorId, schema.jugadores.id),
    eq(enSuCategoria.temporadaId, contexto.temporadaId),
    eq(enSuCategoria.categoria, contexto.categoria),
  );
  return { enSuCategoria, dorsal, union };
}

/**
 * Convocatoria de un partido con dorsal y nombre, para el once del cartel.
 *
 * El dorsal es el de **la temporada y la categoría del partido**, no el de hoy: el cartel de un
 * partido de 2025/26 tiene que salir con los números de 2025/26. El acta no dice quién fue el
 * capitán: se toma del once guardado, si lo hay.
 */
export async function participacionesDePartido(partidoId: string) {
  const { db } = await obtenerDb();
  const contexto = await contextoDePartido(partidoId);
  if (!contexto) return [];
  const { enSuCategoria, dorsal, union } = dorsalDelPartido(db, contexto);

  return db
    .select({
      titular: schema.partidoParticipaciones.titular,
      jugo: schema.partidoParticipaciones.jugo,
      capitan: sql<boolean>`coalesce(${schema.partidoAlineaciones.capitan}, 0)`.mapWith(Boolean),
      id: schema.jugadores.id,
      nombre: schema.jugadores.nombre,
      apodo: schema.jugadores.apodo,
      dorsal,
      posicion: enSuCategoria.posicion,
      categoria: sql<string>`${contexto.categoria}`,
    })
    .from(schema.partidoParticipaciones)
    .innerJoin(schema.jugadores, eq(schema.jugadores.id, schema.partidoParticipaciones.jugadorId))
    .leftJoin(enSuCategoria, union)
    .leftJoin(
      schema.partidoAlineaciones,
      and(
        eq(schema.partidoAlineaciones.partidoId, schema.partidoParticipaciones.partidoId),
        eq(schema.partidoAlineaciones.jugadorId, schema.partidoParticipaciones.jugadorId),
      ),
    )
    .where(eq(schema.partidoParticipaciones.partidoId, partidoId))
    .orderBy(desc(schema.partidoParticipaciones.titular), sql`${dorsal} is null`, asc(dorsal));
}

export type JugadorDeActa = Awaited<ReturnType<typeof participacionesDePartido>>[number];

/**
 * Lo previsto antes del acta, con la misma forma que `participacionesDePartido`: el once guardado
 * (titulares y capitán, en su orden) y de suplentes los del once más los convocados que no son
 * titulares. Sin once guardado no hay nada que proponer: los convocados solos no dicen quién sale.
 */
export async function alineacionPrevistaDePartido(partidoId: string): Promise<JugadorDeActa[]> {
  const { db } = await obtenerDb();
  const contexto = await contextoDePartido(partidoId);
  if (!contexto) return [];
  const { enSuCategoria, dorsal, union } = dorsalDelPartido(db, contexto);
  const columnas = {
    id: schema.jugadores.id,
    nombre: schema.jugadores.nombre,
    apodo: schema.jugadores.apodo,
    dorsal,
    posicion: enSuCategoria.posicion,
  };

  const once = await db
    .select({
      ...columnas,
      titular: schema.partidoAlineaciones.titular,
      capitan: schema.partidoAlineaciones.capitan,
    })
    .from(schema.partidoAlineaciones)
    .innerJoin(schema.jugadores, eq(schema.jugadores.id, schema.partidoAlineaciones.jugadorId))
    .leftJoin(enSuCategoria, union)
    .where(eq(schema.partidoAlineaciones.partidoId, partidoId))
    .orderBy(asc(schema.partidoAlineaciones.orden));
  if (!once.some((f) => f.titular)) return [];

  // La convocatoria es de una migración posterior: sin sus tablas, solo el once.
  const convocados = (await tablasConvocatoriaDisponibles())
    ? await db
        .select(columnas)
        .from(schema.partidoConvocados)
        .innerJoin(schema.jugadores, eq(schema.jugadores.id, schema.partidoConvocados.jugadorId))
        .leftJoin(enSuCategoria, union)
        .where(eq(schema.partidoConvocados.partidoId, partidoId))
        .orderBy(sql`${dorsal} is null`, asc(dorsal))
    : [];
  const enElOnce = new Set(once.map((f) => f.id));

  const fila = (f: (typeof convocados)[number], titular: boolean, capitan: boolean) => ({
    ...f,
    titular,
    jugo: titular,
    capitan,
    categoria: contexto.categoria,
  });
  return [
    ...once.filter((f) => f.titular).map((f) => fila(f, true, f.capitan)),
    ...once.filter((f) => !f.titular).map((f) => fila(f, false, false)),
    ...convocados.filter((f) => !enElOnce.has(f.id)).map((f) => fila(f, false, false)),
  ];
}

/** Lee la misma jornada que Liga, incluido el lado beneficiario de cada gol en propia. */
export async function resultadoDePartido(partidoId: string) {
  const ubicacion = await ubicacionDePartido(partidoId);
  if (!ubicacion) throw new Error("No se encontró el partido.");
  const jornada = await partidosDeLiga(ubicacion.competicionId, ubicacion.numero);
  const partido = jornada?.partidos.find((p) => p.id === partidoId);
  if (!partido) throw new Error("No se encontró el acta del partido.");

  const leida =
    partido.cobertura === "leida" ||
    (!partido.federacion && partido.cobertura === "desconocida" && partido.conActa);
  const ladoClub = partido.local.propio ? "local" : "visitante";
  const tipos = {
    gol: "gol",
    gol_propia: "propia",
    amarilla: "amarela",
    doble_amarilla: "doble_amarela",
    roja: "vermella",
  } as const;
  const eventos: CronEvent[] = leida
    ? partido.eventos.map((e, i) => ({
        id: String(i),
        minuto: e.minuto,
        tipo: tipos[e.tipo],
        equipo: e.lado === ladoClub ? "local" : "rival",
        // Los del club ya llegan cortos; el resto, como lo escribe el acta.
        jugador: e.jugadorId ? e.persona : nombreCompletoCorto(e.persona),
      }))
    : [];

  const oficiales = leida ? (partido.alineaciones?.[ladoClub] ?? []) : [];
  const participaciones = leida ? await participacionesDePartido(partidoId) : [];
  const deActa = oficiales.length > 0 || participaciones.length > 0;
  const fichas = deActa ? participaciones : await alineacionPrevistaDePartido(partidoId);
  const porId = new Map(fichas.map((j) => [j.id, j]));
  const jugadores: (Player & { titular: boolean })[] = oficiales.length
    ? oficiales.map((j, i) => {
        const ficha = j.jugadorId ? porId.get(j.jugadorId) : undefined;
        return {
          id: j.jugadorId ?? `acta-${i}`,
          jugadorId: j.jugadorId,
          nome: j.jugadorId ? j.persona : nombreCompletoCorto(j.persona),
          dorsal: String(j.dorsal ?? ficha?.dorsal ?? ""),
          titular: j.titular,
          eCapitan: ficha?.capitan ?? false,
          posicion: ficha?.posicion ?? null,
        };
      })
    : fichas.map((j) => ({
        id: j.id,
        jugadorId: j.id,
        nome: j.apodo || j.nombre,
        dorsal: String(j.dorsal ?? ""),
        eCapitan: j.capitan,
        titular: j.titular,
        posicion: j.posicion,
      }));
  return { leida, deActa, eventos, jugadores, santisoLocal: partido.local.propio };
}
