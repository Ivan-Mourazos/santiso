import "server-only";

import {
  marcadorDeFichaPdf,
  parsearClasificacionPdf,
  parsearFichaPdf,
  parsearJornadaPdf,
  type Ficha,
} from "@santiso/actas";
import { schema, type Db } from "@santiso/db";
import { aliasedTable, and, eq, inArray, isNotNull, ne, or, sql } from "drizzle-orm";
import { enlazarActa } from "@/lib/actas/enlazar";
import { actaDeFicha } from "@/lib/actas/ficha-a-acta";
import { mejorCampo } from "@/lib/importar/emparejar";
import {
  grupoDeEnlace,
  urlActaPdf,
  urlClasificacionPdf,
  urlJornada,
  urlJornadaPdf,
  type GrupoRfgf,
} from "@/lib/rfgf/enlace";
import {
  cambioDeHorario,
  fechaBreve,
  fechaDeFederacion,
  DIAS_BUSCANDO_ARBITRO,
  jornadasPorJugar,
  jornadasSinArbitro,
  nombreDeArbitro,
  tocaMirarHorarios,
} from "@/lib/rfgf/horarios";
import { partidosDeJornada, type PartidoRfgf } from "@/lib/rfgf/jornada";
import { alineacionesDeFicha, eventosDeFicha } from "@/lib/liga/eventos";
import {
  tocaPasadaDiaria,
  estaInterrumpido,
  jornadasSinEventos,
  jornadasPendientes,
  partidoDeActa,
  type PartidoLocal,
} from "@/lib/rfgf/plan";
import { actualizarTablaOficial, compararClasificacion } from "@/lib/rfgf/clasificacion";
import { guardarActaCompleta } from "../guardar-acta";
import {
  acreditarMarcador,
  estadoFederativoPartido,
  correccionPendiente,
  esperarCorreccion,
} from "./estado-partido";
import {
  cambiarCampoPartido,
  cambiarFechaPartido,
  guardarMarcador,
} from "@/lib/server/partidos";
import { escribirCampo } from "@/lib/server/campos";
import { comprobarVinculoEnCurso, conVinculo, escribirConVinculo, exigirVinculo, leerVinculo, type Vinculo } from "./vinculo";
import { listarCampos } from "@/lib/server/consultas/campos";
import { leerClasificacion } from "@/lib/server/consultas/clasificacion";
import { listarJugadores } from "@/lib/server/consultas/jugadores";
import { obtenerDb } from "@/lib/server/db";
import { PausaFederacion } from "./cuota";
import type { DescargadorRfgf } from "./descargador";
import { actualizarCrucesDeCopa } from "./calendario";
import { sincronizarJugadores } from "./jugadores";
import { guardarSalud } from "./salud";
import { conCandadoRfgf } from "./candado";
import { registrarEscudosObservados } from "./escudos";

type EstadoActa = (typeof schema.ESTADOS_ACTA_RFGF)[number];

export interface ResumenRfgf {
  competicionId: string;
  competicion: string;
  /** Marcadores guardados en esta pasada. */
  resultados: number;
  /** Actas del Santiso guardadas enteras en esta pasada. */
  actas: number;
  pendiente?: boolean;
  actasTratadas?: number;
  /** Cruces de copa añadidos tras un sorteo. */
  crucesNuevos?: number;
  /** Cambios de día, hora o campo traídos de la federación, uno por línea. */
  horarios: string[];
  /** Actas que no se pudieron guardar solas, con el motivo. */
  revisar: string[];
  errores: string[];
}

/** Un acta suele cerrarse el mismo día; pasado este plazo ya solo se mira una vez al día. */
const DIAS_RECIENTES = 10;
const AVISO_CORRECCION = "Marcador corregido por la federación. Pendiente de validar el acta.";

/** Jornadas con algún partido con marcador jugado en los últimos `dias` días. */
export function jornadasJugadasRecientes(
  partidos: readonly PartidoLocal[],
  ahora: string,
  dias: number,
): number[] {
  const desde = horaLocal(new Date(new Date(`${ahora}:00`).getTime() - dias * 86_400_000));
  return [
    ...new Set(
      partidos
        .filter((p) => p.conMarcador && p.fecha && p.fecha <= ahora && p.fecha >= desde)
        .map((p) => p.jornada),
    ),
  ].sort((a, b) => b - a);
}

/** Hora local de pared con el formato de `partidos.fecha`. */
export function horaLocal(ahora: Date): string {
  const dos = (n: number) => String(n).padStart(2, "0");
  return `${ahora.getFullYear()}-${dos(ahora.getMonth() + 1)}-${dos(ahora.getDate())}T${dos(ahora.getHours())}:${dos(ahora.getMinutes())}`;
}

/** 90 minutos de juego más 30 para el descanso, el añadido y pequeños retrasos. */
const MARGEN_FIN_PARTIDO_MS = 2 * 60 * 60_000;

/** Compara horas de pared, igual que el resto de la planificación de la federación. */
export function puedeHaberTerminado(fecha: string | null, ahora: Date): boolean {
  if (!fecha) return true;
  const ahoraLocal = horaLocal(ahora);
  // Si solo se conoce el día, se espera al día siguiente.
  if (fecha.length === 10) return fecha < ahoraLocal.slice(0, 10);
  return Date.parse(`${ahoraLocal}Z`) - Date.parse(`${fecha}Z`) >= MARGEN_FIN_PARTIDO_MS;
}

/** Un partido con los equipos de cada lado, para apuntar a quién pertenece cada evento. */
export type PartidoConEquipos = PartidoLocal & {
  marcadorOficial?: boolean;
  pendiente?: string | null;
  equipos: { local: string; visitante: string };
  golesLocal: number | null;
  golesVisitante: number | null;
  arbitro: string | null;
};

