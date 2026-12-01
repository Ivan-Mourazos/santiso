import "server-only";
import { coberturaActa } from "../rfgf/estado-partido";
import { schema, type Db, type TransaccionDb } from "@santiso/db";
import { aliasedTable, and, eq, isNotNull } from "drizzle-orm";
import type { JugadorPlantilla } from "@/lib/actas/enlazar";
import { nombreDelClub } from "@/lib/liga/apodos";
import { avisosDePlantilla, type AvisoJugador } from "@/lib/liga/avisos";
import {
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
}

/**
 * Goleadores y tarjetas de toda una competición, a partir de las actas ya cargadas. Para
 * enseñar, los del club salen por su apodo; `apodos: false` deja el nombre de la federación,
 * que es con el que se reconoce luego al jugador en la plantilla.
 */
export async function pantallaLiga(
  competicionId: string,
  { apodos = true }: { apodos?: boolean } = {},
  lectura?: Db | TransaccionDb,
): Promise<PantallaLiga> {
  const db = lectura ?? (await obtenerDb()).db;
  const [competicion] = await db
    .select({ ciclo: schema.competiciones.amarillasCiclo })
    .from(schema.competiciones)
    .where(eq(schema.competiciones.id, competicionId));
  const ciclo = competicion?.ciclo ?? 5;

  const filas = await db
    .select({
      equipoId: schema.ligaEventos.equipoId,
      equipo: schema.equipos.nombre,
      propio: schema.equipos.esPropio,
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
    .where(eq(schema.jornadas.competicionId, competicionId));
  const eventos: EventoLiga[] = filas;

  // La última jornada jugada por cada equipo sale de los partidos, no de los eventos.
  const jugados = await db
    .select({
      jornada: schema.jornadas.numero,
      local: schema.partidos.equipoLocalId,
      visitante: schema.partidos.equipoVisitanteId,
      id: schema.partidos.id,
      golesLocal: schema.partidos.golesLocal,
      cobertura: coberturaActa,
    })
    .from(schema.partidos)
    .innerJoin(schema.jornadas, eq(schema.jornadas.id, schema.partidos.jornadaId))
    .where(
      and(eq(schema.jornadas.competicionId, competicionId), isNotNull(schema.partidos.golesLocal)),
    );
  const ultimaJornada = new Map<string, number>();
  for (const p of jugados) {
    for (const equipo of [p.local, p.visitante]) {
      ultimaJornada.set(equipo, Math.max(ultimaJornada.get(equipo) ?? 0, p.jornada));
    }
  }
  const sinLeer = jugados.filter(
    (p) => p.cobertura === "revisar" || p.cobertura === "solo_marcador",
  ).length;
  const cargados = jugados.filter((p) => p.cobertura === "leida").length;

  const propios = new Set(filas.filter((f) => f.propio).map((f) => f.equipoId));
  const plantilla =
    apodos && propios.size
      ? await db
          .select({
            id: schema.jugadores.id,
            nombre: schema.jugadores.nombre,
            apodo: schema.jugadores.apodo,
          })
          .from(schema.jugadores)
      : [];
  const verNombre = <T extends { persona: string; equipoId: string }>(fila: T): T =>
    plantilla.length && propios.has(fila.equipoId)
      ? { ...fila, persona: nombreDelClub(fila.persona, plantilla) }
      : fila;

  return {
    ciclo,
    goleadores: goleadores(eventos).map(verNombre),
    disciplina: disciplina(eventos, ciclo, ultimaJornada).map(verNombre),
    partidosJugados: jugados.length,
    partidosCargados: cargados,
    partidosSinLeer: sinLeer,
    jornadasPorTraer: [
      ...new Set(jugados.filter((p) => p.cobertura !== "leida").map((p) => p.jornada)),
    ].sort((a, b) => b - a),
    propios: [...propios],
  };
}

/** Solo quien tiene algo que contar (apercibido, sancionado o expulsado) en una competición. */
export async function avisosDeLiga(competicionId: string): Promise<Disciplina[]> {
  return (await pantallaLiga(competicionId, { apodos: false })).disciplina.filter((d) => d.situacion !== null);
}

/**
 * Sanciones y apercibidos del Santiso para un partido por jugar, sobre su plantilla. Un partido
 * ya jugado no tiene avisos: la situación de la liga es de cara al siguiente.
 */
export async function avisosDelPartido(
  partidoId: string,
  plantilla: readonly JugadorPlantilla[],
): Promise<AvisoJugador[]> {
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
  if (!partido || partido.golesLocal !== null) return [];
  const propio = partido.localPropio ? partido.localId : partido.visitanteId;
  return avisosDePlantilla(await avisosDeLiga(partido.competicionId), propio, plantilla);
}
