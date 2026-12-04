import "server-only";

import { schema } from "@santiso/db";
import { parsearFichaPdf, type Ficha, type parsearClasificacionPdf } from "@santiso/actas";
import { and, eq } from "drizzle-orm";
import { parecido } from "@/lib/importar/emparejar";
import { grupoDeEnlace, urlActaPdf, urlJornada } from "@/lib/rfgf/enlace";
import { jornadasPorJugar } from "@/lib/rfgf/horarios";
import { partidosDeJornada } from "@/lib/rfgf/jornada";
import { estaInterrumpido, partidoDeActa } from "@/lib/rfgf/plan";
import type { ComparacionClasificacion } from "@/lib/rfgf/clasificacion";
import { obtenerDb } from "@/lib/server/db";
import { conVinculo, escribirConVinculo, leerVinculo } from "./vinculo";
import { conCandadoRfgf, type OperacionRfgf } from "./candado";
import type { DescargadorRfgf } from "./descargador";
import { sincronizarJugadores, sincronizarUnJugador } from "./jugadores";
import {
  anotar,
  compararConOficial,
  horaLocal,
  paginasDeJornada,
  partidosDeCompeticion,
  puedeHaberTerminado,
  registrarInterrupcion,
  tratarActa,
  tratarActasJornada,
  registrarEscudosJornada,
  tratarJornada,
  type PartidoConEquipos,
  type ResumenRfgf,
} from "./sincronizar";

export interface ResumenPeticionRfgf extends ResumenRfgf {
  /** Actas leídas, incluidas las de equipos ajenos y las que quedan por revisar. */
  actasTratadas: number;
  jugadores: number;
  /** Sin acta publicada, reserva ocupada u otra situación que no es un error. */
  avisos: string[];
}

export interface ResultadoClasificacionRfgf {
  cuadra: boolean;
  jornadaOficial: number | null;
  diferencias: string[];
  /** Una explicación por diferencia; distingue hechos locales de causas acreditadas. */
  motivos: string[];
  avisos: string[];
  errores: string[];
}

const detalleError = (error: unknown) =>
  error instanceof Error ? error.message : "fallo desconocido";

async function competicionEnlazada(competicionId: string) {
  const { db } = await obtenerDb();
  const fila = await leerVinculo(db, competicionId);
  const grupo = fila ? grupoDeEnlace(fila.enlace) : null;
  if (!fila || !grupo)
    throw new Error("La competición no tiene un enlace válido con la federación.");
  return { ...fila, grupo };
}

const resumenVacio = (competicionId: string): ResumenPeticionRfgf => ({
  competicionId,
  competicion: "",
  resultados: 0,
  actas: 0,
  actasTratadas: 0,
  horarios: [],
  revisar: [],
  errores: [],
  jugadores: 0,
  avisos: [],
});

type PeticionRfgf = (
  competicion: Awaited<ReturnType<typeof competicionEnlazada>>,
  resumen: ResumenPeticionRfgf,
  descargador: DescargadorRfgf,
) => Promise<void>;

async function pedirSinCandado(competicionId: string, descargador: DescargadorRfgf, operacion: PeticionRfgf) {
  const resumen = resumenVacio(competicionId);
  const competicion = await competicionEnlazada(competicionId);
  resumen.competicion = competicion.nombre;
  const { db } = await obtenerDb();
  return conVinculo(db, competicion, descargador, async (red) => {
    try {
      await operacion(competicion, resumen, red);
    } catch (error) {
      resumen.errores.push(detalleError(error));
    }
    const texto = [
      resumen.actas ? `${resumen.actas} actas guardadas` : "",
      resumen.actasTratadas ? `${resumen.actasTratadas} actas tratadas` : "",
      resumen.resultados ? `${resumen.resultados} resultados` : "",
      ...resumen.horarios,
      resumen.jugadores ? `${resumen.jugadores} jugadores leídos` : "",
      ...resumen.revisar,
      ...resumen.errores,
      ...resumen.avisos,
    ]
      .filter(Boolean)
      .join(" · ");
    if (texto) {
      await escribirConVinculo(db, (tx) => tx
        .update(schema.rfgfCompeticiones)
        .set({ resumen: texto })
        .where(eq(schema.rfgfCompeticiones.competicionId, competicionId))).catch((error: unknown) => {
          const detalle = detalleError(error);
          if (!resumen.errores.includes(detalle)) resumen.errores.push(detalle);
        });
    }
    return resumen;
  });
}