export async function partidosDeCompeticion(competicionId: string, tx?: Transaccion | Db): Promise<PartidoConEquipos[]> {
  const db = tx ?? (await obtenerDb()).db;
  const local = aliasedTable(schema.equipos, "local");
  const visitante = aliasedTable(schema.equipos, "visitante");
  const filas = await db
    .select({
      id: schema.partidos.id,
      jornada: schema.jornadas.numero,
      local: local.nombre,
      visitante: visitante.nombre,
      localPropio: local.esPropio,
      visitantePropio: visitante.esPropio,
      fecha: schema.partidos.fecha,
      campoId: schema.partidos.campoId,
      ...estadoFederativoPartido,
      pendiente: correccionPendiente,
      arbitro: schema.partidos.arbitro,
      golesLocal: schema.partidos.golesLocal,
      golesVisitante: schema.partidos.golesVisitante,
      participaciones: sql<number>`(select count(*) from ${schema.partidoParticipaciones} where ${schema.partidoParticipaciones.partidoId} = ${schema.partidos.id})`,
      tratada: sql<number>`exists (select 1 from ${schema.rfgfActas} where ${schema.rfgfActas.partidoId} = ${schema.partidos.id} and ${schema.rfgfActas.estado} <> 'error')`,
      equipoLocalId: schema.partidos.equipoLocalId,
      equipoVisitanteId: schema.partidos.equipoVisitanteId,
    })
    .from(schema.partidos)
    .innerJoin(schema.jornadas, eq(schema.jornadas.id, schema.partidos.jornadaId))
    .innerJoin(local, eq(local.id, schema.partidos.equipoLocalId))
    .innerJoin(visitante, eq(visitante.id, schema.partidos.equipoVisitanteId))
    .where(eq(schema.jornadas.competicionId, competicionId));
  return filas.map((f) => ({
    id: f.id,
    jornada: f.jornada,
    local: f.local,
    visitante: f.visitante,
    fecha: f.fecha,
    campoId: f.campoId,
    conArbitro: Boolean(f.arbitro),
    arbitro: f.arbitro,
    estado: f.estado,
    conMarcador: f.golesLocal !== null,
    pendiente: f.pendiente,
    marcadorOficial: f.origen === "federacion",
    golesLocal: f.golesLocal,
    golesVisitante: f.golesVisitante,
    propio: f.localPropio || f.visitantePropio,
    conActa: Number(f.participaciones) > 0,
    conEventos: f.cobertura === "leida",
    actaTratada: Boolean(f.tratada),
    equipos: { local: f.equipoLocalId, visitante: f.equipoVisitanteId },
  }));
}

/** Guarda juntos el estado y la retirada del marcador. El acta propia se conserva para revisar. */
export async function registrarInterrupcion(
  partido: PartidoConEquipos,
  publicado: NonNullable<PartidoRfgf["estado"]>,
  resumen: ResumenRfgf,
  mostrarSinCambios = false,
) {
  // Las vistas rotulan «cancelado» como «Suspendido» si la competición está enlazada a la RFGF.
  const estado = publicado === "suspendido" ? "cancelado" : "aplazado";
  const cruce = `J${partido.jornada} ${partido.local} – ${partido.visitante}`;
  const motivo = `La federación marca el partido como ${publicado}.`;
  const conActa = "Se conserva el acta del Santiso. Revísala.";
  const { db } = await obtenerDb();
  const { cambiado, actaPropia } = await escribirConVinculo(db, async (tx) => {
    const [fila] = await tx
      .update(schema.partidos)
      .set({ estado, golesLocal: null, golesVisitante: null })
      .where(
        and(
          eq(schema.partidos.id, partido.id),
          or(ne(schema.partidos.estado, estado), isNotNull(schema.partidos.golesLocal)),
        ),
      )
      .returning({ id: schema.partidos.id });
    const actas = await tx
      .select({ estado: schema.rfgfActas.estado })
      .from(schema.rfgfActas)
      .where(eq(schema.rfgfActas.partidoId, partido.id));
    const [propia] = partido.propio
      ? await tx
          .select({
            participaciones: sql<number>`exists (select 1 from ${schema.partidoParticipaciones} where ${schema.partidoParticipaciones.partidoId} = ${schema.partidos.id})`,
            eventos: sql<number>`exists (select 1 from ${schema.partidoEventos} where ${schema.partidoEventos.partidoId} = ${schema.partidos.id})`,
          })
          .from(schema.partidos)
          .where(eq(schema.partidos.id, partido.id))
      : [];
    const actaPropia = Boolean(
      propia &&
      (propia.participaciones || propia.eventos || actas.some((a) => a.estado === "guardada")),
    );
    if (fila) {
      const valor = { interrumpido: true };
      await tx
        .insert(schema.ajustes)
        .values({ id: "rfgf:marcador:" + partido.id, valor })
        .onConflictDoUpdate({ target: schema.ajustes.id, set: { valor } });
      await tx.delete(schema.ligaEventos).where(eq(schema.ligaEventos.partidoId, partido.id));
      await tx
        .delete(schema.ligaAlineaciones)
        .where(eq(schema.ligaAlineaciones.partidoId, partido.id));
      if (actaPropia) {
        await tx
          .update(schema.rfgfActas)
          .set({ estado: "revisar", aviso: `${motivo} ${conActa}`, eventos: false })
          .where(eq(schema.rfgfActas.partidoId, partido.id));
      } else {
        await tx.delete(schema.rfgfActas).where(eq(schema.rfgfActas.partidoId, partido.id));
      }
    }
    return { cambiado: Boolean(fila), actaPropia };
  });
  if (cambiado || mostrarSinCambios) resumen.horarios.unshift(`${cruce}: ${motivo}`);
  if ((cambiado || mostrarSinCambios) && actaPropia) resumen.revisar.push(`${cruce}: ${conActa}`);
}

export async function anotar(
  codActa: string,
  competicionId: string,
  partidoId: string | null,
  estado: EstadoActa,
  detalle: string,
  /** Solo una lectura completa acredita los eventos. */
  eventos = false,
  transaccion?: Transaccion,
  alineacionesEn?: string,
) {
  const valores = { competicionId, partidoId, estado, detalle: detalle.slice(0, 500), eventos, ...(alineacionesEn && { alineacionesEn }) };
  const escribir = (conexion: Transaccion) => conexion
    .insert(schema.rfgfActas)
    .values({ codActa, ...valores })
    .onConflictDoUpdate({ target: schema.rfgfActas.codActa, set: valores });
  if (transaccion) await escribir(transaccion);
  else await escribirConVinculo((await obtenerDb()).db, escribir);
}

