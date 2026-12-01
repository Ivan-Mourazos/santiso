"use server";

import { schema, type Db, type TransaccionDb } from "@santiso/db";
import { ESTADOS_PARTIDO, esValorDe } from "@santiso/domain";
import { and, eq, or } from "drizzle-orm";
import type { JornadaDto, PantallaCalendario, PartidoDto } from "@/lib/dto";
import { capturar, exito, fallo, type Resultado } from "@/lib/resultado";
import { escribirCampo } from "@/lib/server/campos";
import {
  aJornadaDto,
  aPartidoDto,
  COLUMNAS_JORNADA,
  COLUMNAS_PARTIDO,
  listarDescansos,
  listarJornadas,
  listarPartidos,
} from "@/lib/server/consultas/calendario";
import { listarCampos } from "@/lib/server/consultas/campos";
import { equiposDeCompeticion } from "@/lib/server/consultas/equipos";
import { obtenerDb } from "@/lib/server/db";
import {
  cambiarCampoPartido as escribirCampoPartido,
  cambiarFechaPartido as escribirFechaPartido,
  guardarMarcador as escribirMarcador,
  leerFecha,
} from "@/lib/server/partidos";

/** Partidos de una jornada suelta, para los consumidores que no cargan la pantalla entera. */
export async function cargarPartidosDeJornada(jornadaId: string): Promise<PartidoDto[]> {
  return jornadaId ? listarPartidos(jornadaId) : [];
}

/** Jornadas de una competición, para los consumidores que no cargan la pantalla entera. */
export async function cargarJornadasDeCompeticion(competicionId: string): Promise<JornadaDto[]> {
  return competicionId ? listarJornadas(competicionId) : [];
}

async function estaEnlazada(competicionId: string, db: Db | TransaccionDb): Promise<boolean> {
  if (!competicionId) return false;
  const [fila] = await db
    .select({ id: schema.rfgfCompeticiones.competicionId })
    .from(schema.rfgfCompeticiones)
    .where(eq(schema.rfgfCompeticiones.competicionId, competicionId));
  return Boolean(fila);
}

async function jornadaFederada(id: string, db: TransaccionDb) {
  const [fila] = await db
    .select({ id: schema.rfgfCompeticiones.competicionId })
    .from(schema.jornadas)
    .innerJoin(
      schema.rfgfCompeticiones,
      eq(schema.rfgfCompeticiones.competicionId, schema.jornadas.competicionId),
    )
    .where(eq(schema.jornadas.id, id));
  return Boolean(fila);
}

async function partidoFederado(id: string, db: TransaccionDb) {
  const [fila] = await db
    .select({ id: schema.rfgfCompeticiones.competicionId })
    .from(schema.partidos)
    .innerJoin(schema.jornadas, eq(schema.jornadas.id, schema.partidos.jornadaId))
    .innerJoin(
      schema.rfgfCompeticiones,
      eq(schema.rfgfCompeticiones.competicionId, schema.jornadas.competicionId),
    )
    .where(eq(schema.partidos.id, id));
  return Boolean(fila);
}

/** libSQL abre una transacción de escritura: el enlace y la edición quedan serializados. */
async function escribirCalendario<T>(
  comprobar: (id: string, tx: TransaccionDb) => Promise<boolean>,
  id: string,
  mensaje: string,
  escribir: (tx: TransaccionDb) => Promise<Resultado<T>>,
): Promise<Resultado<T>> {
  const { db } = await obtenerDb();
  const resultado = await capturar(mensaje, () =>
    db.transaction(async (tx) => {
      if (await comprobar(id, tx)) return fallo("Esta competición se actualiza desde Federación.");
      return escribir(tx);
    }),
  );
  return resultado.ok ? resultado.datos : resultado;
}

/** Carga de la pantalla en una sola acción: Next despacha las del cliente en serie. */
export async function cargarPantallaCalendario(
  competicionId: string,
  jornadaId: string,
): Promise<PantallaCalendario> {
  const { db } = await obtenerDb();
  const [jornadas, equipos, campos, competicionEnlazada] = await Promise.all([
    competicionId ? listarJornadas(competicionId) : Promise.resolve([]),
    competicionId ? equiposDeCompeticion(competicionId) : Promise.resolve([]),
    listarCampos(),
    estaEnlazada(competicionId, db),
  ]);
  const [partidos, descansos] = jornadaId
    ? await Promise.all([listarPartidos(jornadaId), listarDescansos(jornadaId)])
    : [[], []];
  return { jornadas, partidos, descansos, equipos, campos, competicionEnlazada };
}

