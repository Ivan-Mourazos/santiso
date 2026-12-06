import "server-only";
import { schema, type Db } from "@santiso/db";
import { inArray } from "drizzle-orm";
import { obtenerDb } from "../db";
import { activa, marcaBaja } from "@/lib/bajas/modelo";
/** Las pantallas de equipo solo necesitan disponibilidad, nunca la nota de la ficha. */
export async function leerBajasDePlantilla(db: Pick<Db, "select">, ids: string[]) {
  if (!ids.length) return [];
  const b = schema.bajas;
  return db
    .select({
      jugadorId: b.jugadorId,
      tipo: b.tipo,
      zona: b.zona,
      estado: b.estado,
      desde: b.desde,
      hasta: b.hasta,
      altaEn: b.altaEn,
    })
    .from(b)
    .where(inArray(b.jugadorId, ids));
}
export async function marcasDeBajas(ids: string[], fecha?: string) {
  if (!fecha || !ids.length) return {};
  const { db } = await obtenerDb();
  const filas = await leerBajasDePlantilla(db, ids);
  return Object.fromEntries(
    filas.filter((b) => activa(b, fecha)).map((b) => [b.jugadorId, marcaBaja(b)]),
  );
}