/** El campo del catálogo si ya está; si no, se da de alta con las reglas de siempre. */
async function campoDeFederacion(nombre: string, tx: Transaccion): Promise<string> {
  const conocido = mejorCampo(nombre, "", await listarCampos(tx));
  if (conocido) return conocido;
  const campo = await escribirCampo(tx, nombre, null);
  return campo.id;
}

/** Comparte la página oficial entre horarios y actas durante una sola operación. */
export function paginasDeJornada(grupo: GrupoRfgf, red: DescargadorRfgf) {
  const paginas = new Map<number, Promise<PartidoRfgf[]>>();
  return (numero: number) => {
    let pagina = paginas.get(numero);
    if (!pagina) {
      pagina = red.html(urlJornada(grupo, numero)).then(partidosDeJornada);
      paginas.set(numero, pagina);
    }
    return pagina;
  };
}

/**
 * Lee el PDF de una jornada y pone al día lo que traiga: el marcador de los partidos jugados
 * que aún no lo tienen y, de los que quedan por jugar, día, hora y campo. Devuelve cuántas
 * cosas cambió. Una sola descarga por jornada.
 */
export async function tratarJornada(
  jornada: number,
  grupo: GrupoRfgf,
  partidos: readonly PartidoConEquipos[],
  descargador: DescargadorRfgf,
  resumen: ResumenRfgf,
  /** A mano la publicación oficial también corrige un resultado anterior. */
  actualizarResultados = false,
  ahora = new Date(),
  peticion?: { partidoId: string; pagina: PartidoRfgf[] },
  leerPagina = paginasDeJornada(grupo, descargador),
): Promise<number> {
  const leida = await parsearJornadaPdf(await descargador.pdf(urlJornadaPdf(grupo, jornada)));
  // Una ronda de copa no va numerada: ahí responde el cruce, que debe ser de esta jornada.
  if (leida.numero !== null && leida.numero !== jornada) {
    throw new Error("La federación devolvió otra jornada.");
  }
  const candidatos = partidos.filter((p) => p.jornada === jornada);
  const { db } = await obtenerDb();
  let pagina = peticion?.pagina;
  let cambios = 0;
  const crucesPdf = leida.partidos.map((enPdf) => ({
    enPdf,
    partido: partidoDeActa(enPdf.local, enPdf.visitante, candidatos),
  }));
  for (const { enPdf, partido } of crucesPdf) {
    // Si el cruce no se reconoce no se toca nada: de eso ya avisa la lectura de actas.
    if (!partido || (peticion && partido.id !== peticion.partidoId)) continue;
    if (crucesPdf.filter((c) => c.partido?.id === partido.id).length !== 1) {
      resumen.revisar.push("Cruce ambiguo en el PDF de jornada.");
      continue;
    }
    // El árbitro sale en cuanto la jornada se cierra, tenga o no marcador ya el partido. Si la
    // federación lo corrige después, manda lo suyo: ya se tiene el PDF y no cuesta nada.
    const arbitro = enPdf.arbitro ? nombreDeArbitro(enPdf.arbitro) : null;
    if (arbitro && arbitro !== partido.arbitro) {
      await escribirConVinculo(db, (tx) => tx.update(schema.partidos).set({ arbitro }).where(eq(schema.partidos.id, partido.id)));
    }
    if (partido.conMarcador && !actualizarResultados) continue;

    if (enPdf.marcador) {
      // Si la web ya confirmó la interrupción, solo un acta cerrada acredita que se jugó.
      if (estaInterrumpido(partido)) continue;
      if (!puedeHaberTerminado(partido.fecha, ahora)) continue;
      const [local, visitante] = enPdf.marcador;
      const distinto = partido.golesLocal !== local || partido.golesVisitante !== visitante;
      if (partido.pendiente === `${local}–${visitante}`) continue;
      if (partido.pendiente || (distinto && (partido.conActa || partido.actaTratada))) {
        await escribirConVinculo(db, async (tx) => {
          await esperarCorreccion(tx, partido.id, local, visitante);
          await tx
            .update(schema.rfgfActas)
            .set({ estado: "revisar", eventos: false, aviso: AVISO_CORRECCION })
            .where(eq(schema.rfgfActas.partidoId, partido.id));
        });
        cambios += 1;
        continue;
      }
      if (!distinto && partido.marcadorOficial && !partido.pendiente) continue;
      await escribirConVinculo(db, async (tx) => {
        if (distinto) {
          const guardado = await guardarMarcador(partido.id, String(local), String(visitante), tx);
          if (!guardado.ok) throw new Error(guardado.error);
        }
        await acreditarMarcador(tx, partido.id, local, visitante);
        // Recién importado, un partido ya jugado no tiene ni día ni campo: sin ellos no se buscaría
        // su acta. Solo se rellena; lo que ya tuviera lo pone al día la pasada de horarios.
        if (distinto && !partido.fecha) {
          const fecha = await cambiarFechaPartido(
            partido.id,
            fechaDeFederacion(enPdf.fecha, enPdf.hora), tx,
          );
          if (!fecha.ok) throw new Error(fecha.error);
          if (enPdf.campo && !partido.campoId) {
            const campoId = await campoDeFederacion(enPdf.campo, tx);
            const campo = await cambiarCampoPartido(partido.id, campoId, tx);
            if (!campo.ok) throw new Error(campo.error);
          }
        }
      });
      if (!distinto) continue;
      resumen.resultados += 1;
      cambios += 1;
      continue;
    }
    // La ausencia de resultado en el PDF no borra uno que ya estuviera guardado.
    if (partido.conMarcador) continue;

    const federacion = {
      fecha: fechaDeFederacion(enPdf.fecha, enPdf.hora),
      campo: enPdf.campo ?? "",
    };
    const cambio = cambioDeHorario(federacion, partido);
    if (estaInterrumpido(partido)) {
      if (!cambio.fecha || federacion.fecha <= horaLocal(ahora)) continue;
      const [anterior] = await db
        .select({ fecha: schema.rfgfPartidos.fecha })
        .from(schema.rfgfPartidos)
        .where(eq(schema.rfgfPartidos.partidoId, partido.id));
      if (anterior?.fecha === federacion.fecha) continue;
      pagina ??= await leerPagina(jornada);
      const cruces = pagina.filter(
        (c) => partidoDeActa(c.local, c.visitante, candidatos)?.id === partido.id,
      );
      if (cruces.length !== 1 || cruces[0]!.estado || cruces[0]!.codActa) continue;
    }
    const dicho = await escribirConVinculo(db, async (tx) => {
      if (estaInterrumpido(partido)) {
        await tx.update(schema.partidos).set({ estado: "programado" }).where(eq(schema.partidos.id, partido.id));
      }
      const detalle: string[] = [];
      let pisa = false;
      if (cambio.fecha) {
        const fecha = await cambiarFechaPartido(partido.id, cambio.fecha, tx);
        if (!fecha.ok) throw new Error(fecha.error);
        detalle.push(fechaBreve(cambio.fecha));
        if (partido.fecha) pisa = true;
      }
      if (cambio.campo) {
        const campoId = await campoDeFederacion(cambio.campo, tx);
        if (campoId !== partido.campoId) {
          const campo = await cambiarCampoPartido(partido.id, campoId, tx);
          if (!campo.ok) throw new Error(campo.error);
          detalle.push(cambio.campo);
          if (partido.campoId) pisa = true;
        }
      }
      const aviso = pisa ? { cambio: detalle.join(" · "), cambioEn: ahora.toISOString() } : {};
      await tx.insert(schema.rfgfPartidos)
        .values({ partidoId: partido.id, ...federacion, ...aviso })
        .onConflictDoUpdate({ target: schema.rfgfPartidos.partidoId, set: { ...federacion, ...aviso } });
      return detalle;
    });
    if (dicho.length) {
      const linea = `J${jornada} ${partido.local} – ${partido.visitante}: ${dicho.join(" · ")}`;
      if (partido.propio) resumen.horarios.unshift(linea);
      else resumen.horarios.push(linea);
      cambios += 1;
    }
  }
  return cambios;
}

