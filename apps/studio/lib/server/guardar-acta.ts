import "server-only";
import { schema, type TransaccionDb } from "@santiso/db";
import { eq } from "drizzle-orm";
import { ErrorActa, eventosDeActa, participacionesDeActa } from "@/lib/actas/transformar";
import type { ParsedActa } from "@/lib/actas/types";
import { capturar, exito, fallo, type Resultado } from "@/lib/resultado";
import { asegurarCampo } from "./acciones/campos";
import { obtenerDb } from "./db";

/**
 * Guarda un acta revisada. Todo el trabajo va en **una** transacción: actualizar el partido,
 * borrar la convocatoria y los eventos anteriores e insertar los nuevos. Es lo que arregla el
 * hallazgo P1 #3 de la auditoría: antes se borraba primero y se insertaba después sin
 * transacción, así que un fallo a medias dejaba el partido sin datos y sin forma de volver.
 */
export async function guardarActaCompleta(
  partidoId: string,
  acta: ParsedActa,
  completar?: (tx: TransaccionDb) => Promise<void>,
): Promise<Resultado<null>> {
  // Solo cifras: `Number("")` es 0 y un marcador sin rellenar acababa en un 0–0 finalizado.
  const goles = (texto: string) => (/^\d{1,2}$/.test(texto.trim()) ? Number(texto) : null);
  const golesLocal = goles(acta.marcadorLocal);
  const golesVisitante = goles(acta.marcadorVisitante);
  if (golesLocal === null || golesVisitante === null) {
    return fallo("Falta el marcador del acta o no es válido.");
  }

  // La transformación se hace antes de abrir la transacción: si el acta trae algo imposible,
  // se rechaza sin haber tocado la base de datos.
  let participaciones;
  let eventos;
  try {
    participaciones = participacionesDeActa(acta);
    eventos = eventosDeActa(acta);
  } catch (error) {
    if (error instanceof ErrorActa) return fallo(error.message);
    throw error;
  }

  const { db } = await obtenerDb();
  const [partido] = await db
    .select({ id: schema.partidos.id })
    .from(schema.partidos)
    .where(eq(schema.partidos.id, partidoId));
  if (!partido) return fallo("Ese partido ya no existe.");

  let campoId: string | null = null;
  if (acta.campoNombre.trim()) {
    const campo = await asegurarCampo(acta.campoNombre, acta.campoPoblacion);
    if (!campo.ok) return campo;
    campoId = campo.datos.id;
  } else if (acta.campoId) {
    campoId = acta.campoId;
  }

  const resultado = await capturar("No se pudo guardar el acta.", async () => {
    await db.transaction(async (tx) => {
      await tx
        .update(schema.partidos)
        .set({
          golesLocal,
          golesVisitante,
          estado: "finalizado",
          ...(campoId ? { campoId } : {}),
        })
        .where(eq(schema.partidos.id, partidoId));

      await tx
        .delete(schema.partidoParticipaciones)
        .where(eq(schema.partidoParticipaciones.partidoId, partidoId));
      await tx.delete(schema.partidoEventos).where(eq(schema.partidoEventos.partidoId, partidoId));

      if (participaciones.length > 0) {
        await tx
          .insert(schema.partidoParticipaciones)
          .values(participaciones.map((p) => ({ ...p, partidoId })));
      }
      if (eventos.length > 0) {
        await tx.insert(schema.partidoEventos).values(eventos.map((e) => ({ ...e, partidoId })));
      }
      await completar?.(tx);
    });
    return null;
  });
  return resultado.ok ? exito(null) : resultado;
}
