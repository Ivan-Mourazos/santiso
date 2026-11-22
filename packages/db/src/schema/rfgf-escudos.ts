import { check, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { checkEnum, condicion, marcasTiempo } from "./comunes";
import { rfgfClubes } from "./rfgf-clubes";

const estados = ["pendiente", "generando", "propuesto", "aceptado", "rechazado", "error"] as const;

export const rfgfEscudos = sqliteTable(
  "rfgf_escudos",
  {
    clubCodigo: text("club_codigo")
      .primaryKey()
      .references(() => rfgfClubes.codigo, { onDelete: "cascade" }),
    original: text("original"),
    originalUrl: text("original_url"),
    propuesto: text("propuesto"),
    descripcion: text("descripcion"),
    estado: text("estado", { enum: estados }).notNull().default("pendiente"),
    intentos: integer("intentos").notNull().default(0),
    nota: text("nota"),
    error: text("error"),
    generadorPid: integer("generador_pid"),
    ...marcasTiempo(),
  },
  (t) => [
    checkEnum("rfgf_escudos_estado_ck", t.estado.name, estados),
    check("rfgf_escudos_intentos_ck", condicion('"intentos" between 0 and 3')),
  ],
);