/**
 * Apunta los goles, las tarjetas y las alineaciones de un acta en las tablas de la liga,
 * sustituyendo lo que hubiera.
 */
async function guardarEventosDeLiga(partido: PartidoConEquipos, ficha: Ficha, tx: Transaccion) {
  const filas = eventosDeFicha(ficha).map(({ lado, ...evento }) => ({
    partidoId: partido.id,
    equipoId: partido.equipos[lado],
    ...evento,
  }));
  await tx.delete(schema.ligaEventos).where(eq(schema.ligaEventos.partidoId, partido.id));
  if (filas.length) await tx.insert(schema.ligaEventos).values(filas);
  await guardarAlineacionesDeLiga(partido, ficha, tx);
}

type Transaccion = Parameters<
  Parameters<Awaited<ReturnType<typeof obtenerDb>>["db"]["transaction"]>[0]
>[0];

/** Sustituye las alineaciones de un partido de la liga por las de su acta. */
export async function guardarAlineacionesDeLiga(
  partido: { id: string; equipos: { local: string; visitante: string } },
  ficha: Ficha,
  tx: Transaccion,
) {
  const alineados = alineacionesDeFicha(ficha).map(({ lado, ...alineado }) => ({
    partidoId: partido.id,
    equipoId: partido.equipos[lado],
    ...alineado,
  }));
  await tx.delete(schema.ligaAlineaciones).where(eq(schema.ligaAlineaciones.partidoId, partido.id));
  if (alineados.length) await tx.insert(schema.ligaAlineaciones).values(alineados);
}

/**
 * Trae un acta cerrada: apunta sus goles y tarjetas para las tablas de la liga, guarda el
 * marcador si falta y, si juega el Santiso y todo cuadra, el acta entera.
 */