/** Reserva antes de consultar o descargar; las peticiones concretas no aplazan la pasada diaria. */
function pedir(tipo: OperacionRfgf, competicionId: string, descargador: DescargadorRfgf, operacion: PeticionRfgf) {
  return conCandadoRfgf(tipo, competicionId,
    () => pedirSinCandado(competicionId, descargador, operacion),
    (aviso) => ({ ...resumenVacio(competicionId), avisos: [aviso] }));
}

/** Un PDF y la página de esa jornada; después solo las actas jugadas que faltan o tienen problemas. */
export async function traerJornada(
  competicionId: string,
  numero: number,
  descargador: DescargadorRfgf,
  ahora = new Date(),
): Promise<ResumenPeticionRfgf> {
  return pedir("traer jornada", competicionId, descargador, async (competicion, resumen, descargador) => {
    const { db } = await obtenerDb();
    const [jornada] = await db
      .select({ id: schema.jornadas.id })
      .from(schema.jornadas)
      .where(
        and(eq(schema.jornadas.competicionId, competicionId), eq(schema.jornadas.numero, numero)),
      );
    if (!Number.isInteger(numero) || !jornada)
      throw new Error("Esa jornada no pertenece a la competición.");
    const partidos = await partidosDeCompeticion(competicionId);
    const leerPagina = paginasDeJornada(competicion.grupo, descargador);
    try {
      await tratarJornada(numero, competicion.grupo, partidos, descargador, resumen, true, ahora, undefined, leerPagina);
    } catch (error) {
      resumen.errores.push(`Jornada ${numero} (PDF): ${detalleError(error)}`);
    }
    resumen.actasTratadas = await tratarActasJornada(
      numero,
      competicion.grupo,
      { id: competicionId, categoria: competicion.categoria },
      await partidosDeCompeticion(competicionId),
      descargador,
      resumen,
      true,
      ahora,
      leerPagina,
    );
  });
}

/** Comprueba el estado publicado antes de volver a traer el acta de un solo partido. */
export async function traerActa(
  competicionId: string,
  partidoId: string,
  descargador: DescargadorRfgf,
  ahora = new Date(),
): Promise<ResumenPeticionRfgf> {
  return pedir("traer acta", competicionId, descargador, async (competicion, resumen, descargador) => {
    const partidos = await partidosDeCompeticion(competicionId);
    const partido = partidos.find((p) => p.id === partidoId);
    if (!partido) throw new Error("Ese partido no pertenece a la competición.");
    // Forzar permite corregir lo guardado, pero un PDF durante el partido puede ser parcial.
    const pudoAcabar = puedeHaberTerminado(partido.fecha, ahora);
    if (!pudoAcabar && !partido.conMarcador && !estaInterrumpido(partido)) {
      resumen.avisos.push(
        "Aún no publicada. El partido aún puede estar en juego. Vuelve a intentarlo más tarde.",
      );
      return;
    }
    const candidatos = partidos.filter((p) => p.jornada === partido.jornada);
    const pagina = partidosDeJornada(
      await descargador.html(urlJornada(competicion.grupo, partido.jornada)),
    );
    await registrarEscudosJornada(pagina, candidatos, partido.jornada, resumen);
    const cruces = pagina.filter(
      (p) => partidoDeActa(p.local, p.visitante, candidatos)?.id === partidoId,
    );
    const publicado = cruces.length === 1 ? cruces[0] : undefined;
    if (publicado?.estado) {
      await registrarInterrupcion(partido, publicado.estado, resumen, true);
      return;
    }
    if (publicado && !publicado.codActa && estaInterrumpido(partido)) {
      await tratarJornada(
        partido.jornada,
        competicion.grupo,
        candidatos,
        descargador,
        resumen,
        false,
        ahora,
        { partidoId, pagina },
      );
      if (resumen.horarios.length) return;
    }
    if (!pudoAcabar) {
      resumen.avisos.push(
        "Aún no publicada. El partido aún puede estar en juego. Vuelve a intentarlo más tarde.",
      );
      return;
    }
    if (cruces.length > 1 || (!publicado && pagina.length) ||
      (publicado?.codActa && pagina.filter((c) => c.codActa === publicado.codActa).length !== 1)) {
      resumen.revisar.push("No se pudo identificar el cruce en la jornada.");
      return;
    }
    const codActa = publicado?.codActa;
    if (!codActa) {
      resumen.avisos.push(
        partido.marcadorOficial
          ? "Solo marcador. La federación todavía no tiene acta de ese partido."
          : "Aún no publicada. La federación todavía no tiene acta de ese partido.",
      );
      return;
    }
    await procesarActaPedida(
      codActa,
      competicion,
      partido,
      candidatos,
      descargador,
      resumen,
      ahora,
    );
  });
}

