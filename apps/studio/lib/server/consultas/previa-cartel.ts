import "server-only";
import { schema as s } from "@santiso/db";
import { and, eq, inArray } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import type { FormaEquipo } from "@/lib/cartel2/modelo";
import type { PreviaCartel } from "@/lib/cartel2/previa";
import { leerClasificacion } from "@/lib/server/consultas/clasificacion";
import { obtenerDb } from "@/lib/server/db";

/**
 * Solo lectura: puesto en la tabla de Liga y racha antes del encuentro, dentro de su propia
 * competición. Pocas consultas fijas, sin una por partido.
 */
export async function previasCartel(ids: string[]): Promise<Record<string, PreviaCartel>> {
  if (!ids.length) return {};
  const { db } = await obtenerDb();
  const local = alias(s.equipos, "previa_local");
  const visitante = alias(s.equipos, "previa_visitante");
  const elegidos = await db
    .select({
      id: s.partidos.id,
      fecha: s.partidos.fecha,
      numero: s.jornadas.numero,
      localId: s.partidos.equipoLocalId,
      visitanteId: s.partidos.equipoVisitanteId,
      localPropio: local.esPropio,
      visitantePropio: visitante.esPropio,
      localNombre: local.nombre,
      visitanteNombre: visitante.nombre,
      localidad: s.campos.poblacion,
      competicionId: s.competiciones.id,
      formato: s.competiciones.formato,
      competicion: s.competiciones.nombre,
      categoria: s.competiciones.categoria,
    })
    .from(s.partidos)
    .innerJoin(s.jornadas, eq(s.jornadas.id, s.partidos.jornadaId))
    .innerJoin(s.competiciones, eq(s.competiciones.id, s.jornadas.competicionId))
    .innerJoin(local, eq(local.id, s.partidos.equipoLocalId))
    .innerJoin(visitante, eq(visitante.id, s.partidos.equipoVisitanteId))
    .leftJoin(s.campos, eq(s.campos.id, s.partidos.campoId))
    .where(inArray(s.partidos.id, ids));
  const propios = elegidos.filter((p) => p.localPropio || p.visitantePropio);
  if (!propios.length) return {};
  // Una lectura por competición, no por partido: los resultados de todas a la vez y la tabla de
  // cada liga con la misma lectura que la pantalla de Liga (tabla oficial, ajustes y desempates).
  const competiciones = [...new Set(propios.map((p) => p.competicionId))];
  const ligas = [
    ...new Set(propios.filter((p) => p.formato === "liga").map((p) => p.competicionId)),
  ];
  const [finalizados, tablas] = await Promise.all([
    db
      .select({
        id: s.partidos.id,
        competicionId: s.jornadas.competicionId,
        fecha: s.partidos.fecha,
        numero: s.jornadas.numero,
        equipoLocalId: s.partidos.equipoLocalId,
        equipoVisitanteId: s.partidos.equipoVisitanteId,
        golesLocal: s.partidos.golesLocal,
        golesVisitante: s.partidos.golesVisitante,
      })
      .from(s.partidos)
      .innerJoin(s.jornadas, eq(s.jornadas.id, s.partidos.jornadaId))
      .where(
        and(
          inArray(s.jornadas.competicionId, competiciones),
          eq(s.partidos.estado, "finalizado"),
        ),
      ),
    Promise.all(
      ligas.map(async (id) => [id, (await leerClasificacion(id)).filas] as const),
    ).then((pares) => new Map(pares)),
  ]);
  const salida: Record<string, PreviaCartel> = {};
  for (const p of propios) {
    const anteriores = finalizados.filter(
      (a) =>
        a.competicionId === p.competicionId &&
        a.id !== p.id &&
        a.golesLocal !== null &&
        a.golesVisitante !== null &&
        (p.fecha && a.fecha ? a.fecha < p.fecha : a.numero < p.numero),
    );
    // Si falta alguna fecha, orden coherente por jornada para toda la secuencia.
    const porJornada = anteriores.some((a) => !a.fecha);
    anteriores.sort(
      (a, b) =>
        (!porJornada && a.fecha && b.fecha
          ? a.fecha.localeCompare(b.fecha)
          : a.numero - b.numero) ||
        a.numero - b.numero ||
        a.id.localeCompare(b.id),
    );
    // Sin nada jugado aún, la tabla no dice nada: ningún puesto.
    const tabla = anteriores.length ? (tablas.get(p.competicionId) ?? []) : [];
    const forma = (equipoId: string): FormaEquipo => {
      const indice = tabla.findIndex((f) => f.equipoId === equipoId);
      return {
        posicion: indice < 0 ? null : indice + 1,
        racha: anteriores
          .filter((a) => a.equipoLocalId === equipoId || a.equipoVisitanteId === equipoId)
          .slice(-5)
          .map((a) => {
            const casa = a.equipoLocalId === equipoId;
            const favor = casa ? a.golesLocal! : a.golesVisitante!;
            const contra = casa ? a.golesVisitante! : a.golesLocal!;
            return favor > contra ? "V" : favor === contra ? "E" : "D";
          }),
      };
    };
    salida[p.id] = {
      categoria: p.categoria,
      competicion: p.competicion,
      rivalNombre: p.localPropio ? p.visitanteNombre : p.localNombre,
      localidad: p.localidad ?? "",
      club: forma(p.localPropio ? p.localId : p.visitanteId),
      rival: forma(p.localPropio ? p.visitanteId : p.localId),
    };
  }
  return salida;
}