export async function tratarActa(
  codActa: string,
  grupo: GrupoRfgf,
  competicion: { id: string; categoria: string },
  enLaWeb: { local: string; visitante: string },
  candidatos: readonly PartidoConEquipos[],
  descargador: DescargadorRfgf,
  resumen: ResumenRfgf,
  /** Lo que conviene dejar a la vista del acta aunque lo demás se haya guardado. */
  salida: { aviso: string },
  /** Corrección explícita: sustituye también lo ya guardado. */
  forzar = false,
  ahora = new Date(),
  leida?: { pdf: Uint8Array; ficha: Ficha },
) {
  const cruce = `${enLaWeb.local} – ${enLaWeb.visitante}`;
  const partido = partidoDeActa(enLaWeb.local, enLaWeb.visitante, candidatos);
  if (!partido) {
    resumen.revisar.push(`${cruce}: no encuentro ese partido en la jornada.`);
    return anotar(codActa, competicion.id, null, "revisar", "No se encontró el partido.");
  }
  if (!puedeHaberTerminado(partido.fecha, ahora)) return;
  // Un fallo de red sale de aquí como excepción y se reintenta en la siguiente pasada. Lo que
  // venga después (no saber leer el PDF) no mejora reintentando: queda para revisar.
  const pdf = leida?.pdf ?? (await descargador.pdf(urlActaPdf(grupo, codActa)));
  // Primero la lectura completa, que es la exacta. Si tropieza con algo (un evento escrito de
  // forma rara), queda la tolerante, que solo busca el marcador.
  let ficha: Ficha | null = null;
  let tropiezo = "formato desconocido";
  try {
    ficha = leida?.ficha ?? (await parsearFichaPdf(pdf));
  } catch (error) {
    if (error instanceof Error) tropiezo = error.message;
  }
  if (
    ficha &&
    (ficha.jornada !== partido.jornada ||
      partidoDeActa(ficha.local.nombre, ficha.visitante.nombre, candidatos)?.id !== partido.id)
  ) {
    const motivo = "El cruce o la jornada del PDF no corresponde al partido.";
    resumen.revisar.push(motivo);
    return anotar(codActa, competicion.id, partido.id, "revisar", motivo);
  }
  const alineacionesEn = ficha ? undefined : ahora.toISOString();
  if (!ficha) salida.aviso = `No pude leer sus goles y tarjetas (${tropiezo}).`;
  const leido = ficha?.marcador ?? (await marcadorDeFichaPdf(pdf).catch(() => null));
  if (!leido) {
    resumen.revisar.push(`${cruce}: no supe leer el marcador del PDF.`);
    return anotar(codActa, competicion.id, partido.id, "revisar", "no supe leer el PDF", false, undefined, alineacionesEn);
  }
  const [golesLocal, golesVisitante] = leido;
  const { db } = await obtenerDb();
  const cambiado = partido.golesLocal !== golesLocal || partido.golesVisitante !== golesVisitante;
  const novedad = () => {
    if (cambiado && partido.conMarcador)
      resumen.horarios.unshift(
        `Marcador corregido de ${partido.golesLocal}–${partido.golesVisitante} a ${golesLocal}–${golesVisitante}.`,
      );
  };
  const guardarPublicacion = async (tx: Transaccion, completa: boolean) => {
    const marcador = await guardarMarcador(
      partido.id,
      String(golesLocal),
      String(golesVisitante),
      tx,
    );
    if (!marcador.ok) throw new Error(marcador.error);
    await acreditarMarcador(
      tx,
      partido.id,
      golesLocal,
      golesVisitante,
      completa ? "leida" : "solo_marcador",
    );
    if (completa && ficha) await guardarEventosDeLiga(partido, ficha, tx);
    await anotar(
      codActa,
      competicion.id,
      partido.id,
      "resultado",
      (completa ? "Acta leída. " : "Solo marcador. ") + `${golesLocal}–${golesVisitante}`,
      completa,
      tx,
      alineacionesEn,
    );
  };
  if (
    (partido.pendiente && partido.pendiente !== `${golesLocal}–${golesVisitante}`) ||
    (!forzar && !partido.pendiente && partido.marcadorOficial && cambiado)
  ) {
    const motivo = "El marcador del acta no coincide con la corrección de jornada.";
    resumen.revisar.push(motivo);
    return anotar(codActa, competicion.id, partido.id, "revisar", motivo, false, undefined, alineacionesEn);
  }
  if (!ficha && (partido.conActa || partido.conEventos || partido.pendiente || (partido.conMarcador && cambiado))) {
    resumen.revisar.push(salida.aviso);
    return anotar(codActa, competicion.id, partido.id, "revisar", salida.aviso, false, undefined, alineacionesEn);
  }
  if (!partido.propio || !ficha) {
    await escribirConVinculo(db, (tx) => guardarPublicacion(tx, ficha !== null));
    if (cambiado || forzar) resumen.resultados += 1;
    novedad();
    return;
  }

  // Partido del Santiso: validar la plantilla antes de sustituir ninguna representación.
  const [equipos] = await db
    .select({ localPropio: schema.equipos.esPropio })
    .from(schema.partidos)
    .innerJoin(schema.equipos, eq(schema.equipos.id, schema.partidos.equipoLocalId))
    .where(eq(schema.partidos.id, partido.id));
  const plantilla = await listarJugadores(competicion.categoria);
  const { acta, dudas } = enlazarActa(actaDeFicha(ficha, equipos?.localPropio ?? false), plantilla);

  if (dudas.length > 0) {
    // El marcador sí se guarda: no depende de reconocer a nadie.
    if (!partido.conMarcador && !partido.conActa) {
      await escribirConVinculo(db, (tx) => guardarPublicacion(tx, false));
      resumen.resultados += 1;
    }
    const motivo = `no reconozco a ${dudas.join(", ")}`;
    resumen.revisar.push(`${cruce}: ${motivo}.`);
    return anotar(codActa, competicion.id, partido.id, "revisar", motivo);
  }

  // Si el campo ya está en el catálogo se usa ese; si no, `guardarActa` lo da de alta.
  const campoId = mejorCampo(acta.campoNombre, acta.campoPoblacion, await listarCampos());
  const lista = campoId ? { ...acta, campoId, campoNombre: "", campoPoblacion: "" } : acta;
  const guardado = await guardarActaCompleta(partido.id, lista, async (tx) => {
    await comprobarVinculoEnCurso(tx);
    await guardarEventosDeLiga(partido, ficha, tx);
    await acreditarMarcador(tx, partido.id, golesLocal, golesVisitante, "leida");
    await anotar(
      codActa,
      competicion.id,
      partido.id,
      "guardada",
      `Acta leída. ${golesLocal}–${golesVisitante}, ${lista.titulares.length + lista.suplentes.length} convocados, ${lista.eventos.length} eventos`,
      true,
      tx,
    );
  });
  if (!guardado.ok) {
    resumen.revisar.push(`${cruce}: ${guardado.error}`);
    return anotar(codActa, competicion.id, partido.id, "revisar", guardado.error);
  }
  resumen.actas += 1;
  novedad();
}

/**
 * Baja la clasificación oficial tras la última jornada jugada y la compara con la del Studio.
 * `null` si todavía no se ha jugado nada (no hay con qué comparar).
 */
export async function compararConOficial(
  competicionId: string,
  grupo: GrupoRfgf,
  descargador: DescargadorRfgf,
  ahora: Date,
  /** Bajo demanda se puede contrastar incluso si faltan todos los resultados locales. */
  jornadaPedida?: number,
  leidas?: Map<string, Awaited<ReturnType<typeof parsearClasificacionPdf>>>,
) {
  if (jornadaPedida === undefined) {
    const partidos = await partidosDeCompeticion(competicionId);
    const jugadas = partidos.filter((p) => p.conMarcador).map((p) => p.jornada);
    if (!jugadas.length) return null;
    jornadaPedida = Math.max(...jugadas);
  }
  const url = urlClasificacionPdf(grupo, jornadaPedida);
  let oficial = leidas?.get(url);
  if (!oficial) {
    oficial = await parsearClasificacionPdf(await descargador.pdf(url));
    leidas?.set(url, oficial);
  }
  if (oficial.filas.length === 0) return null;
  const { calculada: propia, anterior } = await leerClasificacion(competicionId);
  const tabla = actualizarTablaOficial(anterior, oficial, propia, ahora.toISOString());
  return {
    jornada: oficial.jornada,
    comparadaEn: ahora.toISOString(),
    ...(tabla ? { tabla } : {}),
    ...compararClasificacion(
      oficial.filas,
      propia.map((f) => ({
        equipo: f.nombre,
        puntos: f.puntos,
        jugados: f.jugados,
        golesFavor: f.golesFavor,
        golesContra: f.golesContra,
      })),
    ),
  };
}

/**
 * Mira en la federación las jornadas de una competición que tienen algo pendiente y guarda lo
 * que haya nuevo. No lanza: lo que falle queda en `errores` y se reintenta en la siguiente
 * pasada.
 */