/** Si falta el cruce local, la propia acta identifica equipos y jornada con una sola descarga. */
export async function traerActaPorCodigo(
  competicionId: string,
  codActa: string,
  descargador: DescargadorRfgf,
  ahora = new Date(),
): Promise<ResumenPeticionRfgf> {
  return pedir("traer acta", competicionId, descargador, async (competicion, resumen, descargador) => {
    const pdf = await descargador.pdf(urlActaPdf(competicion.grupo, codActa));
    const ficha = await parsearFichaPdf(pdf);
    const candidatos = (await partidosDeCompeticion(competicionId)).filter(
      (p) => p.jornada === ficha.jornada,
    );
    const partido = partidoDeActa(ficha.local.nombre, ficha.visitante.nombre, candidatos);
    if (!partido) {
      resumen.revisar.push("Sigue sin encontrarse el partido de esta acta en la jornada.");
      return;
    }
    if (!puedeHaberTerminado(partido.fecha, ahora)) {
      resumen.avisos.push(
        "Aún no publicada. El partido aún puede estar en juego. Vuelve a intentarlo más tarde.",
      );
      return;
    }
    await procesarActaPedida(
      codActa,
      competicion,
      partido,
      candidatos,
      descargador,
      resumen,
      ahora,
      { pdf, ficha },
    );
  });
}

async function procesarActaPedida(
  codActa: string,
  competicion: Awaited<ReturnType<typeof competicionEnlazada>>,
  partido: PartidoConEquipos,
  candidatos: PartidoConEquipos[],
  descargador: DescargadorRfgf,
  resumen: ResumenPeticionRfgf,
  ahora: Date,
  leida?: { pdf: Uint8Array; ficha: Ficha },
) {
  const { competicionId } = resumen;
  const salida = { aviso: "" };
  try {
    await tratarActa(
      codActa,
      competicion.grupo,
      { id: competicionId, categoria: competicion.categoria },
      partido,
      candidatos,
      descargador,
      resumen,
      salida,
      true,
      ahora,
      leida,
    );
    resumen.actasTratadas = 1;
    if (salida.aviso && !resumen.revisar.length)
      resumen.avisos.push("Solo marcador. " + salida.aviso);
    const { db } = await obtenerDb();
    await escribirConVinculo(db, (tx) => tx
      .update(schema.rfgfActas)
      .set({ aviso: salida.aviso, actualizadoEn: ahora.toISOString() })
      .where(eq(schema.rfgfActas.codActa, codActa)));
  } catch (error) {
    await anotar(codActa, competicionId, partido.id, "error", detalleError(error), false);
    throw error;
  }
}

