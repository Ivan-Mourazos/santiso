import "server-only";
import { schema } from "@santiso/db";
import { aliasedTable, and, asc, eq, inArray, or, sql } from "drizzle-orm";
import { cierreHecho, momentoLocal, sigueEnMesa } from "@/lib/jornada/vestiario";
import { hoyLocal } from "@/lib/jornada/semana";
import { cartelesDePartidos } from "@/lib/server/carteles/guardados";
import { urlMedia } from "@/lib/media";
import { grupoDeEnlace, urlActaWeb } from "@/lib/rfgf/enlace";
import { obtenerDb } from "@/lib/server/db";
import {
  cuentaEnAgregados,
  estadoFederativoPartido,
  type CoberturaActa,
} from "../rfgf/estado-partido";
import { motivoProvisional } from "./resultado-provisional";
import { competicionFederada } from "./competicion-federada";
import { rotuloInterrupcion, type RotuloInterrupcion } from "@/lib/jornada/interrupcion";

type TipoEvento = schema.TipoEventoLiga;

export interface EquipoDePartido {
  id: string;
  nombre: string;
  escudoUrl: string | null;
  propio: boolean;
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
  /** Goles y tarjetas del acta de la federación, en orden de minuto. Vacío si no hay acta. */
  eventos: { tipo: TipoEvento; persona: string; minuto: string; lado: "local" | "visitante" }[];
  /** La página del partido en futgal.es, si ya se leyó su acta. */
  enlaceActa: string | null;
  /** Ya tiene acta guardada en el Studio (convocados y eventos del Santiso). */
  conActa: boolean;
}

export interface PartidosDeLiga {
  competicion: { id: string; nombre: string; categoria: string; enlazada: boolean };
  /** Todas las jornadas, con su primera fecha para el selector. */
  jornadas: { numero: number; fecha: string | null }[];
  /** La que toca ahora: la del partido del Santiso que está en la mesa. */
  actual: number | null;
  /** La que se enseña. */
  numero: number | null;
  partidos: PartidoDeLiga[];
}

/** Minuto del acta («45+2») como número para ordenar; sin minuto, al final. */
const minutoOrden = (minuto: string) => {
  const [base = "", extra = "0"] = minuto.split("+");
  const n = Number(base);
  return Number.isFinite(n) && base ? n + Number(extra) / 100 : 999;
};

/**
 * La jornada que toca: el día de un partido del Santiso, la de ese partido (aunque ya se haya
 * jugado, para cerrarlo), que sigue mandando hasta dos días más si le faltan sus carteles; si no,
 * la del próximo partido del Santiso; si no queda ninguno, la última jugada. Igual que la mesa de
 * la jornada (`partidoEnMesa`).
 */
export function jornadaActual(
  propios: readonly { jornada: number; fecha: string | null; jugado: boolean; cerrado?: boolean }[],
  ahora: string,
): number | null {
  const hoy = ahora.slice(0, 10);
  const deHoy = propios.find((p) => p.fecha?.slice(0, 10) === hoy);
  if (deHoy) return deHoy.jornada;
  const proximo = propios
    .filter((p) => !p.jugado && (p.fecha ?? "9999") >= hoy)
    .sort((a, b) => (a.fecha ?? "9999").localeCompare(b.fecha ?? "9999"))[0];
  const ultimo = ultimoJugado(propios);
  if (ultimo && sigueEnMesa(ultimo.fecha, proximo?.fecha, ahora, ultimo.cerrado ?? false))
    return ultimo.jornada;
  if (proximo) return proximo.jornada;
  return propios.filter((p) => p.jugado).sort((a, b) => b.jornada - a.jornada)[0]?.jornada ?? null;
}

/** El último partido jugado, por fecha. */
function ultimoJugado<T extends { fecha: string | null; jugado: boolean }>(propios: readonly T[]) {
  return propios
    .filter((p) => p.jugado && p.fecha)
    .sort((a, b) => b.fecha!.localeCompare(a.fecha!))[0];
}