export async function crearJornada(entrada: {
  competicionId: string;
  numero: string;
  fechaInicio: string;
  nombreFase: string;
}): Promise<Resultado<JornadaDto>> {
  const numero = Number(entrada.numero);
  if (!Number.isInteger(numero) || numero <= 0) {
    return fallo("El número de jornada debe ser un entero positivo.", { numero: "No válido" });
  }
  if (!entrada.competicionId) return fallo("Elige una competición antes de crear jornadas.");

  return escribirCalendario(
    estaEnlazada,
    entrada.competicionId,
    "No se pudo crear la jornada.",
    async (db) => {
      const [existente] = await db
        .select({ id: schema.jornadas.id })
        .from(schema.jornadas)
        .where(
          and(
            eq(schema.jornadas.competicionId, entrada.competicionId),
            eq(schema.jornadas.numero, numero),
          ),
        );
      if (existente) return fallo(`Ya existe la jornada ${numero} en esta competición.`);

      const [fila] = await db
        .insert(schema.jornadas)
        .values({
          competicionId: entrada.competicionId,
          numero,
          fechaInicio: entrada.fechaInicio.trim() || null,
          nombreFase: entrada.nombreFase.trim() || null,
        })
        .returning(COLUMNAS_JORNADA);
      if (!fila) throw new Error("La inserción no devolvió ninguna fila");
      return exito(aJornadaDto(fila));
    },
  );
}

/** Crea las jornadas 1..`hasta` que falten. Devuelve cuántas ha creado. */
export async function crearJornadasEnLote(
  competicionId: string,
  hasta: number,
): Promise<Resultado<number>> {
  if (!Number.isInteger(hasta) || hasta <= 0) return fallo("Indica cuántas jornadas quieres.");
  if (!competicionId) return fallo("Elige una competición antes de crear jornadas.");

  return escribirCalendario(
    estaEnlazada,
    competicionId,
    "No se pudieron crear las jornadas.",
    async (db) => {
      const existentes = await db
        .select({ numero: schema.jornadas.numero })
        .from(schema.jornadas)
        .where(eq(schema.jornadas.competicionId, competicionId));
      const ya = new Set(existentes.map((j) => j.numero));
      const faltan = Array.from({ length: hasta }, (_, i) => i + 1).filter((n) => !ya.has(n));
      if (faltan.length === 0) return exito(0);
      await db.insert(schema.jornadas).values(faltan.map((numero) => ({ competicionId, numero })));
      return exito(faltan.length);
    },
  );
}

/** Borra la jornada. Partidos y descansos caen con ella por cascada. */
export async function borrarJornada(id: string): Promise<Resultado<null>> {
  return escribirCalendario(jornadaFederada, id, "No se pudo borrar la jornada.", async (db) => {
    await db.delete(schema.jornadas).where(eq(schema.jornadas.id, id));
    return exito(null);
  });
}

export async function crearPartido(entrada: {
  jornadaId: string;
  equipoLocalId: string;
  equipoVisitanteId: string;
  fecha: string;
  campoId: string;
}): Promise<Resultado<PartidoDto>> {
  const { jornadaId, equipoLocalId, equipoVisitanteId } = entrada;
  if (!jornadaId) return fallo("Elige una jornada.");
  if (!equipoLocalId || !equipoVisitanteId) return fallo("Elige los dos equipos.");
  if (equipoLocalId === equipoVisitanteId) {
    return fallo("Un equipo no puede jugar contra sí mismo.");
  }
  const fecha = leerFecha(entrada.fecha);
  if (!fecha.ok) return fecha;

  return escribirCalendario(
    jornadaFederada,
    jornadaId,
    "No se pudo añadir el partido.",
    async (db) => {
      const enJornada = await db
        .select({
          local: schema.partidos.equipoLocalId,
          visitante: schema.partidos.equipoVisitanteId,
        })
        .from(schema.partidos)
        .where(eq(schema.partidos.jornadaId, jornadaId));
      const ocupados = new Set(enJornada.flatMap((p) => [p.local, p.visitante]));
      if (ocupados.has(equipoLocalId) || ocupados.has(equipoVisitanteId)) {
        return fallo("Uno de los equipos ya juega en esta jornada.");
      }

      const [fila] = await db
        .insert(schema.partidos)
        .values({
          jornadaId,
          equipoLocalId,
          equipoVisitanteId,
          fecha: fecha.datos,
          campoId: entrada.campoId.trim() || null,
        })
        .returning(COLUMNAS_PARTIDO);
      if (!fila) throw new Error("La inserción no devolvió ninguna fila");
      return exito(aPartidoDto(fila));
    },
  );
}

/**
 * Alta o actualización de un partido tal y como lo trae el importador de jornada: identifica el
 * partido por el cruce dentro de la jornada, resuelve el campo por nombre y deja el estado
 * coherente con el marcador. Va en una sola acción porque Next serializa las del cliente y
 * hacerlo en cuatro pasos sería cuatro viajes por cada fila importada.
 */
