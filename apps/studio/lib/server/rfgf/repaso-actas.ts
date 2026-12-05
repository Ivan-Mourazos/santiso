import "server-only";

import { parsearFichaPdf } from "@santiso/actas";
import { schema, type Db } from "@santiso/db";
import { aliasedTable, and, asc, desc, eq, inArray, isNotNull, notInArray, sql } from "drizzle-orm";
import { grupoDeEnlace, urlActaPdf } from "@/lib/rfgf/enlace";
import { partidoDeActa } from "@/lib/rfgf/plan";
import { ErrorDeVinculo, conVinculo, escribirConVinculo } from "./vinculo";
import { obtenerDb } from "@/lib/server/db";
import { PausaFederacion } from "./cuota";
import { conCandadoRfgf } from "./candado";
import type { DescargadorRfgf } from "./descargador";
import { apuntarJugadoresDeActa } from "./jugadores";
import {
  guardarAlineacionesDeLiga,
  partidosDeCompeticion,
  puedeHaberTerminado,
} from "./sincronizar";

/**
 * Páginas por pasada del repaso. Las mismas que el de temporadas pasadas: tras una ráfaga de
 * unas decenas la federación deja de responder, y esto no corre prisa.
 */
export const PAGINAS_REPASO_ACTAS = 2;

export interface ResumenRepasoActas {
  /** Páginas pedidas a la federación. */
  paginas: number;
  /** Actas del club de las que se apuntaron sus jugadores con código. */
  jugadores: number;
  /** Actas de las que se apuntaron las alineaciones. */
  alineaciones: number;
  errores: string[];
}

/** Lo que falta por repasar en la temporada activa. */
export interface PendientesRepasoActas {
  /** Actas del club sin sus jugadores leídos. */
  jugadores: number;
  /** Actas del club sin alineaciones. */
  alineacionesPropias: number;
  /** Actas del resto de la liga sin alineaciones. */
  alineacionesResto: number;
}

const local = aliasedTable(schema.equipos, "local");
const visitante = aliasedTable(schema.equipos, "visitante");
const conAlineaciones = sql<number>`exists (select 1 from ${schema.ligaAlineaciones} a where a.partido_id = ${schema.partidos.id})`;

function actasVigentes(db: Db) {
  return db
    .select({
      codActa: schema.rfgfActas.codActa,
      competicionId: schema.rfgfActas.competicionId,
      categoria: schema.competiciones.categoria,
      temporadaId: schema.competiciones.temporadaId,
      enlace: schema.rfgfCompeticiones.enlace,
      partidoId: schema.partidos.id,
      fecha: schema.partidos.fecha,
      localPropio: sql<boolean>`${local.esPropio}`.mapWith(local.esPropio).as("local_propio"),
      visitantePropio: sql<boolean>`${visitante.esPropio}`
        .mapWith(visitante.esPropio)
        .as("visitante_propio"),
      jugadoresEn: schema.rfgfActas.jugadoresEn,
      alineacionesEn: schema.rfgfActas.alineacionesEn,
      actualizadoEn: schema.rfgfActas.actualizadoEn,
      conAlineaciones: conAlineaciones.as("con_alineaciones"),
    })
    .from(schema.rfgfActas)
    .innerJoin(schema.partidos, eq(schema.partidos.id, schema.rfgfActas.partidoId))
    .innerJoin(local, eq(local.id, schema.partidos.equipoLocalId))
    .innerJoin(visitante, eq(visitante.id, schema.partidos.equipoVisitanteId))
    .innerJoin(schema.competiciones, eq(schema.competiciones.id, schema.rfgfActas.competicionId))
    .innerJoin(schema.temporadas, eq(schema.temporadas.id, schema.competiciones.temporadaId))
    .innerJoin(
      schema.rfgfCompeticiones,
      eq(schema.rfgfCompeticiones.competicionId, schema.rfgfActas.competicionId),
    )
    .where(
      and(
        eq(schema.temporadas.activa, true),
        isNotNull(schema.rfgfActas.partidoId),
        inArray(schema.rfgfActas.estado, ["guardada", "resultado"]),
        notInArray(schema.partidos.estado, ["cancelado", "aplazado"]),
      ),
    )
    .as("actas_vigentes");
}

async function actasDeLaTemporada() {
  const { db } = await obtenerDb();
  const actas = actasVigentes(db);
  const filas = await db
    .select()
    .from(actas)
    // Lo que lleva más sin tocarse, primero: lo que acaba de fallar pasa detrás.
    .orderBy(asc(actas.actualizadoEn), desc(actas.fecha));
  return filas.map((f) => {
    const propio = f.localPropio || f.visitantePropio;
    const sinAlineaciones = !f.alineacionesEn && !Number(f.conAlineaciones);
    return {
      ...f,
      propio,
      faltanJugadores: propio && !f.jugadoresEn,
      sinAlineaciones,
    };
  });
}

