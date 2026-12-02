import "server-only";
import { schema } from "@santiso/db";
import { aliasedTable, and, asc, eq, inArray, or, sql } from "drizzle-orm";
import { rotuloInterrupcion, type RotuloInterrupcion } from "@/lib/jornada/interrupcion";
import { hoyLocal } from "@/lib/jornada/semana";
import { directoEnCurso, momentoLocal, sigueEnMesa, trasPartido } from "@/lib/jornada/vestiario";
import { jugadorSeguro, type JugadorPlantilla } from "@/lib/actas/enlazar";
import { urlMedia } from "@/lib/media";
import { grupoDeEnlace, urlActaWeb } from "@/lib/rfgf/enlace";
import { obtenerDb } from "@/lib/server/db";
import {
  cuentaEnAgregados,
  estadoFederativoPartido,
  type CoberturaActa,
} from "../rfgf/estado-partido";
import { competicionFederada } from "./competicion-federada";
import { pantallaLiga } from "./liga";
import { motivoProvisional } from "./resultado-provisional";

type TipoEvento = schema.TipoEventoLiga;

export interface EquipoDePartido {
  id: string;
  nombre: string;
  escudoUrl: string | null;
  propio: boolean;
}

export interface JugadorAlineacionLiga {
  jugadorId?: string;
  dorsal: number | null;
  persona: string;
  titular: boolean;
}

export interface PartidoDeLiga {
  id: string;
  fecha: string | null;
  estado: string;
  federacion: boolean;
  local: EquipoDePartido;
  visitante: EquipoDePartido;
  golesLocal: number | null;
  golesVisitante: number | null;
  cobertura: CoberturaActa;
  origen: "federacion" | "manual" | "libreta" | null;
  marcadorLibreta: [number, number] | null;
  horaPendiente: boolean;
  campoPendiente: boolean;
  motivoProvisional: "sin_acta_oficial" | null;
  campo: string | null;
  arbitro: string | null;
  /** Goles y tarjetas del acta (o del partido en amistosos), en orden de minuto. */
  eventos: {
    tipo: TipoEvento;
    persona: string;
    minuto: string;
    lado: "local" | "visitante";
    tecnico?: boolean;
    jugadorId?: string;
  }[];
  bajasPrevias?: {
    pendientes: boolean;
    avisos: { equipo: string; persona: string; motivo: string; id: string }[];
  };
  alineaciones?: {
    local: JugadorAlineacionLiga[];
    visitante: JugadorAlineacionLiga[];
  } | null;
  /** La página del partido en futgal.es, si ya se leyó su acta. */
  enlaceActa: string | null;
  /** Ya tiene acta guardada en el Studio (convocados y eventos del Santiso). */
  conActa: boolean;
}

export interface PartidosDeLiga {
  competicion: { id: string; nombre: string; categoria: string; enlazada: boolean };
  /** Todas las jornadas, con su primera fecha para el selector. */
  jornadas: { numero: number; fecha: string | null }[];
  /** La que toca ahora: la del partido del Santiso que está en portada. */
  actual: number | null;
  /** La que se enseña. */
  numero: number | null;
  partidos: PartidoDeLiga[];
}

/** Minuto del acta («45+2») como número para ordenar; sin minuto, al final. */
const minutoOrden = (minuto: string) => {
  const [base = "", extra = "0"] = minuto.split("+");
  const n = Number(base);
  return Number.isFinite(n) && base !== "" ? n + Number(extra) / 100 : 999;
};

/**
 * La jornada que toca ahora en Liga: comparte criterio deportivo con Inicio (`sigueEnMesa`), sin
 * depender de los carteles guardados ni dejar que un aplazado antiguo desplace al próximo partido.
 */
