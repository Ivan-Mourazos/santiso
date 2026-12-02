import "server-only";
import { schema, type TransaccionDb } from "@santiso/db";
import { sql } from "drizzle-orm";
import { competicionFederada } from "../consultas/competicion-federada";

export type CoberturaActa = "leida" | "solo_marcador" | "revisar" | "desconocida";

// El PDF de jornada también acredita el resultado, incluso antes de existir un código de acta.
export async function acreditarMarcador(
  tx: TransaccionDb,
  partidoId: string,
  local: number,
  visitante: number,
  cobertura: "leida" | "solo_marcador" = "solo_marcador",
) {
  const valor = { local, visitante, cobertura };
  await tx
    .insert(schema.ajustes)
    .values({ id: "rfgf:marcador:" + partidoId, valor })
    .onConflictDoUpdate({ target: schema.ajustes.id, set: { valor } });
}

export const correccionPendiente = sql<
  string | null
>`(select json_extract(${schema.ajustes.valor}, '$.pendiente') from ${schema.ajustes}
  where ${schema.ajustes.id} = 'rfgf:marcador:' || ${schema.partidos.id})`;

export async function esperarCorreccion(
  tx: TransaccionDb,
  partidoId: string,
  local: number,
  visitante: number,
) {
  const pendiente = `${local}–${visitante}`;
  await tx
    .insert(schema.ajustes)
    .values({ id: "rfgf:marcador:" + partidoId, valor: { pendiente } })
    .onConflictDoUpdate({
      target: schema.ajustes.id,
      set: { valor: sql`json_set(${schema.ajustes.valor}, '$.pendiente', ${pendiente})` },
    });
}

const lecturaOficial = sql`(select json_extract(${schema.ajustes.valor}, '$.cobertura') from ${schema.ajustes}
  where ${schema.ajustes.id} = 'rfgf:marcador:' || ${schema.partidos.id}
    and json_extract(${schema.ajustes.valor}, '$.local') = ${schema.partidos.golesLocal}
    and json_extract(${schema.ajustes.valor}, '$.visitante') = ${schema.partidos.golesVisitante})`;

// Las actas propias antiguas con resumen de la misma publicación y alineaciones sí dejan evidencia.
const actaAnteriorLeida = sql`exists (select 1 from ${schema.rfgfActas}
  where ${schema.rfgfActas.partidoId} = ${schema.partidos.id}
    and ${schema.rfgfActas.estado} = 'guardada' and ${schema.rfgfActas.aviso} = ''
    and ${schema.rfgfActas.detalle} like (${schema.partidos.golesLocal} || '–' || ${schema.partidos.golesVisitante} || ', % convocados, % eventos')
    and exists (select 1 from ${schema.ligaAlineaciones} where ${schema.ligaAlineaciones.partidoId} = ${schema.partidos.id}))`;

export const coberturaActa = sql<CoberturaActa>`case when ${correccionPendiente} is not null then 'revisar' when (select ${schema.rfgfActas.estado}
  from ${schema.rfgfActas} where ${schema.rfgfActas.partidoId} = ${schema.partidos.id}
  order by ${schema.rfgfActas.actualizadoEn} desc, ${schema.rfgfActas.codActa} desc limit 1) in ('revisar','error')
  then 'revisar' else coalesce(${lecturaOficial}, case when ${actaAnteriorLeida} then 'leida' else 'desconocida' end) end`;

export const origenMarcador = sql<"federacion" | "manual" | "libreta" | null>`case
  when ${schema.partidos.estado} in ('aplazado','cancelado') then null
  when ${lecturaOficial} is not null or ${actaAnteriorLeida} then 'federacion'
  when ${schema.partidos.golesLocal} is not null then 'manual'
  when exists (select 1 from ${schema.partidoDirecto} where ${schema.partidoDirecto.partidoId} = ${schema.partidos.id}
    and ${schema.partidoDirecto.estado} <> 'previo')
    or exists (select 1 from ${schema.partidoDirectoEventos} where ${schema.partidoDirectoEventos.partidoId} = ${schema.partidos.id}
      and ${schema.partidoDirectoEventos.tipo} = 'gol') then 'libreta' end`;

/** Columnas de lectura para consultas sobre partidos. Los tres ejes se interpretan por separado. */
export const estadoFederativoPartido = {
  estado: schema.partidos.estado,
  origen: origenMarcador,
  cobertura: coberturaActa,
};

// Después de reprogramarse se conserva el acta anterior para revisión hasta la nueva publicación.
export const cuentaEnAgregados = sql`not (
  (${competicionFederada} and ${schema.partidos.estado} in ('aplazado','cancelado')) or
  exists (select 1 from ${schema.ajustes} where ${schema.ajustes.id} = 'rfgf:marcador:' || ${schema.partidos.id}
    and json_extract(${schema.ajustes.valor}, '$.interrumpido') = 1))`;