export async function pendientesRepasoActas(): Promise<PendientesRepasoActas> {
  const { db } = await obtenerDb();
  const actas = actasVigentes(db);
  const propio = sql`(${actas.localPropio} or ${actas.visitantePropio})`;
  const faltan = sql`${actas.alineacionesEn} is null and not ${actas.conAlineaciones}`;
  const [total] = await db
    .select({
      jugadores: sql<number>`count(*) filter (where ${propio} and ${actas.jugadoresEn} is null)`,
      alineacionesPropias: sql<number>`count(*) filter (where ${propio} and ${faltan})`,
      alineacionesResto: sql<number>`count(*) filter (where not ${propio} and ${faltan})`,
    })
    .from(actas);
  return total!;
}

/**
 * Completa poco a poco lo que las actas ya tratadas de la temporada activa no dejaron: los
 * jugadores del club con su código (de cada partido del club, no solo del último) y las
 * alineaciones de cada partido (las actas leídas antes de guardarse alineaciones no las
 * tienen). Primero lo del club, después el resto de la liga. Nunca vuelve a leer lo que ya
 * está. Como mucho `maximo` páginas; devuelve lo hecho.
 */
export async function avanzarRepasoActas(
  descargador: DescargadorRfgf,
  ahora = new Date(),
  maximo = PAGINAS_REPASO_ACTAS,
): Promise<ResumenRepasoActas> {
  const resumen: ResumenRepasoActas = { paginas: 0, jugadores: 0, alineaciones: 0, errores: [] };
  const limite = Math.max(0, Math.min(PAGINAS_REPASO_ACTAS, Math.floor(maximo)));
  await conCandadoRfgf(
    "repaso de actas",
    null,
    async () => {
      const { db } = await obtenerDb();
      const vistas = new Set<string>();
      while (resumen.paginas < limite) {
        const actas = (await actasDeLaTemporada()).filter((a) =>
          puedeHaberTerminado(a.fecha, ahora),
        );
        // Por orden: jugadores del club, alineaciones del club, alineaciones del resto.
        const tarea = [
          ...actas
            .filter((a) => a.faltanJugadores)
            .map((acta) => ({ acta, tipo: "jugadores" as const })),
          ...actas
            .filter((a) => a.propio && a.sinAlineaciones)
            .map((acta) => ({ acta, tipo: "alineaciones" as const })),
          ...actas
            .filter((a) => !a.propio && a.sinAlineaciones)
            .map((acta) => ({ acta, tipo: "alineaciones" as const })),
        ].find((t) => !vistas.has(`${t.tipo}:${t.acta.codActa}`));
        if (!tarea) break;
        const { acta, tipo } = tarea;
        vistas.add(`${tipo}:${acta.codActa}`);
        const grupo = grupoDeEnlace(acta.enlace);
        if (!grupo) continue;
        resumen.paginas++;
        try {
          await conVinculo(db, acta, descargador, async (red) => {
            if (tipo === "jugadores") {
              await apuntarJugadoresDeActa(
                acta.competicionId,
                acta.categoria,
                grupo,
                { codActa: acta.codActa, lado: acta.localPropio ? "local" : "visitante" },
                red,
                ahora,
              );
              resumen.jugadores++;
            } else {
              const pdf = await red.pdf(urlActaPdf(grupo, acta.codActa));
              // Un acta que no se sabe leer tampoco mejora releyéndola: se marca igual.
              const ficha = await parsearFichaPdf(pdf).catch(() => null);
              await escribirConVinculo(db, async (tx) => {
                const candidatos = ficha
                  ? (await partidosDeCompeticion(acta.competicionId, tx)).filter(
                      (p) => p.jornada === ficha.jornada,
                    )
                  : [];
                const partido =
                  ficha && partidoDeActa(ficha.local.nombre, ficha.visitante.nombre, candidatos);
                if (ficha && partido?.id !== acta.partidoId)
                  throw new Error("El cruce o la jornada del PDF no corresponde al partido.");
                if (ficha && partido) await guardarAlineacionesDeLiga(partido, ficha, tx);
                await tx
                  .update(schema.rfgfActas)
                  .set({ alineacionesEn: ahora.toISOString() })
                  .where(eq(schema.rfgfActas.codActa, acta.codActa));
              });
              if (ficha) resumen.alineaciones++;
            }
          });
        } catch (error) {
          if (error instanceof PausaFederacion) throw error;
          // Conserva la tarea pendiente y da paso a las demás.
          resumen.errores.push(
            `Acta ${acta.codActa}: ${error instanceof Error ? error.message : "fallo desconocido"}`,
          );
          if (error instanceof ErrorDeVinculo) continue;
          await db
            .update(schema.rfgfActas)
            .set({ actualizadoEn: ahora.toISOString() })
            .where(eq(schema.rfgfActas.codActa, acta.codActa));
        }
      }
    },
    () => undefined,
  );
  return resumen;
}
