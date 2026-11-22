import "server-only";
import { schema } from "@santiso/db";
import { sql } from "drizzle-orm";

/** Se selecciona en consultas que unen partidos con su jornada. */
export const motivoProvisional = sql<"sin_acta_oficial" | null>`
  case when ${schema.partidos.golesLocal} is not null
    and ${schema.partidos.golesVisitante} is not null
    and ${schema.partidos.estado} not in ('aplazado', 'cancelado', 'suspendido')
    and exists (
      select 1 from ${schema.rfgfCompeticiones}
      where ${schema.rfgfCompeticiones.competicionId} = ${schema.jornadas.competicionId}
    )
    and not exists (
      select 1 from ${schema.rfgfActas}
      where ${schema.rfgfActas.partidoId} = ${schema.partidos.id}
        and (${schema.rfgfActas.eventos} = 1 or ${schema.rfgfActas.estado} in ('resultado', 'guardada'))
    )
    and not exists (
      select 1 from ${schema.ligaEventos}
      where ${schema.ligaEventos.partidoId} = ${schema.partidos.id}
    )
  then 'sin_acta_oficial' end
`;
