import "server-only";

import { schema, type Db, type TransaccionDb } from "@santiso/db";
import { claveNombre, normalizarCampo } from "@santiso/domain";
import { eq } from "drizzle-orm";
import type { CampoDto } from "@/lib/dto";
import { buscarCampoPorNombre } from "@/lib/server/consultas/campos";

/**
 * Devuelve el campo normalizado, creándolo si no existe. Completa la población solo si falta.
 * El calendario lo llama dentro de la misma transacción que guarda el partido.
 */
export async function escribirCampo(
  db: Db | TransaccionDb,
  nombre: string,
  poblacion: string | null,
): Promise<CampoDto> {
  const normalizado = normalizarCampo(nombre, poblacion);
  const limpio = normalizado.nombre;
  const poblacionLimpia = normalizado.poblacion;
  const existente = await buscarCampoPorNombre(limpio, db);
  if (existente) {
    if (!existente.poblacion && poblacionLimpia) {
      await db
        .update(schema.campos)
        .set({ poblacion: poblacionLimpia })
        .where(eq(schema.campos.id, existente.id));
      return { ...existente, poblacion: poblacionLimpia };
    }
    return existente;
  }
  const [creado] = await db
    .insert(schema.campos)
    .values({ nombre: limpio, clave: claveNombre(limpio), poblacion: poblacionLimpia })
    .returning({
      id: schema.campos.id,
      nombre: schema.campos.nombre,
      poblacion: schema.campos.poblacion,
    });
  if (!creado) throw new Error("La inserción no devolvió ninguna fila");
  return creado;
}
