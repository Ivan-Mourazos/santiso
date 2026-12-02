import "server-only";
import { schema } from "@santiso/db";
import { calcularClasificacion } from "@santiso/domain";
import { eq } from "drizzle-orm";
import type { FilaClasificacion, PantallaClasificacion } from "@/lib/dto";
import { equiposDeCompeticion } from "@/lib/server/consultas/equipos";
import { obtenerDb } from "@/lib/server/db";

/** Datos locales para la pantalla y para contrastar la publicación sin compararla consigo misma. */
export async function leerClasificacion(competicionId: string) {
  const { db } = await obtenerDb();
  const [equipos, ajustes, [enlace], partidos] = await Promise.all([
    equiposDeCompeticion(competicionId),
    db
      .select()
      .from(schema.clasificacionAjustes)
      .where(eq(schema.clasificacionAjustes.competicionId, competicionId)),
    db
      .select({ clasificacion: schema.rfgfCompeticiones.clasificacion })
      .from(schema.rfgfCompeticiones)
      .where(eq(schema.rfgfCompeticiones.competicionId, competicionId)),
    db
      .select({
        jornada: schema.jornadas.numero,
        equipoLocalId: schema.partidos.equipoLocalId,
        equipoVisitanteId: schema.partidos.equipoVisitanteId,
        golesLocal: schema.partidos.golesLocal,
        golesVisitante: schema.partidos.golesVisitante,
        estado: schema.partidos.estado,
      })
      .from(schema.partidos)
      .innerJoin(schema.jornadas, eq(schema.jornadas.id, schema.partidos.jornadaId))
      .where(eq(schema.jornadas.competicionId, competicionId)),
  ]);

  const porId = new Map(equipos.map((e) => [e.id, e]));
  const calculada = calcularClasificacion(
    equipos.map((e) => e.id),
    partidos,
    ajustes,
  ).map((linea) => ({
    ...linea,
    nombre: porId.get(linea.equipoId)?.nombre ?? "",
    escudoUrl: porId.get(linea.equipoId)?.escudo_url ?? null,
  }));

  const tabla = enlace?.clasificacion?.tabla;
  const ultimaJornada = partidos.reduce(
    (ultima, p) =>
      p.estado === "finalizado" && p.golesLocal !== null && p.golesVisitante !== null
        ? Math.max(ultima, p.jornada)
        : ultima,
    0,
  );
  const jugados = new Map(calculada.map((f) => [f.equipoId, f.jugados]));
  let motivo = "";
  if (!enlace) motivo = "Competición sin enlace federativo.";
  else if (!tabla) motivo = "Pendiente de una tabla oficial completa.";
  else if (tabla.jornada < ultimaJornada)
    motivo = `Hay marcadores de la J${ultimaJornada}, posteriores a la tabla oficial de la J${tabla.jornada}.`;
  else if (tabla.filas.length !== equipos.length || tabla.filas.some((f) => !porId.has(f.equipoId)))
    motivo = "Los equipos inscritos han cambiado.";
  else if (tabla.filas.some((f) => (jugados.get(f.equipoId) ?? 0) > f.jugados))
    motivo = "Hay partidos jugados pendientes de la tabla oficial.";

  let fuente: PantallaClasificacion["fuente"];
  let filas: FilaClasificacion[] = calculada;
  if (tabla && !motivo) {
    fuente = { tipo: "oficial", jornada: tabla.jornada, leidaEn: tabla.leidaEn };
    filas = tabla.filas.map((f) => ({
      ...f,
      diferencia: f.golesFavor - f.golesContra,
      nombre: porId.get(f.equipoId)!.nombre,
      escudoUrl: porId.get(f.equipoId)!.escudo_url,
    }));
  } else {
    fuente = {
      tipo: "calculada",
      motivo,
      ajustes: ajustes
        .filter((a) => porId.has(a.equipoId))
        .map((a) => ({
          equipo: porId.get(a.equipoId)!.nombre,
          puntos: a.puntos,
          motivo: a.motivo,
        })),
    };
  }
  return { filas, fuente, calculada, anterior: tabla };
}

/** Puestos en orden visible, también para Inicio y la ficha rápida. */
export async function clasificacionDeCompeticion(competicionId: string) {
  return (await leerClasificacion(competicionId)).filas;
}
