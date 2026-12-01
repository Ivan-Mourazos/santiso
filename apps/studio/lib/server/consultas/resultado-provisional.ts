import "server-only";
import { schema } from "@santiso/db";
import { sql } from "drizzle-orm";
import { coberturaActa } from "../rfgf/estado-partido";
import { competicionFederada } from "./competicion-federada";

export const motivoProvisional = sql<"sin_acta_oficial" | null>`case when
  ${schema.partidos.golesLocal} is not null and ${schema.partidos.estado} not in ('aplazado','cancelado')
  and ${competicionFederada} and ${coberturaActa} <> 'leida'
  then 'sin_acta_oficial' end`;
