import "server-only";

import { schema, type Db } from "@santiso/db";
import { asc, eq, sql, type SQL } from "drizzle-orm";

export function competicionesFederacion(db: Db, filtro: SQL) {
  return db
    .select({
      id: schema.competiciones.id,
      nombre: schema.competiciones.nombre,
      categoria: schema.competiciones.categoria,
      temporadaId: schema.competiciones.temporadaId,
      formato: schema.competiciones.formato,
      partidos: sql<number>`(select count(*) from ${schema.partidos}
        inner join ${schema.jornadas} on ${schema.jornadas.id} = ${schema.partidos.jornadaId}
        where ${schema.jornadas.competicionId} = ${schema.competiciones.id})`.mapWith(Number),
      enlace: schema.rfgfCompeticiones.enlace,
      comprobadoEn: schema.rfgfCompeticiones.comprobadoEn,
      horariosEn: schema.rfgfCompeticiones.horariosEn,
      resumen: schema.rfgfCompeticiones.resumen,
      clasificacion: schema.rfgfCompeticiones.clasificacion,
    })
    .from(schema.competiciones)
    .innerJoin(schema.temporadas, eq(schema.temporadas.id, schema.competiciones.temporadaId))
    .leftJoin(
      schema.rfgfCompeticiones,
      eq(schema.rfgfCompeticiones.competicionId, schema.competiciones.id),
    )
    .where(filtro)
    .orderBy(asc(schema.competiciones.categoria), asc(schema.competiciones.orden));
}
