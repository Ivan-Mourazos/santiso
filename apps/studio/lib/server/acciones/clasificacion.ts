"use server";

import { filasDeCartel, type ClasificacionCartel } from "@/lib/cartel/clasificacion-data";
import type { PantallaClasificacion, PartidoDto } from "@/lib/dto";
import { capturar, type Resultado } from "@/lib/resultado";
import {
  listarJornadas,
  listarPartidosDeCompeticion,
  listarPartidosPropiosDeCompeticion,
} from "@/lib/server/consultas/calendario";
import { leerClasificacion } from "@/lib/server/consultas/clasificacion";
import { equiposPorIds } from "@/lib/server/consultas/equipos";
import { reglasDeCompeticion } from "@/lib/server/consultas/competiciones";

/** Partidos de una competición para el cliente; `consultas/` lleva `server-only`. */
export async function cargarPartidosDeCompeticion(competicionId: string): Promise<PartidoDto[]> {
  return competicionId ? listarPartidosDeCompeticion(competicionId) : [];
}

/** Los partidos del club en una competición, para la vista «Partidos del Santiso». */
export async function cargarPartidosPropiosDeCompeticion(
  competicionId: string,
): Promise<PartidoDto[]> {
  return competicionId ? listarPartidosPropiosDeCompeticion(competicionId) : [];
}

/**
 * Todo lo que pinta la pantalla de clasificación, en una sola acción: Next despacha las acciones
 * del cliente de una en una, así que dos llamadas serían dos viajes en serie.
 */
export async function cargarPantallaClasificacion(
  competicionId: string,
): Promise<Resultado<PantallaClasificacion>> {
  return capturar("No se pudo cargar la clasificación.", async () => {
    const [{ filas, fuente }, reglas] = await Promise.all([
      leerClasificacion(competicionId),
      reglasDeCompeticion(competicionId),
    ]);
    return { filas, reglas, fuente };
  });
}

/**
 * Clasificación del cartel en una sola acción. Liga: la misma tabla que la pantalla de Liga
 * (`leerClasificacion`, con la oficial, los ajustes y las zonas), nunca un cálculo aparte: el
 * cartel no puede publicar otros puntos. Copa: sus rondas con los cruces.
 */
export async function cargarClasificacionCartel(
  competicionId: string,
  formato: "liga" | "eliminatoria",
): Promise<Resultado<ClasificacionCartel>> {
  return capturar("No se pudo cargar la clasificación.", async () => {
    if (formato === "eliminatoria") {
      const [jornadas, partidos] = await Promise.all([
        listarJornadas(competicionId),
        listarPartidosDeCompeticion(competicionId),
      ]);
      // Nombres de los equipos de los cruces en una sola consulta (no uno por partido).
      const equipos = await equiposPorIds(
        partidos.flatMap((p) => [p.equipo_local_id, p.equipo_visitante_id]),
      );
      const nombre = new Map(equipos.map((e) => [e.id, e.nombre]));
      return {
        tipo: "copa" as const,
        rondas: jornadas.map((j) => ({
          id: j.id,
          numero: j.numero,
          nombre: j.nombre_fase || `Ronda ${j.numero}`,
          partidos: partidos
            .filter((p) => p.jornada_id === j.id)
            .map((p) => ({
              equipo_local: { nombre: nombre.get(p.equipo_local_id) ?? null },
              equipo_visitante: { nombre: nombre.get(p.equipo_visitante_id) ?? null },
              goles_local: p.goles_local,
              goles_visitante: p.goles_visitante,
              estado: p.estado,
            })),
        })),
      };
    }
    const [{ filas, fuente }, reglas] = await Promise.all([
      leerClasificacion(competicionId),
      reglasDeCompeticion(competicionId),
    ]);
    return { tipo: "liga" as const, filas: filasDeCartel(filas, reglas), fuente };
  });
}