export function jornadaActual(
  propios: readonly {
    jornada: number;
    fecha: string | null;
    jugado: boolean;
    interrumpido?: boolean;
    enCurso?: boolean;
  }[],
  ahora: string,
): number | null {
  const hoy = ahora.slice(0, 10);
  const activos = propios.filter((p) => !p.interrumpido);
  const enCurso = activos.find((p) => p.enCurso);
  if (enCurso) return enCurso.jornada;

  const proximo = activos
    .filter((p) => !p.jugado && (!p.fecha || p.fecha.slice(0, 10) >= hoy))
    .sort(
      (a, b) => (a.fecha ?? "9999").localeCompare(b.fecha ?? "9999") || a.jornada - b.jornada,
    )[0];
  const ultimo = activos
    .filter((p) => p.jugado && p.fecha)
    .sort((a, b) => b.fecha!.localeCompare(a.fecha!) || b.jornada - a.jornada)[0];

  if (ultimo && sigueEnMesa(ultimo.fecha, proximo?.fecha, ahora)) return ultimo.jornada;
  if (proximo) return proximo.jornada;
  return (
    ultimo?.jornada ??
    activos.filter((p) => p.jugado).sort((a, b) => b.jornada - a.jornada)[0]?.jornada ??
    null
  );
}

/** Partidos filtrados en SQL por jornada o por equipo antes de calcular subconsultas ni enriquecer. */
async function filasFiltradas(
  filtro:
    | { jornadaId: string; conParticipaciones: true }
    | { competicionId: string; equipoId: string; conParticipaciones?: false },
) {
  const { db } = await obtenerDb();
  const local = aliasedTable(schema.equipos, "local");
  const visitante = aliasedTable(schema.equipos, "visitante");
  const condicion =
    "jornadaId" in filtro
      ? eq(schema.partidos.jornadaId, filtro.jornadaId)
      : and(
          eq(schema.jornadas.competicionId, filtro.competicionId),
          or(
            eq(schema.partidos.equipoLocalId, filtro.equipoId),
            eq(schema.partidos.equipoVisitanteId, filtro.equipoId),
          ),
        );

  return db
    .select({
      id: schema.partidos.id,
      jornada: schema.jornadas.numero,
      fecha: schema.partidos.fecha,
      ...estadoFederativoPartido,
      federacion: competicionFederada,
      golesLocal: schema.partidos.golesLocal,
      golesVisitante: schema.partidos.golesVisitante,
      fechaOficial: schema.rfgfPartidos.fecha,
      campoOficial: schema.rfgfPartidos.campo,
      motivoProvisional,
      campo: schema.campos.nombre,
      arbitro: schema.partidos.arbitro,
      localId: local.id,
      localNombre: local.nombre,
      localEscudo: local.escudo,
      localPropio: local.esPropio,
      visitanteId: visitante.id,
      visitanteNombre: visitante.nombre,
      visitanteEscudo: visitante.escudo,
      visitantePropio: visitante.esPropio,
      participaciones: filtro.conParticipaciones
        ? sql<number>`(select count(*) from ${schema.partidoParticipaciones} where ${schema.partidoParticipaciones.partidoId} = ${schema.partidos.id})`
        : sql<number>`0`,
    })
    .from(schema.partidos)
    .innerJoin(schema.jornadas, eq(schema.jornadas.id, schema.partidos.jornadaId))
    .innerJoin(local, eq(local.id, schema.partidos.equipoLocalId))
    .innerJoin(visitante, eq(visitante.id, schema.partidos.equipoVisitanteId))
    .leftJoin(schema.rfgfPartidos, eq(schema.rfgfPartidos.partidoId, schema.partidos.id))
    .leftJoin(schema.campos, eq(schema.campos.id, schema.partidos.campoId))
    .where(condicion)
    .orderBy(asc(schema.jornadas.numero), asc(schema.partidos.fecha));
}

/** Dónde está un partido: su competición, categoría y número de jornada. `null` si no existe. */
export async function ubicacionDePartido(partidoId: string): Promise<{
  competicionId: string;
  temporadaId: string;
  categoria: string;
  numero: number;
} | null> {
  const { db } = await obtenerDb();
  const [fila] = await db
    .select({
      competicionId: schema.competiciones.id,
      temporadaId: schema.competiciones.temporadaId,
      categoria: schema.competiciones.categoria,
      numero: schema.jornadas.numero,
    })
    .from(schema.partidos)
    .innerJoin(schema.jornadas, eq(schema.jornadas.id, schema.partidos.jornadaId))
    .innerJoin(schema.competiciones, eq(schema.competiciones.id, schema.jornadas.competicionId))
    .where(eq(schema.partidos.id, partidoId));
  return fila ?? null;
}

