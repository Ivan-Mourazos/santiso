import { check, index, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { checkEnum, condicion, id, marcasTiempo } from "./comunes";
import { jugadores } from "./plantilla";

const tipos = ["lesion", "enfermedad", "trabajo", "viaje", "personal", "otra"] as const;
const zonas = [
  "muscular",
  "rodilla",
  "tobillo",
  "pie",
  "espalda",
  "hombro_brazo",
  "cabeza",
  "golpe",
  "otra",
] as const;
const estados = ["baja", "recuperacion"] as const;

export const bajas = sqliteTable(
  "bajas",
  {
    id: id(),
    jugadorId: text("jugador_id")
      .notNull()
      .references(() => jugadores.id, { onDelete: "cascade" }),
    tipo: text("tipo", { enum: tipos }).notNull(),
    zona: text("zona", { enum: zonas }),
    estado: text("estado", { enum: estados }).notNull().default("baja"),
    desde: text("desde").notNull(),
    hasta: text("hasta"),
    altaEn: text("alta_en"),
    nota: text("nota"),
    ...marcasTiempo(),
  },
  (t) => [
    index("bajas_jugador_idx").on(t.jugadorId),
    checkEnum("bajas_tipo_ck", "tipo", tipos),
    checkEnum("bajas_zona_ck", "zona", zonas),
    checkEnum("bajas_estado_ck", "estado", estados),
    check("bajas_lesion_zona_ck", condicion("(tipo = 'lesion') = (zona is not null)")),
    check("bajas_recuperacion_ck", condicion("estado = 'baja' or tipo = 'lesion'")),
    check("bajas_hasta_ck", condicion("hasta >= desde")),
    check("bajas_alta_ck", condicion("alta_en >= desde")),
    check("bajas_nota_ck", condicion("length(nota) <= 120")),
  ],
);
