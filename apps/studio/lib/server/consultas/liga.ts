import "server-only";
import { cuentaEnAgregados, estadoFederativoPartido, coberturaActa } from "../rfgf/estado-partido";
import { schema, type Db, type TransaccionDb } from "@santiso/db";
import { aliasedTable, and, eq, inArray, isNotNull, notInArray, or } from "drizzle-orm";
import type { JugadorPlantilla } from "@/lib/actas/enlazar";
import { nombreDelClub } from "@/lib/liga/apodos";
import { avisosDePlantilla, type AvisoJugador } from "@/lib/liga/avisos";
import {
  contextoDisciplina,
  disciplina,
  goleadores,
  type Disciplina,
  type EventoLiga,
  type Goleador,
} from "@/lib/liga/tablas";
import { obtenerDb } from "@/lib/server/db";

export interface PantallaLiga {
  /** Amarillas que suman un partido de sanción en esta competición. */
  ciclo: number;
  goleadores: Goleador[];
  disciplina: Disciplina[];
  /** Partidos jugados y cuántos tienen ya sus goles y tarjetas cargados. */
  partidosJugados: number;
  partidosCargados: number;
  /** Partidos cuya acta se bajó pero no se supo leer: sus goles y tarjetas faltan en las tablas. */
  partidosSinLeer: number;
  /** Jornadas jugadas con algún partido todavía sin traer, de la más reciente a la más antigua. */
  jornadasPorTraer: number[];
  /** Equipos del club en la competición, para destacarlos. */
  propios: string[];
  equipos: { id: string; nombre: string }[];
  equiposPendientes: string[];
}

/**
 * Goleadores y tarjetas de toda una competición, a partir de las actas ya cargadas. Para
 * enseñar, los del club salen por su apodo; `apodos: false` deja el nombre de la federación,
 * que es con el que se reconoce luego al jugador en la plantilla.
 */