export async function guardarPartidoDeJornada(entrada: {
  jornadaId: string;
  equipoLocalId: string;
  equipoVisitanteId: string;
  golesLocal: string;
  golesVisitante: string;
  fecha: string;
  campoId: string;
  campoNombre: string;
  campoPoblacion: string;
}): Promise<Resultado<null>> {
  const { jornadaId, equipoLocalId, equipoVisitanteId } = entrada;
  if (!jornadaId) return fallo("Elige una jornada de destino.");
  if (!equipoLocalId || !equipoVisitanteId) return fallo("Faltan equipos en la fila.");
  if (equipoLocalId === equipoVisitanteId) {
    return fallo("Un equipo no puede jugar contra sí mismo.");
  }

  const textoLocal = entrada.golesLocal.trim();
  const textoVisitante = entrada.golesVisitante.trim();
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

  const fecha = leerFecha(entrada.fecha);
  if (!fecha.ok) return fecha;

  return escribirCalendario(
    jornadaFederada,
    jornadaId,
    "No se pudo guardar el partido.",
    async (db) => {
      let campoId = entrada.campoId.trim() || null;
      if (!campoId && entrada.campoNombre.trim()) {
        campoId = (await escribirCampo(db, entrada.campoNombre, entrada.campoPoblacion)).id;
      }
      const [existente] = await db
        .select({ id: schema.partidos.id })
        .from(schema.partidos)
        .where(
          and(
            eq(schema.partidos.jornadaId, jornadaId),
            eq(schema.partidos.equipoLocalId, equipoLocalId),
            eq(schema.partidos.equipoVisitanteId, equipoVisitanteId),
          ),
        );

      const valores = {
        golesLocal,
        golesVisitante,
        estado: golesLocal === null ? ("programado" as const) : ("finalizado" as const),
        fecha: fecha.datos,
        ...(campoId ? { campoId } : {}),
      };

      if (existente) {
        await db.update(schema.partidos).set(valores).where(eq(schema.partidos.id, existente.id));
      } else {
        await db
          .insert(schema.partidos)
          .values({ jornadaId, equipoLocalId, equipoVisitanteId, ...valores });
      }
      return exito(null);
    },
  );
}

export async function guardarMarcador(
  id: string,
  local: string,
  visitante: string,
): Promise<Resultado<PartidoDto>> {
  return escribirCalendario(partidoFederado, id, "No se pudo guardar el marcador.", (db) =>
    escribirMarcador(id, local, visitante, db),
  );
}

/** Cambia el estado. `finalizado` exige marcador, así que se comprueba antes de escribir. */
export async function cambiarEstadoPartido(id: string, estado: string): Promise<Resultado<null>> {
  if (!esValorDe(ESTADOS_PARTIDO, estado)) return fallo("Estado de partido desconocido.");

  return escribirCalendario(
    partidoFederado,
    id,
    "No se pudo cambiar el estado del partido.",
    async (db) => {
      const [partido] = await db
        .select({ golesLocal: schema.partidos.golesLocal })
        .from(schema.partidos)
        .where(eq(schema.partidos.id, id));
      if (!partido) return fallo("Ese partido ya no existe.");
      if (estado === "finalizado" && partido.golesLocal === null) {
        return fallo("Un partido finalizado necesita marcador.");
      }

      await db.update(schema.partidos).set({ estado }).where(eq(schema.partidos.id, id));
      return exito(null);
    },
  );
}

export async function cambiarFechaPartido(id: string, fecha: string): Promise<Resultado<null>> {
  return escribirCalendario(partidoFederado, id, "No se pudo cambiar la fecha del partido.", (db) =>
    escribirFechaPartido(id, fecha, db),
  );
}

export async function cambiarCampoPartido(id: string, campoId: string): Promise<Resultado<null>> {
  return escribirCalendario(partidoFederado, id, "No se pudo cambiar el campo del partido.", (db) =>
    escribirCampoPartido(id, campoId, db),
  );
}

export async function borrarPartido(id: string): Promise<Resultado<null>> {
  return escribirCalendario(partidoFederado, id, "No se pudo borrar el partido.", async (db) => {
    await db.delete(schema.partidos).where(eq(schema.partidos.id, id));
    return exito(null);
  });
}

/** Marca el descanso de un equipo. Repetirlo no falla: la clave primaria compuesta lo absorbe. */
export async function anadirDescanso(
  jornadaId: string,
  equipoId: string,
): Promise<Resultado<null>> {
  if (!jornadaId || !equipoId) return fallo("Elige la jornada y el equipo.");

  return escribirCalendario(
    jornadaFederada,
    jornadaId,
    "No se pudo registrar el descanso.",
    async (db) => {
      const [juega] = await db
        .select({ id: schema.partidos.id })
        .from(schema.partidos)
        .where(
          and(
            eq(schema.partidos.jornadaId, jornadaId),
            or(
              eq(schema.partidos.equipoLocalId, equipoId),
              eq(schema.partidos.equipoVisitanteId, equipoId),
            ),
          ),
        );
      if (juega) return fallo("Ese equipo ya tiene partido en esta jornada.");

      await db
        .insert(schema.jornadaDescansos)
        .values({ jornadaId, equipoId })
        .onConflictDoNothing();
      return exito(null);
    },
  );
}

export async function quitarDescanso(
  jornadaId: string,
  equipoId: string,
): Promise<Resultado<null>> {
  return escribirCalendario(
    jornadaFederada,
    jornadaId,
    "No se pudo quitar el descanso.",
    async (db) => {
      await db
        .delete(schema.jornadaDescansos)
        .where(
          and(
            eq(schema.jornadaDescansos.jornadaId, jornadaId),
            eq(schema.jornadaDescansos.equipoId, equipoId),
          ),
        );
      return exito(null);
    },
  );
}
