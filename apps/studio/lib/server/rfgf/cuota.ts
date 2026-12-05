import "server-only";
import { schema, type Db } from "@santiso/db";
import { eq } from "drizzle-orm";
import { diaMadrid } from "@/lib/rfgf/plan";

export const LIMITE_DIARIO = 1500;
export class PausaFederacion extends Error {}
export class PresupuestoAgotado extends PausaFederacion {}
const clave = (ahora: Date) => "rfgf:peticiones:" + diaMadrid(ahora);

export async function peticionesHoy(db: Db, ahora: Date) {
  const [fila] = await db
    .select()
    .from(schema.ajustes)
    .where(eq(schema.ajustes.id, clave(ahora)));
  return Number(fila?.valor ?? 0);
}

export async function reservarPeticion(db: Db, ahora: Date) {
  await db.transaction(async (tx) => {
    const id = clave(ahora);
    const [fila] = await tx.select().from(schema.ajustes).where(eq(schema.ajustes.id, id));
    const total = Number(fila?.valor ?? 0);
    if (!Number.isSafeInteger(total) || total >= LIMITE_DIARIO)
      throw new PausaFederacion("Límite diario de peticiones de fondo.");
    const valor = total + 1;
    await tx
      .insert(schema.ajustes)
      .values({ id, valor })
      .onConflictDoUpdate({ target: schema.ajustes.id, set: { valor } });
  });
}