export interface TramoPasada {
  vinculo: Vinculo;
  fechaUnidad: Date;
  pagina(numero: number, leer: () => Promise<PartidoRfgf[]>): Promise<PartidoRfgf[]>;
  hecho(clave: string): boolean;
  sellar(clave: string): Promise<void>;
}
async function sincronizarCompeticionSinCandado(
  competicionId: string,
  descargador: DescargadorRfgf,
  ahora = new Date(),
  /** Pedida a mano: mira también horarios y jornadas atrasadas aunque se hayan mirado hace poco. */
  completa = false,
  primeraCarga?: Vinculo,
  tramo?: TramoPasada,
): Promise<ResumenRfgf | null> {
  const { db } = await obtenerDb();
  const esperado = primeraCarga ?? tramo?.vinculo;
  const fila = esperado ? await exigirVinculo(db, esperado) : await leerVinculo(db, competicionId);
  const grupo = fila && grupoDeEnlace(fila.enlace);
  if (!fila || !grupo) return null;
  const resumen: ResumenRfgf = { competicionId, competicion: fila.nombre, resultados: 0, actas: 0, horarios: [], revisar: [], errores: [] };
  try {
    return await conVinculo(db, fila, descargador, (red) =>
      sincronizarEnlazada(db, fila, grupo, red, ahora, completa, !!primeraCarga, resumen, tramo),
    );
  } catch (error) {
    if (error instanceof PausaFederacion) resumen.pendiente = true;
    else resumen.errores.push(error instanceof Error ? error.message : "Fallo al comprobar la competición.");
    if (resumen.errores.length) await guardarSalud(db, "fallo", { fecha: (tramo?.fechaUnidad ?? ahora).toISOString(), competicionId, errores: resumen.errores });
    if (primeraCarga && !resumen.pendiente) throw error;
    return resumen;
  }
}

async function sincronizarEnlazada(
  db: Db, fila: NonNullable<Awaited<ReturnType<typeof leerVinculo>>>, grupo: GrupoRfgf,
  descargador: DescargadorRfgf, ahora: Date, completa: boolean, primeraCarga: boolean, resumen: ResumenRfgf, tramo?: TramoPasada,
): Promise<ResumenRfgf> {
  const { competicionId } = fila;
  let partidos = await partidosDeCompeticion(competicionId);


  // Primero el PDF de cada jornada: de una sola descarga salen los marcadores de todos los
  // partidos jugados y los horarios de los que quedan. Los horarios, cada pocas horas.
  const mirarHorarios = completa || tocaMirarHorarios(fila.horariosEn, ahora);

  // Una copa se va sorteando: con la cadencia de los horarios se añaden los cruces nuevos. La
  // primera carga, con su repaso de equipos, no se hace nunca sola.
  if (!tramo?.hecho("copa") && !primeraCarga && mirarHorarios && fila.formato === "eliminatoria" && partidos.length > 0) {
    try {
      resumen.crucesNuevos = await actualizarCrucesDeCopa(fila, grupo, descargador);
      await tramo?.sellar("copa");
      if (resumen.crucesNuevos > 0) partidos = await partidosDeCompeticion(competicionId);
    } catch (error) {
      if (error instanceof PausaFederacion) throw error;
      const detalle = error instanceof Error ? error.message : "fallo desconocido";
      resumen.errores.push(`Cruces de la copa: ${detalle}`);
    }
  }

  const yaPudieronAcabar = (p: PartidoConEquipos) => puedeHaberTerminado(p.fecha, ahora);
  const jornadasPdf = new Set([
    ...jornadasPendientes(partidos.filter(yaPudieronAcabar), horaLocal(ahora)),
    ...(mirarHorarios ? jornadasPorJugar(partidos, horaLocal(ahora)) : []),
    // Con la misma cadencia, el árbitro de lo ya jugado que aún no lo tenga.
    ...(mirarHorarios
      ? jornadasSinArbitro(
          partidos,
          horaLocal(ahora),
          horaLocal(new Date(ahora.getTime() - DIAS_BUSCANDO_ARBITRO * 86_400_000)),
        )
      : []),
  ]);
  // Una jornada interrumpida por pasada de horarios, aunque haya quedado atrás en el calendario.
  if (mirarHorarios) {
    const interrumpidas = [...new Set(partidos.filter(estaInterrumpido).map((p) => p.jornada))].sort((a,b) => a-b);
    if (interrumpidas.length) jornadasPdf.add(interrumpidas[Math.floor(ahora.getTime() / 86_400_000) % interrumpidas.length]!);
  }
  // Con la misma cadencia, lo jugado en los últimos días se contrasta con la publicación
  // oficial: un resultado guardado con el acta aún abierta se corrige solo.
  const corregir = new Set(
    mirarHorarios ? jornadasJugadasRecientes(partidos, horaLocal(ahora), DIAS_RECIENTES) : [],
  );
  for (const jornada of corregir) jornadasPdf.add(jornada);
  const leerEnRed = paginasDeJornada(grupo, descargador);
  const leerPagina = (numero: number) => tramo ? tramo.pagina(numero, () => leerEnRed(numero)) : leerEnRed(numero);
  let cambiosPdf = 0;
  for (const jornada of jornadasPdf) {
    if (tramo?.hecho("pdf:" + jornada)) continue;
    try {
      cambiosPdf += await tratarJornada(
        jornada,
        grupo,
        partidos,
        descargador,
        resumen,
        Boolean(tramo) || corregir.has(jornada),
        ahora,
        undefined,
        leerPagina,
      );
      if (!resumen.errores.length) await tramo?.sellar("pdf:" + jornada);
    } catch (error) {
      if (error instanceof PausaFederacion) throw error;
      const detalle = error instanceof Error ? error.message : "fallo desconocido";
      resumen.errores.push(`Jornada ${jornada} (PDF): ${detalle}`);
    }
  }
  // Con los marcadores ya puestos, a las jornadas solo les falta, si acaso, el acta del Santiso.
  if (cambiosPdf > 0) partidos = await partidosDeCompeticion(competicionId);

  // Además de lo pendiente, con la cadencia de los horarios se van completando las jornadas
  // ya jugadas cuyos goles y tarjetas aún no estén en las tablas de la liga.
  // A petición del administrador se reabren también actas antiguas con cobertura parcial.
  const manual = completa && !primeraCarga;
  const incompletas = new Set(mirarHorarios
    ? jornadasSinEventos(partidos.filter(yaPudieronAcabar), horaLocal(ahora), manual)
    : []);
  const jornadasActas = new Set([
    ...partidos.filter((p) => p.pendiente && jornadasPdf.has(p.jornada)).map((p) => p.jornada),
    ...jornadasPendientes(partidos.filter(yaPudieronAcabar), horaLocal(ahora)),
    ...incompletas,
  ]);
  for (const jornada of jornadasActas) {
    if (tramo?.hecho("actas:" + jornada)) continue;
    const tratadas = await tratarActasJornada(
      jornada,
      grupo,
      { id: competicionId, categoria: fila.categoria },
      partidos,
      descargador,
      resumen,
      manual && incompletas.has(jornada),
      ahora,
      leerPagina,
    );
    if (!resumen.errores.length) await tramo?.sellar("actas:" + jornada);
    resumen.actasTratadas = (resumen.actasTratadas ?? 0) + tratadas;
  }

  // Con todo ya guardado, la clasificación del Studio se contrasta con la oficial de la última
  // jornada jugada. Una descarga más, con la cadencia de los horarios.
  let comparacion: Awaited<ReturnType<typeof compararConOficial>> = null;
  if (!tramo?.hecho("tabla") && mirarHorarios && fila.formato === "liga") {
    try {
      comparacion = await compararConOficial(competicionId, grupo, descargador, ahora);
      if (tramo && comparacion) {
        const clasificacion = comparacion;
        await escribirConVinculo(db, (tx) => tx.update(schema.rfgfCompeticiones).set({ clasificacion }).where(eq(schema.rfgfCompeticiones.competicionId, competicionId)));
      }
      await tramo?.sellar("tabla");
    } catch (error) {
      if (error instanceof PausaFederacion) throw error;
      const detalle = error instanceof Error ? error.message : "fallo desconocido";
      resumen.errores.push(`Clasificación oficial: ${detalle}`);
    }
  }

  // Y las cifras oficiales de unos pocos jugadores del club, para contrastar las del Studio.
  if (mirarHorarios) {
    try {
      await sincronizarJugadores(competicionId, fila.categoria, grupo, descargador, ahora, !!tramo);
    } catch (error) {
      if (error instanceof PausaFederacion) throw error;
      const detalle = error instanceof Error ? error.message : "fallo desconocido";
      resumen.errores.push(`Estadísticas de jugadores: ${detalle}`);
    }
  }

  const partes = [
    resumen.actas
      ? `${resumen.actas} acta${resumen.actas > 1 ? "s" : ""} guardada${resumen.actas > 1 ? "s" : ""}`
      : "",
    resumen.resultados ? `${resumen.resultados} resultado${resumen.resultados > 1 ? "s" : ""}` : "",
    resumen.crucesNuevos
      ? `${resumen.crucesNuevos} cruce${resumen.crucesNuevos > 1 ? "s" : ""} nuevo${resumen.crucesNuevos > 1 ? "s" : ""}`
      : "",
    // Los cambios de horario se cuentan con su detalle: es lo que hay que saber de un vistazo.
    ...resumen.horarios.slice(0, 3),
    resumen.horarios.length > 3 ? `y ${resumen.horarios.length - 3} horarios más` : "",
    comparacion?.diferencias.length
      ? `la clasificación no cuadra con la oficial en ${comparacion.diferencias.length} equipo${comparacion.diferencias.length > 1 ? "s" : ""}`
      : "",
    resumen.revisar.length ? `${resumen.revisar.length} por revisar` : "",
    resumen.errores.length ? `${resumen.errores.length} con error` : "",
  ].filter(Boolean);
  await escribirConVinculo(db, async (tx) => {
    const fallo = resumen.errores.length > 0;
    const fecha = (tramo?.fechaUnidad ?? ahora).toISOString();
    await guardarSalud(tx, fallo ? "fallo" : "exito", {
      fecha,
      competicionId,
      ...(fallo ? { errores: resumen.errores } : {}),
    });
    await tx.update(schema.rfgfCompeticiones)
      .set({
        ...(!fallo ? { comprobadoEn: fecha } : {}),
        ...(!fallo && mirarHorarios ? { horariosEn: ahora.toISOString() } : {}),
        ...(comparacion ? { clasificacion: comparacion } : {}),
        ...(partes.length > 0 ? { resumen: partes.join(" · ") } : {}),
      })
      .where(eq(schema.rfgfCompeticiones.competicionId, competicionId));
  });
  return resumen;
}