const escudo = (clave: string | null) => (clave ? urlMedia(clave) : null);

function nombreCortoJugador(nombre: string | null, apodo: string | null) {
  if (apodo?.trim()) return apodo.trim();
  const partes = (nombre ?? "").trim().split(/\s+/);
  return partes.length > 1 ? `${partes[0]} ${partes[1]}` : (nombre ?? "");
}

/**
 * Los partidos de una jornada de la competición, filtrando en SQL por la jornada elegida antes de
 * enriquecer sus eventos, actas y alineaciones. Sin número, abre la jornada actual. Solo lee.
 */
export async function partidosDeLiga(
  competicionId: string,
  numero: number | null,
  ahora = momentoLocal(),
): Promise<PartidosDeLiga | null> {
  const { db } = await obtenerDb();
  const [competicion] = await db
    .select({
      id: schema.competiciones.id,
      nombre: schema.competiciones.nombre,
      categoria: schema.competiciones.categoria,
      temporadaId: schema.competiciones.temporadaId,
      enlace: schema.rfgfCompeticiones.enlace,
    })
    .from(schema.competiciones)
    .leftJoin(
      schema.rfgfCompeticiones,
      eq(schema.rfgfCompeticiones.competicionId, schema.competiciones.id),
    )
    .where(eq(schema.competiciones.id, competicionId));
  if (!competicion) return null;

  const localPropioAlias = aliasedTable(schema.equipos, "local_propio");
  const visitantePropioAlias = aliasedTable(schema.equipos, "visitante_propio");

  const [jornadasConId, propiosFilas] = await Promise.all([
    db
      .select({
        id: schema.jornadas.id,
        numero: schema.jornadas.numero,
        fecha: sql<string | null>`min(${schema.partidos.fecha})`,
      })
      .from(schema.jornadas)
      .leftJoin(schema.partidos, eq(schema.partidos.jornadaId, schema.jornadas.id))
      .where(eq(schema.jornadas.competicionId, competicionId))
      .groupBy(schema.jornadas.id, schema.jornadas.numero)
      .orderBy(asc(schema.jornadas.numero)),
    db
      .select({
        jornada: schema.jornadas.numero,
        fecha: schema.partidos.fecha,
        estado: schema.partidos.estado,
        golesLocal: schema.partidos.golesLocal,
        golesVisitante: schema.partidos.golesVisitante,
        directoEstado: schema.partidoDirecto.estado,
      })
      .from(schema.partidos)
      .innerJoin(schema.jornadas, eq(schema.jornadas.id, schema.partidos.jornadaId))
      .innerJoin(localPropioAlias, eq(localPropioAlias.id, schema.partidos.equipoLocalId))
      .innerJoin(
        visitantePropioAlias,
        eq(visitantePropioAlias.id, schema.partidos.equipoVisitanteId),
      )
      .leftJoin(schema.partidoDirecto, eq(schema.partidoDirecto.partidoId, schema.partidos.id))
      .where(
        and(
          eq(schema.jornadas.competicionId, competicionId),
          or(eq(localPropioAlias.esPropio, true), eq(visitantePropioAlias.esPropio, true)),
        ),
      ),
  ]);

  const jornadas = jornadasConId.map(({ numero: n, fecha }) => ({ numero: n, fecha }));
  const enlazada = Boolean(competicion.enlace && grupoDeEnlace(competicion.enlace));
  const propios = propiosFilas.map((f) => {
    const interrumpido = Boolean(rotuloInterrupcion(f.estado, enlazada));
    const comparable = {
      estado: f.estado,
      fecha: f.fecha,
      golesSantiso: f.golesLocal,
      golesRival: f.golesVisitante,
      directoEstado: f.directoEstado,
    };
    return {
      jornada: f.jornada,
      fecha: f.fecha,
      interrumpido,
      enCurso: directoEnCurso(comparable, ahora),
      jugado: !interrumpido && trasPartido(comparable, ahora),
    };
  });

  const actual = jornadaActual(propios, ahora);
  const elegida =
    numero !== null && jornadas.some((j) => j.numero === numero)
      ? numero
      : (actual ?? jornadas[0]?.numero ?? null);
  const jornadaElegida = jornadasConId.find((j) => j.numero === elegida) ?? null;

  const deLaJornada = jornadaElegida
    ? await filasFiltradas({ jornadaId: jornadaElegida.id, conParticipaciones: true })
    : [];
  const ids = deLaJornada.map((f) => f.id);
  const idsLibreta = deLaJornada.filter((p) => p.origen === "libreta").map((p) => p.id);

  const previas =
    enlazada && competicion.categoria === "Senior"
      ? deLaJornada.filter(
          (p) =>
            (p.localPropio || p.visitantePropio) &&
            p.estado === "programado" &&
            p.golesLocal === null &&
            !trasPartido(
              { estado: p.estado, fecha: p.fecha, golesSantiso: null, golesRival: null },
              ahora,
            ),
        )
      : [];
  const equiposDePrevia = [...new Set(previas.flatMap((p) => [p.localId, p.visitanteId]))];

  const [
    eventos,
    golesLibreta,
    actas,
    alineacionesLiga,
    eventosPropios,
    participaciones,
    plantilla,
    disciplinaPrevia,
  ] = await Promise.all([
    ids.length
      ? db
          .select({
            partidoId: schema.ligaEventos.partidoId,
            equipoId: schema.ligaEventos.equipoId,
            tipo: schema.ligaEventos.tipo,
            persona: schema.ligaEventos.persona,
            minuto: schema.ligaEventos.minuto,
            tecnico: schema.ligaEventos.tecnico,
          })
          .from(schema.ligaEventos)
          .where(inArray(schema.ligaEventos.partidoId, ids))
      : Promise.resolve([]),
    idsLibreta.length
      ? db
          .select({
            partidoId: schema.partidoDirectoEventos.partidoId,
            lado: schema.partidoDirectoEventos.lado,
            propia: schema.partidoDirectoEventos.propia,
          })
          .from(schema.partidoDirectoEventos)
          .where(
            and(
              inArray(schema.partidoDirectoEventos.partidoId, idsLibreta),
              eq(schema.partidoDirectoEventos.tipo, "gol"),
            ),
          )
      : Promise.resolve([]),
    ids.length
      ? db
          .select({ partidoId: schema.rfgfActas.partidoId, codActa: schema.rfgfActas.codActa })
          .from(schema.rfgfActas)
          .where(inArray(schema.rfgfActas.partidoId, ids))
      : Promise.resolve([]),
    ids.length
      ? db
          .select({
            partidoId: schema.ligaAlineaciones.partidoId,
            equipoId: schema.ligaAlineaciones.equipoId,
            persona: schema.ligaAlineaciones.persona,
            dorsal: schema.ligaAlineaciones.dorsal,
            titular: schema.ligaAlineaciones.titular,
          })
          .from(schema.ligaAlineaciones)
          .where(inArray(schema.ligaAlineaciones.partidoId, ids))
          .orderBy(asc(schema.ligaAlineaciones.dorsal), asc(schema.ligaAlineaciones.persona))
      : Promise.resolve([]),
    !enlazada && ids.length
      ? db
          .select({
            partidoId: schema.partidoEventos.partidoId,
            tipo: schema.partidoEventos.tipo,
            lado: schema.partidoEventos.lado,
            propia: schema.partidoEventos.propia,
            minuto: schema.partidoEventos.minuto,
            nombreRival: schema.partidoEventos.nombreRival,
            jugadorId: schema.jugadores.id,
            jugadorNombre: schema.jugadores.nombre,
            jugadorApodo: schema.jugadores.apodo,
          })
          .from(schema.partidoEventos)
          .leftJoin(schema.jugadores, eq(schema.jugadores.id, schema.partidoEventos.jugadorId))
          .where(inArray(schema.partidoEventos.partidoId, ids))
          .orderBy(asc(schema.partidoEventos.minuto))
      : Promise.resolve([]),
    !enlazada && ids.length
      ? db
          .select({
            partidoId: schema.partidoParticipaciones.partidoId,
            dorsal: sql<null>`null`,
            titular: schema.partidoParticipaciones.titular,
            jugadorId: schema.jugadores.id,
            persona: schema.jugadores.nombre,
            apodo: schema.jugadores.apodo,
          })
          .from(schema.partidoParticipaciones)
          .innerJoin(
            schema.jugadores,
            eq(schema.jugadores.id, schema.partidoParticipaciones.jugadorId),
          )
          .where(inArray(schema.partidoParticipaciones.partidoId, ids))
          .orderBy(asc(schema.jugadores.nombre))
      : Promise.resolve([]),
    deLaJornada.some((p) => p.localPropio || p.visitantePropio)
      ? db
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
              eq(schema.jugadoresTemporada.temporadaId, competicion.temporadaId),
              eq(schema.jugadoresTemporada.categoria, competicion.categoria),
            ),
          )
      : Promise.resolve([]),
    equiposDePrevia.length
      ? pantallaLiga(competicionId, { equipoIds: equiposDePrevia })
      : Promise.resolve(null),
  ]);

  const grupo = competicion.enlace ? grupoDeEnlace(competicion.enlace) : null;

  return {
    competicion: {
      id: competicion.id,
      nombre: competicion.nombre,
      categoria: competicion.categoria,
      enlazada: grupo !== null,
    },
    jornadas,
    actual,
    numero: elegida,
    partidos: deLaJornada.map((f) => {
      const libreta = golesLibreta.filter((g) => g.partidoId === f.id);
      const golesLocales = libreta.filter(
        (g) => ((g.lado === "propio") !== g.propia) === f.localPropio,
      ).length;
      const acta = actas.find((a) => a.partidoId === f.id);
      const identificar = (persona: string, equipoId: string): JugadorPlantilla | null =>
        (equipoId === f.localId ? f.localPropio : f.visitantePropio)
          ? (jugadorSeguro(persona, plantilla) ?? null)
          : null;
      const eventosLiga = eventos
        .filter((e) => e.partidoId === f.id)
        .sort((a, b) => minutoOrden(a.minuto) - minutoOrden(b.minuto))
        .map((e): PartidoDeLiga["eventos"][number] => {
          const jugador = e.tecnico ? null : identificar(e.persona, e.equipoId);
          return {
            tipo: e.tipo,
            persona: jugador
              ? nombreCortoJugador(jugador.nombre, jugador.apodo ?? null)
              : e.persona,
            jugadorId: jugador?.id,
            minuto: e.minuto,
            tecnico: e.tecnico || undefined,
            // En propia, el marcador suma al otro lado.
            lado: (e.equipoId === f.localId) !== (e.tipo === "gol_propia") ? "local" : "visitante",
          };
        });

      const eventosAmistoso: PartidoDeLiga["eventos"] =
        eventosLiga.length === 0 && !enlazada
          ? eventosPropios
              .filter((e) => e.partidoId === f.id && e.tipo !== "cambio")
              .map((e) => {
                const esLocal = (e.lado === "propio") === f.localPropio;
                const tipo: TipoEvento =
                  e.tipo === "gol"
                    ? e.propia
                      ? "gol_propia"
                      : "gol"
                    : e.tipo === "tarjeta_amarilla"
                      ? "amarilla"
                      : "roja";
                const persona = e.jugadorNombre
                  ? nombreCortoJugador(e.jugadorNombre, e.jugadorApodo)
                  : (e.nombreRival ?? "");
                return {
                  tipo,
                  persona,
                  jugadorId: e.lado === "propio" ? (e.jugadorId ?? undefined) : undefined,
                  minuto: e.minuto === null ? "" : String(e.minuto),
                  lado: esLocal ? "local" : "visitante",
                };
              })
          : [];

      const alineacion = (equipoId: string, propio: boolean): JugadorAlineacionLiga[] => {
        const oficial = alineacionesLiga.filter(
          (a) => a.partidoId === f.id && a.equipoId === equipoId,
        );
        if (oficial.length || enlazada || !propio) {
          return oficial.map(({ dorsal, persona, titular }) => {
            const jugador = identificar(persona, equipoId);
            return {
              dorsal,
              persona: jugador
                ? nombreCortoJugador(jugador.nombre, jugador.apodo ?? null)
                : persona,
              titular,
              jugadorId: jugador?.id,
            };
          });
        }
        return participaciones
          .filter((a) => a.partidoId === f.id)
          .map((a) => ({
            dorsal: a.dorsal,
            persona: nombreCortoJugador(a.persona, a.apodo),
            titular: a.titular,
            jugadorId: a.jugadorId,
          }));
      };
      const aliLocal = alineacion(f.localId, f.localPropio);
      const aliVisitante = alineacion(f.visitanteId, f.visitantePropio);

      const equiposCruce = [f.localId, f.visitanteId];
      const bajasPrevias =
        disciplinaPrevia && previas.includes(f)
          ? {
              pendientes: equiposCruce.some((id) =>
                disciplinaPrevia.equiposPendientes.includes(id),
              ),
              avisos: disciplinaPrevia.disciplina
                .filter(
                  (d) =>
                    equiposCruce.includes(d.equipoId) &&
                    (d.situacion === "sancionado" || d.situacion === "expulsado"),
                )
                .map(({ equipo, equipoId, persona, personaClave, motivo }) => ({
                  equipo,
                  persona,
                  motivo,
                  id: `${equipoId}:${personaClave}`,
                })),
            }
          : undefined;

      return {
        id: f.id,
        fecha: f.fecha,
        estado: f.estado,
        federacion: f.federacion,
        local: {
          id: f.localId,
          nombre: f.localNombre,
          escudoUrl: escudo(f.localEscudo),
          propio: f.localPropio,
        },
        visitante: {
          id: f.visitanteId,
          nombre: f.visitanteNombre,
          escudoUrl: escudo(f.visitanteEscudo),
          propio: f.visitantePropio,
        },
        golesLocal: f.golesLocal,
        golesVisitante: f.golesVisitante,
        cobertura: f.cobertura,
        origen: f.origen,
        marcadorLibreta:
          f.origen === "libreta" ? [golesLocales, libreta.length - golesLocales] : null,
        horaPendiente: f.federacion && f.estado === "programado" && !f.fechaOficial?.includes("T"),
        campoPendiente: f.federacion && f.estado === "programado" && !f.campoOficial,
        motivoProvisional: f.motivoProvisional,
        campo: f.campo,
        arbitro: f.arbitro,
        eventos: eventosLiga.length > 0 ? eventosLiga : eventosAmistoso,
        bajasPrevias,
        alineaciones:
          aliLocal.length > 0 || aliVisitante.length > 0
            ? { local: aliLocal, visitante: aliVisitante }
            : null,
        enlaceActa: acta && grupo ? urlActaWeb(grupo, acta.codActa) : null,
        conActa: Number(f.participaciones) > 0,
      };
    }),
  };
}

