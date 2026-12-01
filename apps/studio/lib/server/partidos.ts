import "server-only";

import { schema, type TransaccionDb } from "@santiso/db";
import { fechaHoraDePartido } from "@santiso/domain";
import { eq } from "drizzle-orm";
import type { PartidoDto } from "@/lib/dto";
import { capturar, exito, fallo, type Resultado } from "@/lib/resultado";
import { aPartidoDto, COLUMNAS_PARTIDO } from "@/lib/server/consultas/calendario";
import { obtenerDb } from "@/lib/server/db";

/** Toda fecha de partido entra por aquí: hora de pared sin zona, o un error que se enseña. */
export function leerFecha(valor: string): Resultado<string | null> {
  try {
    return exito(fechaHoraDePartido(valor));
  } catch (error) {
    return fallo(error instanceof Error ? error.message : "Fecha u hora no válida.");
  }
}

/**
 * Guarda el marcador. Los dos goles o ninguno: el CHECK `partidos_marcador_completo_ck` no
 * admite medios marcadores. Poner marcador finaliza el partido; quitarlo lo devuelve a
 * programado, porque `partidos_finalizado_con_marcador_ck` no deja un finalizado sin goles.
 */
export async function guardarMarcador(
  id: string,
  local: string,
  visitante: string,
  tx?: TransaccionDb,
): Promise<Resultado<PartidoDto>> {
  const textoLocal = local.trim();
  const textoVisitante = visitante.trim();
  if (!textoLocal !== !textoVisitante) {
    return fallo("El marcador debe tener los dos goles o ninguno.");
  }

  let golesLocal: number | null = null;
  let golesVisitante: number | null = null;
  if (textoLocal && textoVisitante) {
    golesLocal = Number(textoLocal);
    golesVisitante = Number(textoVisitante);
    const valido = (n: number) => Number.isInteger(n) && n >= 0;
    if (!valido(golesLocal) || !valido(golesVisitante)) {
      return fallo("Los goles deben ser números enteros no negativos.");
    }
  }

  const db = tx ?? (await obtenerDb()).db;
  return capturar("No se pudo guardar el marcador.", async () => {
    const [fila] = await db
      .update(schema.partidos)
      .set({
        golesLocal,
        golesVisitante,
        estado: golesLocal === null ? "programado" : "finalizado",
      })
      .where(eq(schema.partidos.id, id))
      .returning(COLUMNAS_PARTIDO);
    if (!fila) throw new Error("El partido no existe");
    return aPartidoDto(fila);
  });
}

export async function cambiarFechaPartido(
  id: string,
  fecha: string,
  tx?: TransaccionDb,
): Promise<Resultado<null>> {
  const leida = leerFecha(fecha);
  if (!leida.ok) return leida;
  const db = tx ?? (await obtenerDb()).db;
  const resultado = await capturar("No se pudo cambiar la fecha del partido.", async () => {
    await db.update(schema.partidos).set({ fecha: leida.datos }).where(eq(schema.partidos.id, id));
    return null;
  });
  return resultado.ok ? exito(null) : resultado;
}

export async function cambiarCampoPartido(
  id: string,
  campoId: string,
  tx?: TransaccionDb,
): Promise<Resultado<null>> {
  const db = tx ?? (await obtenerDb()).db;
  const resultado = await capturar("No se pudo cambiar el campo del partido.", async () => {
    await db
      .update(schema.partidos)
      .set({ campoId: campoId.trim() || null })
      .where(eq(schema.partidos.id, id));
    return null;
  });
  return resultado.ok ? exito(null) : resultado;
}
