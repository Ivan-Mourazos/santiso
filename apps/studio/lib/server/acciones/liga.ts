"use server";

import { schema } from "@santiso/db";
import { and, eq } from "drizzle-orm";
import { capturar, exito, fallo, type Resultado } from "@/lib/resultado";
import { soloAdmin } from "@/lib/server/acceso/permisos";
import { pantallaLiga, type PantallaLiga } from "@/lib/server/consultas/liga";
import {
  fichaEquipo,
  partidosDeLiga,
  ubicacionDePartido,
  type PartidosDeLiga,
} from "@/lib/server/consultas/partidos-liga";
import { clasificacionDeCompeticion } from "@/lib/server/consultas/clasificacion";
import { obtenerDb } from "@/lib/server/db";

export async function cargarLiga(competicionId: string): Promise<Resultado<PantallaLiga>> {
  return capturar("No se pudieron cargar los goleadores y las tarjetas.", () =>
    pantallaLiga(competicionId),
  );
}

/** Cuántas amarillas suman un partido de sanción en una competición. Lo fija su reglamento. */
export async function guardarCicloAmarillas(
  competicionId: string,
  ciclo: number,
): Promise<Resultado<null>> {
  const sinPermiso = await soloAdmin();
  if (sinPermiso) return sinPermiso;
  if (!Number.isInteger(ciclo) || ciclo < 2 || ciclo > 20) {
    return fallo("El ciclo de amarillas debe ser un número entre 2 y 20.");
  }
  const resultado = await capturar("No se pudo guardar el ciclo de amarillas.", async () => {
    const { db } = await obtenerDb();
    const [guardada] = await db
      .update(schema.competiciones)
      .set({ amarillasCiclo: ciclo })
      .where(
        and(eq(schema.competiciones.id, competicionId), eq(schema.competiciones.categoria, "Senior")),
      )
      .returning({ id: schema.competiciones.id });
    return guardada;
  });
  if (!resultado.ok) return resultado;
  return resultado.datos ? exito(null) : fallo("Elige una competición Senior para editar el ciclo.");
}

/** Los partidos de una jornada de la competición; sin número, la que toca ahora. Solo lee. */
export async function cargarPartidosLiga(
  competicionId: string,
  numero: number | null,
): Promise<Resultado<PartidosDeLiga | null>> {
  return capturar("No se pudieron cargar los partidos.", () =>
    partidosDeLiga(competicionId, numero),
  );
}

/** Competición, categoría y jornada de un partido, para abrirlo desde un enlace. Solo lee. */
export async function ubicarPartido(partidoId: string) {
  return capturar("No se encontró el partido.", () => ubicacionDePartido(partidoId));
}

/** Resultados, lo que le queda y goleadores de un equipo en la competición. Solo lee. */
export async function cargarFichaEquipo(competicionId: string, equipoId: string) {
  return capturar("No se pudo cargar la ficha del equipo.", async () => {
    const [detalle, filas] = await Promise.all([
      fichaEquipo(competicionId, equipoId),
      clasificacionDeCompeticion(competicionId),
    ]);
    const indice = filas.findIndex((f) => f.equipoId === equipoId);
    return { detalle, fila: filas[indice] ?? null, puesto: indice + 1 };
  });
}
