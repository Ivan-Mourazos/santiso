import "server-only";
import { schema, type Db, type TransaccionDb } from "@santiso/db";
import { claveNombre } from "@santiso/domain";
import { asc, eq } from "drizzle-orm";
import type { CampoDto } from "@/lib/dto";
import { obtenerDb } from "@/lib/server/db";

export async function listarCampos(db?: Db | TransaccionDb): Promise<CampoDto[]> {
  const lectura = db ?? (await obtenerDb()).db;
  return lectura
    .select({
      id: schema.campos.id,
      nombre: schema.campos.nombre,
      poblacion: schema.campos.poblacion,
    })
    .from(schema.campos)
    .orderBy(asc(schema.campos.nombre));
}

/** Busca por `clave`, de modo que «A Carballeira» y «a carballeira» son el mismo campo. */
export async function buscarCampoPorNombre(
  nombre: string,
  db?: Db | TransaccionDb,
): Promise<CampoDto | null> {
  const lectura = db ?? (await obtenerDb()).db;
  const [fila] = await lectura
    .select({
      id: schema.campos.id,
      nombre: schema.campos.nombre,
      poblacion: schema.campos.poblacion,
    })
    .from(schema.campos)
    .where(eq(schema.campos.clave, claveNombre(nombre)));
  return fila ?? null;
}
