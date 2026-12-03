import "server-only";
import { schema } from "@santiso/db";
import { CATEGORIAS, type Categoria, type EstadoReloj } from "@santiso/domain";
import {
  aliasedTable,
  and,
  asc,
  desc,
  eq,
  inArray,
  gt,
  isNotNull,
  lte,
  lt,
  gte,
  isNull,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import { enSemana, semanaDe, semanaVecina, type Semana } from "@/lib/jornada/semana";
import { corteDeJuego, momentoLocal } from "@/lib/jornada/vestiario";
import { urlMedia } from "@/lib/media";
import { clasificacionDeCompeticion } from "@/lib/server/consultas/clasificacion";
import { temporadaActivaId } from "@/lib/server/consultas/temporadas";
import { obtenerDb } from "@/lib/server/db";
import { coberturaActa, type CoberturaActa } from "../rfgf/estado-partido";
import { motivoProvisional } from "./resultado-provisional";

export interface PartidoDeLaSemana {
  id: string;
  competicionId: string;
  competicion: string;
  jornadaId: string;
  jornadaNumero: number;
  fecha: string | null;
  estado: string;
  cobertura: CoberturaActa;
  directoEstado: EstadoReloj | null;
  santisoLocal: boolean;
  santiso: string;
  santisoEscudoUrl: string | null;
  rival: { nombre: string; escudoUrl: string | null };
  golesSantiso: number | null;
  golesRival: number | null;
  motivoProvisional: "sin_acta_oficial" | null;
  campo: string | null;
  /** Su competición está enlazada con la federación: el marcador y el acta llegan solos. */
  federacion: boolean;
  /** El último cambio de la federación sobre este partido, si es reciente. */
  cambioFederacion: { texto: string; cuando: string } | null;
  preparacion: { convocatoria: number | null; titulares: number; capitan: boolean };
  /** Solo en competiciones de liga y si el Santiso está en la tabla. */
  clasificacion: { posicion: number; puntos: number; jugados: number; equipos: number } | null;
  /** Puesto y puntos del rival en la misma tabla, para la ficha del partido en Inicio. */
  clasificacionRival: { posicion: number; puntos: number } | null;
}

export interface DescansoDeLaSemana {
  competicionId: string;
  competicion: string;
  jornadaNumero: number;
}

export interface PantallaJornada {
  semana: Semana;
  momento: string;
  categorias: {
    categoria: Categoria;
    partidos: PartidoDeLaSemana[];
    proximo: PartidoDeLaSemana | null;
    ultimo: PartidoDeLaSemana | null;
    descanso: DescansoDeLaSemana | null;
  }[];
}

/**
 * Los cruces visibles del club en Inicio por categoría (partidos de la semana pedida, próximo y
 * último jugado, más eventual descanso), enriqueciendo únicamente las cabeceras visibles.
 */
export async function pantallaJornada(
  dia: string,
  momento = momentoLocal(),
): Promise<PantallaJornada> {
  const semana = semanaDe(dia);
  const hoy = momento.slice(0, 10);
  const temporadaId = await temporadaActivaId();
  if (!temporadaId) return { semana, momento, categorias: [] };
  const { db } = await obtenerDb();

  const comps = await db
    .select({
      id: schema.competiciones.id,
      categoria: schema.competiciones.categoria,
      nombre: schema.competiciones.nombre,
      formato: schema.competiciones.formato,
      orden: schema.competiciones.orden,
      enlace: schema.rfgfCompeticiones.enlace,
    })
    .from(schema.competiciones)
    .leftJoin(
      schema.rfgfCompeticiones,
      eq(schema.rfgfCompeticiones.competicionId, schema.competiciones.id),
    )
    .where(eq(schema.competiciones.temporadaId, temporadaId))
    .orderBy(asc(schema.competiciones.orden), asc(schema.competiciones.nombre));
  if (comps.length === 0) return { semana, momento, categorias: [] };

  const ordenCategoria = new Map(CATEGORIAS.map((c, i) => [c, i]));
  const categorias = [...new Set(comps.map((c) => c.categoria))].sort(
    (a, b) => (ordenCategoria.get(a) ?? 9) - (ordenCategoria.get(b) ?? 9),
  );
  const compPorId = new Map(comps.map((c) => [c.id, c]));
  const compIds = comps.map((c) => c.id);

  const local = aliasedTable(schema.equipos, "local");
  const visitante = aliasedTable(schema.equipos, "visitante");
  const propio = or(eq(local.esPropio, true), eq(visitante.esPropio, true));
  const { fecha, estado, golesLocal, golesVisitante } = schema.partidos;
  const buscarIds = () =>
    db
      .select({ id: schema.partidos.id })
      .from(schema.partidos)
      .innerJoin(schema.jornadas, eq(schema.jornadas.id, schema.partidos.jornadaId))
      .innerJoin(local, eq(local.id, schema.partidos.equipoLocalId))
      .innerJoin(visitante, eq(visitante.id, schema.partidos.equipoVisitanteId))
      .leftJoin(schema.partidoDirecto, eq(schema.partidoDirecto.partidoId, schema.partidos.id));

  const jugable = notInArray(estado, ["aplazado", "cancelado"]);
  const conMarcador = and(isNotNull(golesLocal), isNotNull(golesVisitante));
  const sinMarcador = or(isNull(golesLocal), isNull(golesVisitante));
  const relojActivo = sql<boolean>`coalesce(${schema.partidoDirecto.estado} in ('primera', 'descanso', 'segunda'), 0)`;
  const corte = corteDeJuego(momento);
  const directo = and(
    or(isNull(fecha), and(lte(fecha, `${hoy}T99`), or(gte(fecha, hoy), gte(fecha, corte)))),
    or(eq(estado, "en_juego"), and(sinMarcador, notInArray(estado, ["finalizado"]), relojActivo)),
  );
  const sinDirecto = sql<boolean>`not (${directo})`;
  const conHora = sql<boolean>`instr(${fecha}, 'T') > 0`;
  const pasoLaHora = or(
    and(conHora, lte(fecha, corte)),
    and(sql`not (${conHora})`, lt(fecha, hoy)),
  );
  const enRangoSemana = (s: Semana) => and(gte(fecha, s.desde), lte(fecha, `${s.hasta}T99`));

  const [idsSemana, ...porCategoria] = await Promise.all([
    buscarIds().where(
      and(propio, inArray(schema.jornadas.competicionId, compIds), enRangoSemana(semana)),
    ),
    ...categorias.flatMap((cat) => {
      const compIdsCat = comps.filter((c) => c.categoria === cat).map((c) => c.id);
      const propioCat = and(propio, inArray(schema.jornadas.competicionId, compIdsCat), jugable);
      const porJugar = and(
        sinMarcador,
        notInArray(estado, ["finalizado"]),
        or(isNull(fecha), and(gte(fecha, hoy), or(sql`not (${conHora})`, gt(fecha, corte)))),
      );
      return [
        buscarIds()
          .where(and(propioCat, or(directo, porJugar)))
          .orderBy(
            sql`case when ${directo} then 0 else 1 end`,
            sql`${fecha} is null`,
            asc(fecha),
            asc(schema.jornadas.numero),
          )
          .limit(1),
        buscarIds()
          .where(and(propioCat, sinDirecto, or(eq(estado, "finalizado"), conMarcador, pasoLaHora)))
          .orderBy(desc(fecha), desc(schema.jornadas.numero))
          .limit(1),
      ];
    }),
  ]);

  const idsCandidatos = [...new Set([...idsSemana, ...porCategoria.flat()].map((r) => r.id))];

  const filas = idsCandidatos.length
    ? await db
        .select({
          id: schema.partidos.id,
          competicionId: schema.jornadas.competicionId,
          jornadaId: schema.jornadas.id,
          jornadaNumero: schema.jornadas.numero,
          fecha: schema.partidos.fecha,
          estado: schema.partidos.estado,
          cobertura: coberturaActa,
          golesLocal: schema.partidos.golesLocal,
          golesVisitante: schema.partidos.golesVisitante,
          motivoProvisional,
          localId: local.id,
          localNombre: local.nombre,
          localEscudo: local.escudo,
          localPropio: local.esPropio,
          visitanteId: visitante.id,
          visitanteNombre: visitante.nombre,
          visitanteEscudo: visitante.escudo,
          visitantePropio: visitante.esPropio,
          campo: schema.campos.nombre,
          directoEstado: schema.partidoDirecto.estado,
        })
        .from(schema.partidos)
        .innerJoin(schema.jornadas, eq(schema.jornadas.id, schema.partidos.jornadaId))
        .innerJoin(local, eq(local.id, schema.partidos.equipoLocalId))
        .innerJoin(visitante, eq(visitante.id, schema.partidos.equipoVisitanteId))
        .leftJoin(schema.campos, eq(schema.campos.id, schema.partidos.campoId))
        .leftJoin(schema.partidoDirecto, eq(schema.partidoDirecto.partidoId, schema.partidos.id))
        .where(inArray(schema.partidos.id, idsCandidatos))
        .orderBy(asc(schema.partidos.fecha), asc(schema.jornadas.numero))
    : [];

  const filaPorId = new Map(filas.map((f) => [f.id, f]));
  const preliminar = categorias.map((categoria, i) => {
    const proximo = filaPorId.get(porCategoria[i * 2]?.[0]?.id ?? "") ?? null;
    const ultimo = filaPorId.get(porCategoria[i * 2 + 1]?.[0]?.id ?? "") ?? null;
    return {
      categoria,
      partidosSemana: filas.filter(
        (f) => compPorId.get(f.competicionId)?.categoria === categoria && enSemana(f.fecha, semana),
      ),
      proximo,
      ultimo,
    };
  });

  // Solo los cruces realmente expuestos en la salida se enriquecen con preparación, cambios y tabla.
  const filasVisibles = new Map<string, (typeof filas)[number]>();
  for (const cat of preliminar) {
    for (const f of cat.partidosSemana) filasVisibles.set(f.id, f);
    if (cat.proximo) filasVisibles.set(cat.proximo.id, cat.proximo);
    if (cat.ultimo) filasVisibles.set(cat.ultimo.id, cat.ultimo);
  }
  const idsSenior = [...filasVisibles.values()]
    .filter((f) => compPorId.get(f.competicionId)?.categoria === "Senior")
    .map((f) => f.id);
  const idsPorJugar = [...filasVisibles.values()]
    .filter((f) => f.golesLocal === null)
    .map((f) => f.id);
  const ligasVisibles = [
    ...new Set(
      [...filasVisibles.values()]
        .map((f) => f.competicionId)
        .filter((id) => compPorId.get(id)?.formato === "liga"),
    ),
  ];

  const categoriasSinPartidoEnSemana = preliminar
    .filter((c) => !c.partidosSemana.some((p) => p.estado !== "cancelado"))
    .map((c) => c.categoria);

  const [previas, seleccionados, alineaciones, cambios, entradasTablas, descansosPorCat] =
    await Promise.all([
      idsSenior.length
        ? db
            .select({ partidoId: schema.partidoConvocatorias.partidoId })
            .from(schema.partidoConvocatorias)
            .where(inArray(schema.partidoConvocatorias.partidoId, idsSenior))
        : Promise.resolve([]),
      idsSenior.length
        ? db
            .select({
              partidoId: schema.partidoConvocados.partidoId,
              n: sql<number>`count(*)`,
            })
            .from(schema.partidoConvocados)
            .where(inArray(schema.partidoConvocados.partidoId, idsSenior))
            .groupBy(schema.partidoConvocados.partidoId)
        : Promise.resolve([]),
      idsSenior.length
        ? db
            .select({
              partidoId: schema.partidoAlineaciones.partidoId,
              titular: schema.partidoAlineaciones.titular,
              capitan: schema.partidoAlineaciones.capitan,
            })
            .from(schema.partidoAlineaciones)
            .where(inArray(schema.partidoAlineaciones.partidoId, idsSenior))
        : Promise.resolve([]),
      idsPorJugar.length
        ? db
            .select({
              partidoId: schema.rfgfPartidos.partidoId,
              cambio: schema.rfgfPartidos.cambio,
              cambioEn: schema.rfgfPartidos.cambioEn,
            })
            .from(schema.rfgfPartidos)
            .where(inArray(schema.rfgfPartidos.partidoId, idsPorJugar))
        : Promise.resolve([]),
      Promise.all(
        ligasVisibles.map(async (id) => [id, await clasificacionDeCompeticion(id)] as const),
      ),
      buscarDescansosDeSemana(db, comps, categoriasSinPartidoEnSemana, semana, preliminar),
    ]);

  const previasPor = new Set(previas.map((p) => p.partidoId));
  const seleccionadosPor = new Map(seleccionados.map((p) => [p.partidoId, Number(p.n)]));
  const tablas = new Map(entradasTablas);
  const haceCincoDias = new Date(Date.now() - 5 * 86_400_000).toISOString();

  const construirPartido = (f: (typeof filas)[number]): PartidoDeLaSemana => {
    const comp = compPorId.get(f.competicionId)!;
    const santisoLocal = Boolean(f.localPropio);
    const idSantiso = santisoLocal ? f.localId : f.visitanteId;
    const tabla = tablas.get(f.competicionId);
    const indice = tabla ? tabla.findIndex((fila) => fila.equipoId === idSantiso) : -1;
    const filaSantiso = tabla && indice >= 0 ? tabla[indice] : undefined;
    const idRival = santisoLocal ? f.visitanteId : f.localId;
    const indiceRival = tabla ? tabla.findIndex((fila) => fila.equipoId === idRival) : -1;
    const filaRival = tabla && indiceRival >= 0 ? tabla[indiceRival] : undefined;
    const cambio = cambios.find(
      (c) => c.partidoId === f.id && c.cambio && c.cambioEn && c.cambioEn >= haceCincoDias,
    );
    const clavePropio = santisoLocal ? f.localEscudo : f.visitanteEscudo;
    const claveRival = santisoLocal ? f.visitanteEscudo : f.localEscudo;
    return {
      id: f.id,
      competicionId: f.competicionId,
      competicion: comp.nombre,
      jornadaId: f.jornadaId,
      jornadaNumero: f.jornadaNumero,
      fecha: f.fecha,
      estado: f.estado,
      cobertura: f.cobertura,
      directoEstado: f.directoEstado ?? null,
      santisoLocal,
      santiso: santisoLocal ? f.localNombre : f.visitanteNombre,
      santisoEscudoUrl: clavePropio ? urlMedia(clavePropio) : null,
      rival: {
        nombre: santisoLocal ? f.visitanteNombre : f.localNombre,
        escudoUrl: claveRival ? urlMedia(claveRival) : null,
      },
      golesSantiso: santisoLocal ? f.golesLocal : f.golesVisitante,
      golesRival: santisoLocal ? f.golesVisitante : f.golesLocal,
      motivoProvisional: f.motivoProvisional,
      campo: f.campo,
      federacion: Boolean(comp.enlace),
      cambioFederacion:
        cambio?.cambioEn && f.golesLocal === null
          ? { texto: cambio.cambio, cuando: cambio.cambioEn }
          : null,
      preparacion: {
        convocatoria: previasPor.has(f.id) ? (seleccionadosPor.get(f.id) ?? 0) : null,
        titulares: alineaciones.filter((a) => a.partidoId === f.id && a.titular).length,
        capitan: alineaciones.some((a) => a.partidoId === f.id && a.titular && a.capitan),
      },
      clasificacion:
        tabla && filaSantiso
          ? {
              posicion: indice + 1,
              puntos: filaSantiso.puntos,
              jugados: filaSantiso.jugados,
              equipos: tabla.length,
            }
          : null,
      clasificacionRival: filaRival
        ? { posicion: indiceRival + 1, puntos: filaRival.puntos }
        : null,
    };
  };

  const cacheConstruidos = new Map<string, PartidoDeLaSemana>();
  const deFila = (f: (typeof filas)[number] | null) => {
    if (!f) return null;
    let construido = cacheConstruidos.get(f.id);
    if (!construido) {
      construido = construirPartido(f);
      cacheConstruidos.set(f.id, construido);
    }
    return construido;
  };

  return {
    semana,
    momento,
    categorias: preliminar.map((c) => ({
      categoria: c.categoria,
      partidos: c.partidosSemana.map((f) => deFila(f)!),
      proximo: deFila(c.proximo),
      ultimo: deFila(c.ultimo),
      descanso: descansosPorCat.get(c.categoria) ?? null,
    })),
  };
}

async function buscarDescansosDeSemana(
  db: Awaited<ReturnType<typeof obtenerDb>>["db"],
  comps: { id: string; categoria: Categoria; nombre: string; formato: string }[],
  categoriasSinPartido: Categoria[],
  semana: Semana,
  preliminar: {
    categoria: Categoria;
    proximo: { competicionId: string; jornadaNumero: number; fecha: string | null } | null;
    ultimo: { competicionId: string; jornadaNumero: number } | null;
  }[],
): Promise<Map<Categoria, DescansoDeLaSemana>> {
  const resultado = new Map<Categoria, DescansoDeLaSemana>();
  if (categoriasSinPartido.length === 0) return resultado;

  const compIds = comps.filter((c) => categoriasSinPartido.includes(c.categoria)).map((c) => c.id);
  if (compIds.length === 0) return resultado;

  const inscritosPropios = await db
    .select({
      competicionId: schema.competicionEquipos.competicionId,
      equipoId: schema.equipos.id,
    })
    .from(schema.competicionEquipos)
    .innerJoin(schema.equipos, eq(schema.equipos.id, schema.competicionEquipos.equipoId))
    .where(
      and(
        inArray(schema.competicionEquipos.competicionId, compIds),
        eq(schema.equipos.esPropio, true),
      ),
    );
  if (inscritosPropios.length === 0) return resultado;

  const equipoIds = [...new Set(inscritosPropios.map((i) => i.equipoId))];
  const [explicitos, jornadasEnSemana] = await Promise.all([
    db
      .select({
        competicionId: schema.jornadas.competicionId,
        jornadaId: schema.jornadas.id,
        numero: schema.jornadas.numero,
        fechaInicio: schema.jornadas.fechaInicio,
        fechaFin: schema.jornadas.fechaFin,
        minFechaPartido: sql<
          string | null
        >`(select min(${schema.partidos.fecha}) from ${schema.partidos} where ${schema.partidos.jornadaId} = ${schema.jornadas.id})`,
        maxFechaPartido: sql<
          string | null
        >`(select max(${schema.partidos.fecha}) from ${schema.partidos} where ${schema.partidos.jornadaId} = ${schema.jornadas.id})`,
      })
      .from(schema.jornadaDescansos)
      .innerJoin(schema.jornadas, eq(schema.jornadas.id, schema.jornadaDescansos.jornadaId))
      .where(
        and(
          inArray(schema.jornadas.competicionId, compIds),
          inArray(schema.jornadaDescansos.equipoId, equipoIds),
        ),
      )
      .orderBy(asc(schema.jornadas.numero)),
    db
      .selectDistinct({
        competicionId: schema.jornadas.competicionId,
        jornadaId: schema.jornadas.id,
        numero: schema.jornadas.numero,
      })
      .from(schema.partidos)
      .innerJoin(schema.jornadas, eq(schema.jornadas.id, schema.partidos.jornadaId))
      .where(
        and(
          inArray(schema.jornadas.competicionId, compIds),
          isNotNull(schema.partidos.fecha),
          sql`${schema.partidos.fecha} >= ${semana.desde} and ${schema.partidos.fecha} <= ${`${semana.hasta}T99`}`,
        ),
      )
      .orderBy(asc(schema.jornadas.numero)),
  ]);

  const compPorId = new Map(comps.map((c) => [c.id, c]));

  for (const cat of categoriasSinPartido) {
    const infoCat = preliminar.find((p) => p.categoria === cat);
    // 1. Descanso explícito en `jornada_descansos`.
    const explicito = explicitos.find((d) => {
      const comp = compPorId.get(d.competicionId);
      if (!comp || comp.categoria !== cat) return false;
      const desde = d.fechaInicio ?? d.minFechaPartido?.slice(0, 10) ?? null;
      const hasta = d.fechaFin ?? d.maxFechaPartido?.slice(0, 10) ?? desde;
      if (desde && hasta) return desde <= semana.hasta && hasta >= semana.desde;
      // Sin fechas en la jornada: encaja si está situada entre el último jugado y el próximo.
      return (
        infoCat?.ultimo?.competicionId === d.competicionId &&
        infoCat.proximo?.competicionId === d.competicionId &&
        d.numero === infoCat.ultimo.jornadaNumero + 1 &&
        d.numero === infoCat.proximo.jornadaNumero - 1 &&
        enSemana(infoCat.proximo.fecha, semanaDe(semanaVecina(semana.desde, 1)))
      );
    });
    if (explicito) {
      const comp = compPorId.get(explicito.competicionId)!;
      resultado.set(cat, {
        competicionId: comp.id,
        competicion: comp.nombre,
        jornadaNumero: explicito.numero,
      });
      continue;
    }

    // 2. Liga con jornada en juego esta semana donde el equipo propio inscrito no tiene cruce.
    const candidatas = jornadasEnSemana.filter((j) => {
      const comp = compPorId.get(j.competicionId);
      return comp?.categoria === cat && comp.formato === "liga";
    });
    if (candidatas.length > 0) {
      const propiosCat = inscritosPropios
        .filter((i) => compPorId.get(i.competicionId)?.categoria === cat)
        .map((i) => i.equipoId);
      const conCrucePropio = new Set(
        (
          await db
            .select({ jornadaId: schema.partidos.jornadaId })
            .from(schema.partidos)
            .where(
              and(
                inArray(
                  schema.partidos.jornadaId,
                  candidatas.map((c) => c.jornadaId),
                ),
                or(
                  inArray(schema.partidos.equipoLocalId, propiosCat),
                  inArray(schema.partidos.equipoVisitanteId, propiosCat),
                ),
              ),
            )
        ).map((r) => r.jornadaId),
      );
      const libre = candidatas.find((c) => !conCrucePropio.has(c.jornadaId));
      if (libre) {
        const comp = compPorId.get(libre.competicionId)!;
        resultado.set(cat, {
          competicionId: comp.id,
          competicion: comp.nombre,
          jornadaNumero: libre.numero,
        });
      }
    }
  }

  return resultado;
}
