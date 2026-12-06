import "server-only";
import { schema, type Db } from "@santiso/db";
import { inArray } from "drizzle-orm";
import { obtenerDb } from "../db";
import { activa, marcaBaja } from "@/lib/bajas/modelo";
/** Bajas de la plantilla, con lo que hace falta para disponibilidad y la nota (qué lesión es). */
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
      nota: b.nota,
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