/** Guarda los escudos del HTML ya descargado para los cruces que se pudieron identificar. */
export async function registrarEscudosJornada(
  pagina: readonly PartidoRfgf[],
  candidatos: readonly PartidoConEquipos[],
  jornada: number,
  resumen: ResumenRfgf,
) {
  const observados = new Map<string, Set<string>>();
  for (const cruce of pagina) {
    if (!cruce.escudoLocal && !cruce.escudoVisitante) continue;
    const partido = partidoDeActa(cruce.local, cruce.visitante, candidatos);
    if (!partido) continue;
    for (const [id, url] of [
      [partido.equipos.local, cruce.escudoLocal],
      [partido.equipos.visitante, cruce.escudoVisitante],
    ] as const) {
      if (!url) continue;
      const urls = observados.get(id) ?? new Set<string>();
      urls.add(url);
      observados.set(id, urls);
    }
  }
  if (!observados.size) return;
  try {
    const { db } = await obtenerDb();
    await registrarEscudosObservados(
      db,
      new Map(
        [...observados].flatMap(([id, urls]) => (urls.size === 1 ? [[id, [...urls][0]!]] : [])),
      ),
    );
  } catch (error) {
    const causa = error instanceof Error && error.cause instanceof Error ? error.cause : error;
    const detalle = causa instanceof Error ? causa.message : "fallo desconocido";
    resumen.errores.push(`Jornada ${jornada}: no se pudieron registrar los escudos. ${detalle}`);
  }
}