type CruceEquipo = {
  id: string;
  jornada: number;
  fecha: string | null;
  rival: string;
  casa: boolean;
};

export interface FichaEquipo {
  equipo: { id: string; nombre: string; escudoUrl: string | null; propio: boolean };
  /** Los jugados, del más reciente al más antiguo. */
  jugados: {
    id: string;
    jornada: number;
    fecha: string | null;
    rival: string;
    casa: boolean;
    goles: number;
    golesRival: number;
    motivoProvisional: "sin_acta_oficial" | null;
  }[];
  /** Los que quedan, por orden. */
  pendientes: CruceEquipo[];
  interrumpidos: (CruceEquipo & { rotulo: RotuloInterrupcion })[];
  /** Goleadores del equipo según las actas de la federación (sin goles en propia). */
  actasLeidas: number;
  actasPendientes: number;
  tarjetasTecnicos: { amarillas: number; rojas: number };
  goleadores: { personaClave: string; persona: string; goles: number }[];
  tarjetas: { amarillas: number; rojas: number };
}

/**
 * Si un partido sin resultado cuenta como «por jugar»: sin fecha, o de hoy en adelante. Uno ya
 * pasado sin resultado (aplazado o sin acta todavía) no es el próximo.
 */
export function porJugarDesde(fecha: string | null, hoy: string): boolean {
  return !fecha || fecha.slice(0, 10) >= hoy;
}

