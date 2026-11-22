import "server-only";
import { schema } from "@santiso/db";
import { sql } from "drizzle-orm";

/** Para consultas que unen partidos con su jornada. */
export const competicionFederada = sql<boolean>`exists (
  select 1 from ${schema.rfgfCompeticiones}
  where ${schema.rfgfCompeticiones.competicionId} = ${schema.jornadas.competicionId}
)`.mapWith(Boolean);