/** Actas de una sola jornada; la pasada diaria conserva sus criterios de no repetir. */
export async function tratarActasJornada(
  jornada: number,
  grupo: GrupoRfgf,
  competicion: { id: string; categoria: string },
  partidos: readonly PartidoConEquipos[],
  descargador: DescargadorRfgf,
  resumen: ResumenRfgf,
  /** A mano se reintenta también lo que quedó por revisar o con aviso. */
  reintentarProblemas = false,
  ahora = new Date(),
  leerPagina = paginasDeJornada(grupo, descargador),
) {
  const { db } = await obtenerDb();
  const competicionId = competicion.id;
  let leidas = 0;
  try {
    const pagina = await leerPagina(jornada);
    const candidatos = partidos.filter((p) => p.jornada === jornada);
    await registrarEscudosJornada(pagina, candidatos, jornada, resumen);
    const identificados = pagina.map(
      (cruce) => partidoDeActa(cruce.local, cruce.visitante, candidatos)?.id,
    );
    const codigos = pagina.map((cruce) => cruce.codActa);
    const unicos = pagina.filter((cruce, indice) => {
      if (cruce.codActa && codigos.indexOf(cruce.codActa) !== codigos.lastIndexOf(cruce.codActa)) return false;
      const id = identificados[indice];
      return !id || identificados.indexOf(id) === identificados.lastIndexOf(id);
    });
    if (unicos.length !== pagina.length)
      resumen.revisar.push("Cruce ambiguo en la jornada publicada.");
    for (const cruce of unicos) {
      if (!cruce.estado) continue;
      const partido = partidoDeActa(cruce.local, cruce.visitante, candidatos);
      if (partido) await registrarInterrupcion(partido, cruce.estado, resumen);
    }
    const enLaWeb = unicos.filter(
      (p): p is typeof p & { codActa: string } => !p.estado && p.codActa !== null,
    );
    if (enLaWeb.length === 0) return 0;
    // Las que ya se trataron no se vuelven a descargar; las que fallaron, sí.
    const tratadas = await db
      .select({ codActa: schema.rfgfActas.codActa })
      .from(schema.rfgfActas)
      .where(
        and(
          inArray(
            schema.rfgfActas.codActa,
            enLaWeb.map((p) => p.codActa),
          ),
          inArray(
            schema.rfgfActas.estado,
            reintentarProblemas ? ["resultado", "guardada"] : ["resultado", "guardada", "revisar"],
          ),
          reintentarProblemas ? eq(schema.rfgfActas.aviso, "") : undefined,
          reintentarProblemas
            ? eq(schema.rfgfActas.eventos, true)
            : ne(schema.rfgfActas.aviso, AVISO_CORRECCION),
        ),
      );
    const hechas = new Set(tratadas.map((t) => t.codActa));
    for (const acta of enLaWeb) {
      const partido = partidoDeActa(acta.local, acta.visitante, candidatos);
      if (hechas.has(acta.codActa) && !(reintentarProblemas && partido?.conMarcador && !partido.conEventos)) continue;
      if (partido && !puedeHaberTerminado(partido.fecha, ahora)) continue;
      if (
        reintentarProblemas &&
        (!partido || !(partido.conMarcador || (partido.fecha && partido.fecha <= horaLocal(ahora))))
      )
        continue;
      const salida = { aviso: "" };
      try {
        await tratarActa(
          acta.codActa,
          grupo,
          competicion,
          acta,
          candidatos,
          descargador,
          resumen,
          salida,
          reintentarProblemas && Boolean(partido?.conEventos),
          ahora,
        );
        leidas += 1;
        // El aviso se pone o se quita según haya ido esta vez.
        await escribirConVinculo(db, (tx) => tx
          .update(schema.rfgfActas)
          .set({ aviso: salida.aviso })
          .where(eq(schema.rfgfActas.codActa, acta.codActa)));
      } catch (error) {
        if (error instanceof PausaFederacion) throw error;
        const detalle = error instanceof Error ? error.message : "fallo desconocido";
        const cruce = `${acta.local} – ${acta.visitante}`;
        resumen.errores.push(`${cruce}: ${detalle}`);
        // El detalle conserva los nombres incluso si falta la correspondencia local.
        await anotar(
          acta.codActa,
          competicionId,
          partido?.id ?? null,
          "error",
          `${cruce}: ${detalle}`,
          false,
        );
      }
    }
  } catch (error) {
    if (error instanceof PausaFederacion) throw error;
    const detalle = error instanceof Error ? error.message : "fallo desconocido";
    resumen.errores.push(`Jornada ${jornada}: ${detalle}`);
  }
  return leidas;
}

/** La llamada individual también comparte la reserva con el programador y las peticiones. */
export async function sincronizarCompeticion(
  competicionId: string,
  descargador: DescargadorRfgf,
  ahora = new Date(),
  completa = false,
  primeraCarga?: Vinculo,
  tramo?: TramoPasada,
): Promise<ResumenRfgf | null> {
  return conCandadoRfgf("comprobar competición", competicionId, () =>
    sincronizarCompeticionSinCandado(competicionId, descargador, ahora, completa, primeraCarga, tramo),
    () => null,
  );
}

/** Sincroniza todas las competiciones enlazadas de la temporada activa. Nunca dos a la vez. */
export async function sincronizarTodo(
  descargador: DescargadorRfgf,
  ahora = new Date(),
  completa = false,
): Promise<ResumenRfgf[]> {
  return conCandadoRfgf(
    "comprobar competiciones",
    null,
    async () => {
      const { db } = await obtenerDb();
      const enlazadas = await db
        .select({ id: schema.rfgfCompeticiones.competicionId, comprobadoEn: schema.rfgfCompeticiones.comprobadoEn })
        .from(schema.rfgfCompeticiones)
        .innerJoin(
          schema.competiciones,
          eq(schema.competiciones.id, schema.rfgfCompeticiones.competicionId),
        )
        .innerJoin(schema.temporadas, eq(schema.temporadas.id, schema.competiciones.temporadaId))
        .where(eq(schema.temporadas.activa, true));
      const resumenes: ResumenRfgf[] = [];
      for (const { id, comprobadoEn } of enlazadas) {
        const ultima = comprobadoEn ? new Date(comprobadoEn) : null;
        if (!completa && !tocaPasadaDiaria(ahora, ultima && Number.isFinite(ultima.getTime()) ? ultima : null)) continue;
        const resumen = await sincronizarCompeticionSinCandado(
          id,
          descargador,
          ahora,
          completa,
        );
        if (resumen) resumenes.push(resumen);
      }
      return resumenes;
    },
    () => [],
  );
}
