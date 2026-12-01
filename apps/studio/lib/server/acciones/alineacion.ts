"use server";

import { schema } from "@santiso/db";
import { and, eq, inArray } from "drizzle-orm";
import {
  errorDeAlineacion,
  versionOnce,
  type Alineacion,
  type PantallaAlineacion,
} from "@/lib/alineacion/modelo";
import { hoyLocal } from "@/lib/jornada/semana";
import { capturar, exito, fallo, type Resultado } from "@/lib/resultado";
import { errorDeColocacion, type Colocacion } from "@/lib/cartel2/tactica";
import {
  alineacionDePartido,
  colocacionDePartido,
  pantallaAlineacion,
} from "@/lib/server/consultas/alineacion";
import { obtenerDb } from "@/lib/server/db";

/** Pantalla de alineación de una categoría; sin partido pedido, el próximo por jugar. */
export async function cargarPantallaAlineacion(
  categoria: string,
  partidoId?: string | null,
): Promise<Resultado<PantallaAlineacion>> {
  return capturar("No se pudo cargar la alineación.", () =>
    pantallaAlineacion(categoria, hoyLocal(), partidoId || null),
  );
}

/**
 * Guarda la alineación anunciada de un partido (sustituye la anterior). No toca el acta ni las
 * estadísticas: es una tabla aparte. Un partido ya finalizado no se cambia.
 */
export async function guardarAlineacion(
  partidoId: string,
  alineacion: Alineacion,
  dibujo?: { colocacion: Colocacion; version: string },
): Promise<Resultado<null>> {
  const error = errorDeAlineacion(alineacion);
  if (error) return fallo(error);

  const { db } = await obtenerDb();
  if (dibujo) {
    const problema = errorDeColocacion(dibujo.colocacion);
    if (problema) return fallo(problema);
    const ids = dibujo.colocacion.huecos.filter(Boolean);
    if (
      ids.length !== alineacion.titulares.length ||
      alineacion.titulares.some((id) => !ids.includes(id))
    )
      return fallo("Los titulares y el dibujo no coinciden.");
  }
  try {
    return await db.transaction(async (tx) => {
      const partido = await tx
        .select({
          estado: schema.partidos.estado,
          categoria: schema.competiciones.categoria,
          temporada: schema.competiciones.temporadaId,
        })
        .from(schema.partidos)
        .innerJoin(schema.jornadas, eq(schema.jornadas.id, schema.partidos.jornadaId))
        .innerJoin(schema.competiciones, eq(schema.competiciones.id, schema.jornadas.competicionId))
        .where(eq(schema.partidos.id, partidoId))
        .get();
      if (!partido) return fallo("El partido ya no existe.");
      if (partido.categoria !== "Senior") return fallo("Veteranos es solo de consulta.");
      if (partido.estado === "finalizado") {
        return fallo("El partido ya se jugó: su alineación no se cambia.");
      }

      const ids = [...alineacion.titulares, ...alineacion.suplentes];
      if (ids.length > 0) {
        const existentes = await tx
          .select({ id: schema.jugadoresTemporada.jugadorId })
          .from(schema.jugadoresTemporada)
          .where(
            and(
              eq(schema.jugadoresTemporada.temporadaId, partido.temporada),
              eq(schema.jugadoresTemporada.categoria, "Senior"),
              inArray(schema.jugadoresTemporada.jugadorId, ids),
            ),
          );
        if (existentes.length !== ids.length)
          return fallo("Algún jugador no pertenece a la plantilla del Senior.");
      }

      const cabecera = await tx
        .select({ id: schema.partidoConvocatorias.partidoId })
        .from(schema.partidoConvocatorias)
        .where(eq(schema.partidoConvocatorias.partidoId, partidoId))
        .get();
      const convocados = cabecera
        ? (
            await tx
              .select({ id: schema.partidoConvocados.jugadorId })
              .from(schema.partidoConvocados)
              .where(eq(schema.partidoConvocados.partidoId, partidoId))
          ).map((f) => f.id)
        : null;
      if (dibujo) {
        const actual = versionOnce(
          await alineacionDePartido(partidoId, tx),
          await colocacionDePartido(partidoId, "previa", tx),
          convocados,
        );
        if (actual !== dibujo.version)
          return fallo(
            "Otro dispositivo cambió el once o la convocatoria. Recarga antes de guardar.",
          );
      }
      if (convocados && ids.some((id) => !convocados.includes(id)))
        return fallo("Solo se puede alinear a los convocados.");
      await tx
        .delete(schema.partidoAlineaciones)
        .where(eq(schema.partidoAlineaciones.partidoId, partidoId));
      if (ids.length > 0) {
        await tx.insert(schema.partidoAlineaciones).values(
          ids.map((jugadorId, orden) => ({
            partidoId,
            jugadorId,
            titular: alineacion.titulares.includes(jugadorId),
            capitan: alineacion.capitanId === jugadorId,
            orden,
          })),
        );
      }
      if (dibujo) {
        const fila = dibujo.colocacion;
        await tx
          .insert(schema.partidoColocaciones)
          .values({ partidoId, momento: "previa", ...fila })
          .onConflictDoUpdate({
            target: [schema.partidoColocaciones.partidoId, schema.partidoColocaciones.momento],
            set: fila,
          });
      }
      return exito(null);
    });
  } catch (err) {
    console.error("Guardar alineación", err);
    return fallo("No se pudo guardar la alineación.");
  }
}