/** Todos los partidos de la competición con sus equipos, por jornada y fecha. */
async function filasDeCompeticion(competicionId: string, equipoId?: string) {
  const { db } = await obtenerDb();
  const local = aliasedTable(schema.equipos, "local");
  const visitante = aliasedTable(schema.equipos, "visitante");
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
      participaciones: sql<number>`(select count(*) from ${schema.partidoParticipaciones} where ${schema.partidoParticipaciones.partidoId} = ${schema.partidos.id})`,
    })
    .from(schema.partidos)
    .innerJoin(schema.jornadas, eq(schema.jornadas.id, schema.partidos.jornadaId))
    .innerJoin(local, eq(local.id, schema.partidos.equipoLocalId))
    .innerJoin(visitante, eq(visitante.id, schema.partidos.equipoVisitanteId))
    .leftJoin(schema.rfgfPartidos, eq(schema.rfgfPartidos.partidoId, schema.partidos.id))
    .leftJoin(schema.campos, eq(schema.campos.id, schema.partidos.campoId))
    .where(
      and(
        eq(schema.jornadas.competicionId, competicionId),
        equipoId ? or(eq(local.id, equipoId), eq(visitante.id, equipoId)) : undefined,
      ),
    )
    .orderBy(asc(schema.jornadas.numero), asc(schema.partidos.fecha));
}

/** Dónde está un partido: su competición, categoría y número de jornada. `null` si no existe. */
export async function ubicacionDePartido(
  partidoId: string,
): Promise<{ competicionId: string; temporadaId: string; categoria: string; numero: number } | null> {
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

/**
 * Los partidos de una jornada de la competición, con los goles y tarjetas que se leyeron de su
 * acta. Sin número, la jornada que toca ahora. Solo lee.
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
      enlace: schema.rfgfCompeticiones.enlace,
    })
    .from(schema.competiciones)
    .leftJoin(
      schema.rfgfCompeticiones,
      eq(schema.rfgfCompeticiones.competicionId, schema.competiciones.id),
    )
    .where(eq(schema.competiciones.id, competicionId));
  if (!competicion) return null;

  const filas = await filasDeCompeticion(competicionId);

  const numeros = await db
    .select({ numero: schema.jornadas.numero })
    .from(schema.jornadas)
    .where(eq(schema.jornadas.competicionId, competicionId))
    .orderBy(asc(schema.jornadas.numero));
  const jornadas = numeros.map(({ numero: n }) => ({
    numero: n,
    fecha:
      filas
        .filter((f) => f.jornada === n && f.fecha)
        .map((f) => f.fecha!)
        .sort()[0] ?? null,
  }));
  const propios = filas
    .filter((f) => f.localPropio || f.visitantePropio)
    .map((f) => ({
      id: f.id,
      jornada: f.jornada,
      fecha: f.fecha,
      jugado: f.golesLocal !== null || f.estado === "finalizado",
      cerrado: false,
    }));
  // Si el último jugado tiene ya sus carteles de después, deja de mandar.
  const ultimo = ultimoJugado(propios);
  if (ultimo) ultimo.cerrado = cierreHecho((await cartelesDePartidos([ultimo.id]))[ultimo.id] ?? {});
  const actual = jornadaActual(propios, ahora);
  const elegida =
    numero !== null && jornadas.some((j) => j.numero === numero)
      ? numero
      : (actual ?? jornadas[0]?.numero ?? null);
  const deLaJornada = filas.filter((f) => f.jornada === elegida);
  const ids = deLaJornada.map((f) => f.id);

  const eventos = ids.length
    ? await db
        .select({
          partidoId: schema.ligaEventos.partidoId,
          equipoId: schema.ligaEventos.equipoId,
          tipo: schema.ligaEventos.tipo,
          persona: schema.ligaEventos.persona,
          minuto: schema.ligaEventos.minuto,
        })
        .from(schema.ligaEventos)
        .where(inArray(schema.ligaEventos.partidoId, ids))
    : [];
  const idsLibreta = deLaJornada.filter((p) => p.origen === "libreta").map((p) => p.id);
  const golesLibreta = idsLibreta.length
    ? await db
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
    : [];
  const actas = ids.length
    ? await db
        .select({ partidoId: schema.rfgfActas.partidoId, codActa: schema.rfgfActas.codActa })
        .from(schema.rfgfActas)
        .where(inArray(schema.rfgfActas.partidoId, ids))
    : [];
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
        eventos: eventos
          .filter((e) => e.partidoId === f.id)
          .sort((a, b) => minutoOrden(a.minuto) - minutoOrden(b.minuto))
          .map((e) => ({
            tipo: e.tipo,
            persona: e.persona,
            minuto: e.minuto,
            // Un gol en propia lleva el equipo de quien lo marcó: suma al otro lado.
            lado: (e.equipoId === f.localId) !== (e.tipo === "gol_propia") ? "local" : "visitante",
          })),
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
  const filas = await filasDeCompeticion(competicionId, equipoId);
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
