import "server-only";
import { schema } from "@santiso/db";
import { desc, eq, type SQLWrapper } from "drizzle-orm";
import type { Multa } from "@/lib/multas/modelo";
import { obtenerDb } from "./db";
import { nombreJugadorMultas } from "./personas-multas";

type Db = Pick<Awaited<ReturnType<typeof obtenerDb>>["db"], "select">;

const esTemporadaActiva = eq(schema.temporadas.activa, true);

function consultarTemporadaActiva(db: Db) {
  return db
    .select({ id: schema.temporadas.id, nombre: schema.temporadas.nombre })
    .from(schema.temporadas)
    .where(esTemporadaActiva)
    .limit(1);
}

export async function temporadaActivaMultas(db: Db) {
  const [temporada] = await consultarTemporadaActiva(db);
  return temporada ?? null;
}

function consultarMultas(db: Db, temporadaId: string | SQLWrapper) {
  return db
    .select({
      id: schema.multas.id,
      jugadorId: schema.multas.jugadorId,
      staffId: schema.multas.staffId,
      apodo: schema.jugadores.apodo,
      nombreJugador: schema.jugadores.nombre,
      staff: schema.staff.nombre,
      concepto: schema.multas.concepto,
      importeCentimos: schema.multas.importeCentimos,
      fecha: schema.multas.fecha,
      nota: schema.multas.nota,
      entrenamientoId: schema.asistencias.entrenamientoId,
      actualizadoEn: schema.multas.actualizadoEn,
      pagadaEn: schema.multas.pagadaEn,
    })
    .from(schema.multas)
    .leftJoin(schema.asistencias, eq(schema.asistencias.multaId, schema.multas.id))
    .leftJoin(schema.jugadores, eq(schema.jugadores.id, schema.multas.jugadorId))
    .leftJoin(schema.staff, eq(schema.staff.id, schema.multas.staffId))
    .where(eq(schema.multas.temporadaId, temporadaId))
    .orderBy(desc(schema.multas.fecha), desc(schema.multas.creadoEn));
}

function presentarMultas(filas: Awaited<ReturnType<typeof consultarMultas>>): Multa[] {
  return filas.map(({ apodo, nombreJugador, jugadorId, staff, staffId, ...multa }) => ({
    ...multa,
    persona:
      nombreJugador === null
        ? (staff ?? "—")
        : nombreJugadorMultas({ apodo, nombre: nombreJugador }),
    personaClave: jugadorId ? `jugador:${jugadorId}` : `staff:${staffId}`,
  }));
}

export async function multasDe(db: Db, temporadaId: string): Promise<Multa[]> {
  return presentarMultas(await consultarMultas(db, temporadaId));
}

export function gastosDe(db: Db, temporadaId: string | SQLWrapper) {
  return db
    .select()
    .from(schema.boteGastos)
    .where(eq(schema.boteGastos.temporadaId, temporadaId))
    .orderBy(
      desc(schema.boteGastos.fecha),
      desc(schema.boteGastos.creadoEn),
      desc(schema.boteGastos.id),
    );
}

/** Lectura del PDF, independiente de la inicialización del catálogo de la pantalla. */
export async function leerInformeMultas(incluirBote: boolean) {
  const { db } = await obtenerDb();
  const idActivo = db
    .select({ id: schema.temporadas.id })
    .from(schema.temporadas)
    .where(esTemporadaActiva)
    .limit(1);
  const lecturas = [consultarTemporadaActiva(db), consultarMultas(db, idActivo)] as const;
  // Un solo lote de SELECT conserva la misma versión de la temporada y del bote durante la lectura.
  const [temporadas, filas, gastos = []] = incluirBote
    ? await db.batch([...lecturas, gastosDe(db, idActivo)])
    : await db.batch([...lecturas]);
  return { temporada: temporadas[0] ?? null, multas: presentarMultas(filas), gastos };
}
