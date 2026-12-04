import "server-only";

import { schema, type Db, type TransaccionDb } from "@santiso/db";
import { obtenerDb } from "@/lib/server/db";

export async function guardarSalud(
  db: Db | TransaccionDb,
  suceso: "fallo" | "exito" | "corte",
  datos: { fecha: string; competicionId: string; errores?: string[] } | { fecha: string; hasta: string; motivo: string },
) {
  await db.insert(schema.ajustes)
    .values({ id: "rfgf:salud:" + suceso, valor: datos })
    .onConflictDoUpdate({ target: schema.ajustes.id, set: { valor: datos } });
}

export async function guardarCorte(inicio: number, fin: number, motivo: string) {
  await guardarSalud((await obtenerDb()).db, "corte", {
    fecha: new Date(inicio).toISOString(),
    hasta: new Date(fin).toISOString(),
    motivo,
  });
}