/** Todos los PDF de jornadas por jugar. La selección por jornada conserva el criterio de fechas existente. */
export async function traerHorarios(
  competicionId: string,
  descargador: DescargadorRfgf,
  ahora = new Date(),
): Promise<ResumenPeticionRfgf> {
  return pedir("traer horarios", competicionId, descargador, async (competicion, resumen, descargador) => {
    const partidos = await partidosDeCompeticion(competicionId);
    const numeros = [...new Set(partidos.map((p) => p.jornada))]
      .filter(
        (n) =>
          jornadasPorJugar(
            partidos.filter((p) => p.jornada === n),
            horaLocal(ahora),
          ).length > 0,
      )
      .sort((a, b) => a - b);
    for (const numero of numeros) {
      try {
        await tratarJornada(numero, competicion.grupo, partidos, descargador, resumen, false, ahora);
      } catch (error) {
        resumen.errores.push(`Jornada ${numero} (PDF): ${detalleError(error)}`);
      }
    }
    if (!resumen.errores.length) {
      const { db } = await obtenerDb();
      await escribirConVinculo(db, (tx) => tx
        .update(schema.rfgfCompeticiones)
        .set({ horariosEn: ahora.toISOString() })
        .where(eq(schema.rfgfCompeticiones.competicionId, competicionId)));
    }
  });
}

/** Una pasada de jugadores: como mucho cuatro fichas, más el partido usado para identificarlos si es nuevo. */
/** Las cifras oficiales de un jugador concreto, ya. */
export async function traerCifrasDeJugador(
  competicionId: string,
  codigo: string,
  descargador: DescargadorRfgf,
  ahora = new Date(),
): Promise<ResumenPeticionRfgf> {
  return conCandadoRfgf("traer cifras", competicionId,
    () => traerCifrasDeJugadorSinCandado(competicionId, codigo, descargador, ahora),
    (aviso) => ({ ...resumenVacio(competicionId), avisos: [aviso] }));
}

export async function traerCifrasDeJugadorSinCandado(
  competicionId: string,
  codigo: string,
  descargador: DescargadorRfgf,
  ahora = new Date(),
) {
  return pedirSinCandado(competicionId, descargador, async (_competicion, resumen, descargador) => {
    if (await sincronizarUnJugador(competicionId, codigo, descargador, ahora)) resumen.jugadores = 1;
    else resumen.avisos.push("La federación aún no tiene a ese jugador en ninguna acta leída.");
  });
}

export async function traerCifrasJugadores(
  competicionId: string,
  descargador: DescargadorRfgf,
  ahora = new Date(),
): Promise<ResumenPeticionRfgf> {
  return pedir("traer cifras", competicionId, descargador, async (competicion, resumen, descargador) => {
    resumen.jugadores = await sincronizarJugadores(
      competicionId,
      competicion.categoria,
      competicion.grupo,
      descargador,
      ahora,
    );
    if (!resumen.jugadores)
      resumen.avisos.push("No hay jugadores con un acta de referencia para leer sus cifras.");
  });
}

async function motivosDeComparacion(
  competicionId: string,
  comparacion: ComparacionClasificacion,
  ahora: Date,
): Promise<string[]> {
  const partidos = await partidosDeCompeticion(competicionId);
  return comparacion.diferencias.map((diferencia) => {
    const equipo = diferencia.split(":")[0]!;
    const conocidos: string[] = [];
    if (diferencia.includes("puntos de sanción"))
      conocidos.push("Sanción de puntos publicada por la federación.");
    const delEquipo = partidos.filter(
      (p) =>
        p.jornada <= comparacion.jornada &&
        (parecido(equipo, p.local) >= 0.5 || parecido(equipo, p.visitante) >= 0.5) &&
        (p.conMarcador || (p.fecha && p.fecha <= horaLocal(ahora))),
    );
    for (const p of delEquipo) {
      const cruce = `J${p.jornada} ${p.local} – ${p.visitante}`;
      if (!p.conMarcador)
        conocidos.push(
          `${cruce}: fecha pasada sin resultado en el Studio; no consta aquí si llegó a jugarse.`,
        );
      if (p.conMarcador && (!p.conEventos || (p.propio && !p.conActa)))
        conocidos.push(
          `${cruce}: jugado sin acta completa o sin eventos en el Studio; esto no acredita la causa de la diferencia de clasificación.`,
        );
    }
    // La diferencia ya se enseña al lado: aquí solo va su explicación.
    return conocidos.length ? conocidos.join(" ") : "No hay un motivo conocido para esta diferencia.";
  });
}