/** La ficha de un equipo en una competición: resultados, lo que le queda y sus goleadores. */
export async function fichaEquipo(
  competicionId: string,
  equipoId: string,
  hoy: string = hoyLocal(),
): Promise<FichaEquipo | null> {
  const filas = await filasFiltradas({ competicionId, equipoId });
  const una = filas[0];
  if (!una) return null;
  const casa = (f: (typeof filas)[number]) => f.localId === equipoId;
  const suyos = filas.map((f) => ({ ...f, rotulo: rotuloInterrupcion(f.estado, f.federacion) }));
  const jugado = (f: (typeof filas)[number]) => f.golesLocal !== null && f.golesVisitante !== null;
  const cruce = (f: (typeof filas)[number]): CruceEquipo => ({
    id: f.id,
    jornada: f.jornada,
    fecha: f.fecha,
    rival: casa(f) ? f.visitanteNombre : f.localNombre,
    casa: casa(f),
  });
  const { db } = await obtenerDb();
  const jugados = suyos.filter((f) => !f.rotulo && jugado(f));
  const leidos = jugados.filter((f) => f.cobertura === "leida" && f.estado === "finalizado");
  const sinMarcadorPorRevisar = suyos.filter(
    (f) => !f.rotulo && !jugado(f) && f.cobertura === "revisar",
  ).length;
  const eventos = jugados.length
    ? await db
        .select({
          tipo: schema.ligaEventos.tipo,
          persona: schema.ligaEventos.persona,
          personaClave: schema.ligaEventos.personaClave,
          tecnico: schema.ligaEventos.tecnico,
        })
        .from(schema.ligaEventos)
        .innerJoin(schema.partidos, eq(schema.partidos.id, schema.ligaEventos.partidoId))
        .innerJoin(schema.jornadas, eq(schema.jornadas.id, schema.partidos.jornadaId))
        .where(
          and(
            inArray(
              schema.partidos.id,
              jugados.map((f) => f.id),
            ),
            eq(schema.ligaEventos.equipoId, equipoId),
            cuentaEnAgregados,
          ),
        )
    : [];
  const goles = new Map<string, FichaEquipo["goleadores"][number]>();
  const tarjetas = { amarillas: 0, rojas: 0 };
  const tarjetasTecnicos = { amarillas: 0, rojas: 0 };
  for (const e of eventos) {
    if (e.tipo === "gol") {
      const fila = goles.get(e.personaClave);
      if (fila) fila.goles++;
      else
        goles.set(e.personaClave, { personaClave: e.personaClave, persona: e.persona, goles: 1 });
    } else {
      const balance = e.tecnico ? tarjetasTecnicos : tarjetas;
      if (e.tipo === "amarilla") balance.amarillas++;
      if (e.tipo === "roja" || e.tipo === "doble_amarilla") balance.rojas++;
    }
  }
  return {
    equipo: {
      id: equipoId,
      nombre: casa(una) ? una.localNombre : una.visitanteNombre,
      escudoUrl: escudo(casa(una) ? una.localEscudo : una.visitanteEscudo),
      propio: casa(una) ? una.localPropio : una.visitantePropio,
    },
    jugados: jugados
      .sort(
        (a, b) =>
          (b.fecha ?? "").localeCompare(a.fecha ?? "") ||
          b.jornada - a.jornada ||
          b.id.localeCompare(a.id),
      )
      .map((f) => ({
        ...cruce(f),
        goles: (casa(f) ? f.golesLocal : f.golesVisitante)!,
        golesRival: (casa(f) ? f.golesVisitante : f.golesLocal)!,
        motivoProvisional: f.motivoProvisional,
      })),
    pendientes: suyos
      .filter((f) => !f.rotulo && !jugado(f) && porJugarDesde(f.fecha, hoy))
      .sort(
        (a, b) =>
          (a.fecha ?? "9999").localeCompare(b.fecha ?? "9999") ||
          a.jornada - b.jornada ||
          a.id.localeCompare(b.id),
      )
      .map(cruce),
    interrumpidos: suyos.flatMap((f) => (f.rotulo ? [{ ...cruce(f), rotulo: f.rotulo }] : [])),
    goleadores: [...goles.values()].sort(
      (a, b) => b.goles - a.goles || a.persona.localeCompare(b.persona, "es"),
    ),
    actasLeidas: leidos.length,
    actasPendientes: jugados.length - leidos.length + sinMarcadorPorRevisar,
    tarjetas,
    tarjetasTecnicos,
  };
}