export async function pantallaLiga(
  competicionId: string,
  { apodos = true, equipoIds }: { apodos?: boolean; equipoIds?: string[] } = {},
  lectura?: Db | TransaccionDb,
): Promise<PantallaLiga> {
  const db = lectura ?? (await obtenerDb()).db;
  const inscritos = db
    .select({ id: schema.competicionEquipos.equipoId })
    .from(schema.competicionEquipos)
    .where(eq(schema.competicionEquipos.competicionId, competicionId));
  const locales = db
    .select({ id: schema.partidos.equipoLocalId })
    .from(schema.partidos)
    .innerJoin(schema.jornadas, eq(schema.jornadas.id, schema.partidos.jornadaId))
    .where(eq(schema.jornadas.competicionId, competicionId));
  const visitantes = db
    .select({ id: schema.partidos.equipoVisitanteId })
    .from(schema.partidos)
    .innerJoin(schema.jornadas, eq(schema.jornadas.id, schema.partidos.jornadaId))
    .where(eq(schema.jornadas.competicionId, competicionId));
  const [[competicion], filas, jugados, equiposCompeticion] = await Promise.all([
    db
      .select({
        ciclo: schema.competiciones.amarillasCiclo,
        temporada: schema.competiciones.temporadaId,
        categoria: schema.competiciones.categoria,
      })
      .from(schema.competiciones)
      .where(eq(schema.competiciones.id, competicionId)),
    db
      .select({
        equipoId: schema.ligaEventos.equipoId,
        equipo: schema.equipos.nombre,
        partidoId: schema.partidos.id,
        persona: schema.ligaEventos.persona,
        personaClave: schema.ligaEventos.personaClave,
        tipo: schema.ligaEventos.tipo,
        tecnico: schema.ligaEventos.tecnico,
        jornada: schema.jornadas.numero,
      })
      .from(schema.ligaEventos)
      .innerJoin(schema.partidos, eq(schema.partidos.id, schema.ligaEventos.partidoId))
      .innerJoin(schema.jornadas, eq(schema.jornadas.id, schema.partidos.jornadaId))
      .innerJoin(schema.equipos, eq(schema.equipos.id, schema.ligaEventos.equipoId))
      .where(
        and(
          eq(schema.jornadas.competicionId, competicionId),
          equipoIds ? inArray(schema.ligaEventos.equipoId, equipoIds) : undefined,
          cuentaEnAgregados,
        ),
      ),
    db
      .select({
        jornada: schema.jornadas.numero,
        local: schema.partidos.equipoLocalId,
        visitante: schema.partidos.equipoVisitanteId,
        id: schema.partidos.id,
        fecha: schema.partidos.fecha,
        estado: estadoFederativoPartido.estado,
        cobertura: coberturaActa,
      })
      .from(schema.partidos)
      .innerJoin(schema.jornadas, eq(schema.jornadas.id, schema.partidos.jornadaId))
      .where(
        and(
          eq(schema.jornadas.competicionId, competicionId),
          or(isNotNull(schema.partidos.golesLocal), eq(coberturaActa, "revisar")),
          notInArray(schema.partidos.estado, ["aplazado", "cancelado"]),
          cuentaEnAgregados,
          equipoIds
            ? or(
                inArray(schema.partidos.equipoLocalId, equipoIds),
                inArray(schema.partidos.equipoVisitanteId, equipoIds),
              )
            : undefined,
        ),
      ),
    db
      .select({
        id: schema.equipos.id,
        nombre: schema.equipos.nombre,
        propio: schema.equipos.esPropio,
      })
      .from(schema.equipos)
      .where(
        equipoIds
          ? inArray(schema.equipos.id, equipoIds)
          : or(
              inArray(schema.equipos.id, inscritos),
              inArray(schema.equipos.id, locales),
              inArray(schema.equipos.id, visitantes),
            ),
      )
      .orderBy(schema.equipos.nombre),
  ]);
  const ciclo = competicion?.ciclo ?? 5;
  const eventos: EventoLiga[] = filas;
  const contexto = contextoDisciplina(jugados);
  const sinLeer = jugados.filter(
    (p) => p.cobertura === "revisar" || p.cobertura === "solo_marcador",
  ).length;
  const propios = new Set(equiposCompeticion.filter((e) => e.propio).map((e) => e.id));
  const equipos = equiposCompeticion.map(({ id, nombre }) => ({ id, nombre }));
  const plantilla =
    apodos && propios.size && competicion
      ? await db
          .select({
            id: schema.jugadores.id,
            nombre: schema.jugadores.nombre,
            apodo: schema.jugadores.apodo,
          })
          .from(schema.jugadores)
          .innerJoin(
            schema.jugadoresTemporada,
            eq(schema.jugadoresTemporada.jugadorId, schema.jugadores.id),
          )
          .where(
            and(
              eq(schema.jugadoresTemporada.temporadaId, competicion.temporada),
              eq(schema.jugadoresTemporada.categoria, competicion.categoria),
            ),
          )
      : [];
  const verNombre = <T extends { persona: string; equipoId: string }>(fila: T): T =>
    plantilla.length && propios.has(fila.equipoId)
      ? { ...fila, persona: nombreDelClub(fila.persona, plantilla) }
      : fila;

  return {
    ciclo,
    goleadores: goleadores(eventos).map(verNombre),
    disciplina: disciplina(eventos, ciclo, contexto).map(verNombre),
    partidosJugados: jugados.length,
    partidosCargados: contexto.leidos.size,
    partidosSinLeer: sinLeer,
    jornadasPorTraer: [
      ...new Set(jugados.filter((p) => !contexto.leidos.has(p.id)).map((p) => p.jornada)),
    ].sort((a, b) => b - a),
    propios: [...propios],
    equipos,
    equiposPendientes: [...contexto.pendientes],
  };
}

/** Solo quien tiene algo que contar (apercibido, sancionado o expulsado) en una competición. */
export async function avisosDeLiga(competicionId: string): Promise<Disciplina[]> {
  return (await pantallaLiga(competicionId, { apodos: false })).disciplina.filter(
    (d) => d.situacion !== null,
  );
}

/**
 * Sanciones y apercibidos del Santiso para un partido por jugar, sobre su plantilla. Un partido
 * ya jugado no tiene avisos: la situación de la liga es de cara al siguiente.
 */
export async function avisosDelPartido(
  partidoId: string,
  plantilla: readonly JugadorPlantilla[],
): Promise<{ avisos: AvisoJugador[]; pendiente: boolean }> {
  const { db } = await obtenerDb();
  const local = aliasedTable(schema.equipos, "local");
  const [partido] = await db
    .select({
      competicionId: schema.jornadas.competicionId,
      golesLocal: schema.partidos.golesLocal,
      localId: schema.partidos.equipoLocalId,
      visitanteId: schema.partidos.equipoVisitanteId,
      localPropio: local.esPropio,
    })
    .from(schema.partidos)
    .innerJoin(schema.jornadas, eq(schema.jornadas.id, schema.partidos.jornadaId))
    .innerJoin(local, eq(local.id, schema.partidos.equipoLocalId))
    .where(eq(schema.partidos.id, partidoId));
  if (!partido || partido.golesLocal !== null) return { avisos: [], pendiente: false };
  const propio = partido.localPropio ? partido.localId : partido.visitanteId;
  const liga = await pantallaLiga(partido.competicionId, { apodos: false });
  return {
    avisos: avisosDePlantilla(liga.disciplina, propio, plantilla),
    pendiente: liga.equiposPendientes.includes(propio),
  };
}