/** Compara primero; solo si difiere recupera PDF de jornadas jugadas sin resultado y contrasta de nuevo. */
export async function actualizarClasificacion(
  competicionId: string,
  descargador: DescargadorRfgf,
  ahora = new Date(),
): Promise<ResultadoClasificacionRfgf> {
  const vacio: ResultadoClasificacionRfgf = {
    cuadra: false,
    jornadaOficial: null,
    diferencias: [],
    motivos: [],
    avisos: [],
    errores: [],
  };
  return conCandadoRfgf(
    "comparar clasificación",
    competicionId,
    async () => {
      const competicion = await competicionEnlazada(competicionId);
      if (competicion.formato !== "liga")
        return { ...vacio, avisos: ["Esta competición no tiene clasificación de liga."] };
      const { db } = await obtenerDb();
      return conVinculo(db, competicion, descargador, async (descargador) => {
        const partidos = await partidosDeCompeticion(competicionId);
        const jugados = partidos.filter(
          (p) => p.conMarcador || (p.fecha && p.fecha <= horaLocal(ahora)),
        );
        if (!jugados.length)
          return { ...vacio, avisos: ["Todavía no hay jornadas jugadas que comparar."] };
        const jornada = Math.max(...jugados.map((p) => p.jornada));
        const errores: string[] = [];
        const leidas = new Map<string, Awaited<ReturnType<typeof parsearClasificacionPdf>>>();
        try {
          let comparacion = await compararConOficial(
            competicionId,
            competicion.grupo,
            descargador,
            ahora,
            jornada,
            leidas,
          );
          if (!comparacion)
            return {
              ...vacio,
              avisos: ["La federación no ha devuelto una clasificación oficial con equipos."],
            };
          if (comparacion.diferencias.length) {
            const pendientes = [
              ...new Set(
                jugados
                  .filter((p) => !p.conMarcador && p.jornada <= comparacion!.jornada)
                  .map((p) => p.jornada),
              ),
            ].sort((a, b) => a - b);
            const resumen = resumenVacio(competicionId);
            for (const numero of pendientes) {
              try {
                await tratarJornada(numero, competicion.grupo, partidos, descargador, resumen, false, ahora);
              } catch (error) {
                errores.push(`Jornada ${numero}: ${detalleError(error)}`);
              }
            }
            if (pendientes.length) {
              const nueva = await compararConOficial(
                competicionId,
                competicion.grupo,
                descargador,
                ahora,
                comparacion.jornada,
                leidas,
              );
              if (nueva) comparacion = nueva;
              else errores.push("No se pudo volver a contrastar la clasificación oficial.");
            }
          }
          await escribirConVinculo(db, (tx) => tx
            .update(schema.rfgfCompeticiones)
            .set({ clasificacion: comparacion })
            .where(and(eq(schema.rfgfCompeticiones.competicionId, competicionId), eq(schema.rfgfCompeticiones.enlace, competicion.enlace))));
          return {
            cuadra: comparacion.diferencias.length === 0 && errores.length === 0,
            jornadaOficial: comparacion.jornada,
            diferencias: comparacion.diferencias,
            motivos: await motivosDeComparacion(competicionId, comparacion, ahora),
            avisos: [],
            errores,
          };
        } catch (error) {
          return { ...vacio, errores: [...errores, detalleError(error)] };
        }
      });
    },
    (aviso) => ({ ...vacio, avisos: [aviso] }),
  );
}
