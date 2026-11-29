import "server-only";
import { schema } from "@santiso/db";
import { desc, eq } from "drizzle-orm";
import type { Multa } from "@/lib/multas/modelo";
import { obtenerDb } from "./db";
import { nombreJugadorMultas } from "./personas-multas";

type Db = Pick<Awaited<ReturnType<typeof obtenerDb>>["db"], "select">;

export async function temporadaActivaMultas(db: Db) {
  const [temporada] = await db
    .select({ id: schema.temporadas.id, nombre: schema.temporadas.nombre })
    .from(schema.temporadas)
    .where(eq(schema.temporadas.activa, true));
  return temporada ?? null;
}

export async function multasDe(db: Db, temporadaId: string): Promise<Multa[]> {
  const filas = await db
    .select({
      id: schema.multas.id,
      jugadorId: schema.multas.jugadorId,
      staffId: schema.multas.staffId,
      jugador: { apodo: schema.jugadores.apodo, nombre: schema.jugadores.nombre },
      staff: schema.staff.nombre,
      concepto: schema.multas.concepto,
      importeCentimos: schema.multas.importeCentimos,
      fecha: schema.multas.fecha,
      nota: schema.multas.nota,
      pagadaEn: schema.multas.pagadaEn,
    })
    .from(schema.multas)
    .leftJoin(schema.jugadores, eq(schema.jugadores.id, schema.multas.jugadorId))
    .leftJoin(schema.staff, eq(schema.staff.id, schema.multas.staffId))
    .where(eq(schema.multas.temporadaId, temporadaId))
    .orderBy(desc(schema.multas.fecha), desc(schema.multas.creadoEn));
  return filas.map(({ jugador, jugadorId, staff, staffId, ...multa }) => ({
    ...multa,
    persona: jugador ? nombreJugadorMultas(jugador) : (staff ?? "—"),
    personaClave: jugadorId ? `jugador:${jugadorId}` : `staff:${staffId}`,
  }));
}

export function gastosDe(db: Db, temporadaId: string) {
  return db
    .select()
    .from(schema.boteGastos)
    .where(eq(schema.boteGastos.temporadaId, temporadaId));
}

/** Lectura del PDF, independiente de la inicialización del catálogo de la pantalla. */
export async function leerInformeMultas(incluirBote: boolean) {
  const { db } = await obtenerDb();
  return db.transaction(async (tx) => {
    const temporada = await temporadaActivaMultas(tx);
    if (!temporada) return { temporada, multas: [], gastos: [] };
    const multas = await multasDe(tx, temporada.id);
    const gastos = incluirBote ? await gastosDe(tx, temporada.id) : [];
    return { temporada, multas, gastos };
  }, { behavior: "deferred" });
}
