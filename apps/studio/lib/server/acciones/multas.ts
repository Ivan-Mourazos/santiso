"use server";

import { schema } from "@santiso/db";
import { claveNombre } from "@santiso/domain";
import { and, asc, sql, eq, inArray, isNull, ne } from "drizzle-orm";
import { hoyLocal } from "@/lib/jornada/semana";
import {
  CATEGORIA_MULTAS,
  esDia,
  euros,
  errorGasto,
  FACTOR_ADESTRADOR,
  GRUPOS_MULTA,
  importeDeMulta,
  OTRO_MOTIVO,
  textoDeConcepto,
  unidadesDe,
  type ConceptoMulta,
  type GastoBote,
  type GrupoMulta,
  type PantallaMultas,
} from "@/lib/multas/modelo";
import { capturar, exito, fallo, type Resultado } from "@/lib/resultado";
import { nuevaVersion } from "../version-vestuario";
import { asegurarConceptos } from "../conceptos-asistencia";
import { personas } from "../personas-multas";
import { gastosDe, multasDe, temporadaActivaMultas } from "../lecturas-multas";
import { obtenerDb } from "@/lib/server/db";

type Db = Awaited<ReturnType<typeof obtenerDb>>["db"];

const COLUMNAS_CONCEPTO = {
  id: schema.multasConceptos.id,
  nombre: schema.multasConceptos.nombre,
  grupo: schema.multasConceptos.grupo,
  importeCentimos: schema.multasConceptos.importeCentimos,
  porUnidad: schema.multasConceptos.porUnidad,
  opciones: schema.multasConceptos.opciones,
  activo: schema.multasConceptos.activo,
};

async function conceptos(db: Db): Promise<ConceptoMulta[]> {
  return await db
    .select(COLUMNAS_CONCEPTO)
    .from(schema.multasConceptos)
    .orderBy(
      asc(schema.multasConceptos.grupo),
      asc(schema.multasConceptos.orden),
      asc(schema.multasConceptos.nombre),
    );
}

/** Todo lo de la pantalla de Multas, de la temporada activa, en un viaje. */
export async function cargarPantallaMultas(): Promise<Resultado<PantallaMultas>> {
  return capturar("No se pudieron cargar las multas.", async () => {
    const { db } = await obtenerDb();
    const vinculos = await db.transaction(asegurarConceptos);
    const temporada = await temporadaActivaMultas(db);
    if (!temporada) {
      return {
        temporada: null,
        vinculos,
        conceptos: await conceptos(db),
        personas: [],
        multas: [],
        gastos: [],
      };
    }
    return {
      temporada,
      vinculos,
      conceptos: await conceptos(db),
      personas: await personas(db, temporada.id, CATEGORIA_MULTAS),
      multas: await multasDe(db, temporada.id),
      gastos: await gastosDe(db, temporada.id),
    };
  });
}

/** Cambia solo el vínculo elegido. El importe y el texto de las multas existentes se conservan. */
export async function vincularNormaAsistencia(
  tipo: "tardeId" | "faltaId",
  conceptoId: string | null,
) {
  if (tipo !== "tardeId" && tipo !== "faltaId") return fallo("Tipo de asistencia desconocido.");
  const { db } = await obtenerDb();
  const r = await capturar("No se pudo vincular la norma.", () =>
    db.transaction(async (tx) => {
      const vinculos = await asegurarConceptos(tx);
      if (conceptoId !== null) {
        const [norma] = await tx
          .select({ id: schema.multasConceptos.id })
          .from(schema.multasConceptos)
          .where(
            and(
              eq(schema.multasConceptos.id, conceptoId),
              eq(schema.multasConceptos.grupo, "adestramento"),
              eq(schema.multasConceptos.activo, true),
            ),
          );
        if (!norma) return fallo("Elige una norma activa de entrenamiento.");
      }
      const valor = { ...vinculos, [tipo]: conceptoId };
      await tx
        .update(schema.ajustes)
        .set({ valor })
        .where(eq(schema.ajustes.id, "vestuario.conceptos_asistencia"));
      return exito(valor);
    }),
  );
  return r.ok ? r.datos : r;
}

export interface NuevaMulta {
  /** `jugador:<id>` o `staff:<id>`. */
  personaClave: string;
  /** Concepto de las normas, o `OTRO_MOTIVO` con `motivo` e importe escritos a mano. */
  conceptoId: string;
  /** Motivo libre: solo con `OTRO_MOTIVO`. */
  motivo?: string;
  /** Solo cuenta en conceptos por unidad sin opciones. */
  unidades: number;
  /** Opciones marcadas («Medias 1ª», «Peto»): cada una es una unidad. */
  opciones?: string[];
  /** Importe manual; sin él, el que marcan las normas. */
  importeCentimos?: number | null;
  fecha: string;
  nota?: string;
}

type DatosAltaMultas = Omit<NuevaMulta, "personaClave"> & { personasClaves: string[] };

export interface ReciboAltaMultas {
  temporadaId: string;
  importeCentimos: number;
  multas: { id: string; actualizadoEn: string; persona: string }[];
}

/** Un importe manual individual es final; en un lote es la base antes del ×2. */
async function crearMultas(
  entrada: DatosAltaMultas,
  temporadaVista?: string,
): Promise<Resultado<ReciboAltaMultas>> {
  const { personasClaves } = entrada;
  if (!personasClaves.length || personasClaves.some((clave) => !clave))
    return fallo("Elige a quién.");
  if (new Set(personasClaves).size !== personasClaves.length)
    return fallo("Elige a cada persona una sola vez.");
  if (!esDia(entrada.fecha)) return fallo("La fecha no es válida.");
  const libre = entrada.conceptoId === OTRO_MOTIVO;
  const motivo = entrada.motivo?.trim() ?? "";
  if (libre && !motivo) return fallo("Escribe el motivo de la multa.");
  const aMano = entrada.importeCentimos ?? null;
  if (aMano !== null && !(Number.isSafeInteger(aMano) && aMano > 0)) {
    return fallo("El importe no es válido.");
  }
  if (libre && aMano === null) return fallo("Escribe el importe de la multa.");

  const { db } = await obtenerDb();
  const normas = schema.multasConceptos;
  const resultado = await capturar("No se pudieron guardar las multas.", () =>
    db.transaction(async (tx) => {
      const temporada = await temporadaActivaMultas(tx);
      if (!temporada) return fallo("No hay temporada activa.");
      if (temporadaVista !== undefined && temporada.id !== temporadaVista)
        return fallo("La temporada activa ha cambiado. Vuelve a abrir Multas.");
      const [concepto] = libre
        ? []
        : await tx
            .select(COLUMNAS_CONCEPTO)
            .from(normas)
            .where(and(eq(normas.id, entrada.conceptoId), eq(normas.activo, true)));
      if (!libre && !concepto) return fallo("Elige un motivo activo para la multa.");

      const gente = new Map(
        (await personas(tx, temporada.id, CATEGORIA_MULTAS)).map((persona) => [
          persona.clave,
          persona,
        ]),
      );
      const elegidas = [...new Set(entrada.opciones)].filter((opcion) =>
        concepto?.opciones.includes(opcion),
      );
      const unidades = concepto ? unidadesDe(concepto, entrada.unidades, elegidas) : 1;
      const texto = concepto ? textoDeConcepto(concepto, unidades, elegidas) : motivo;
      const importeBase = aMano ?? (concepto ? importeDeMulta(concepto, unidades, false) : 0);
      const importeIndividual = aMano !== null && personasClaves.length === 1;
      const actualizadoEn = nuevaVersion();
      const nota = entrada.nota?.trim() || null;
      const filas: (typeof schema.multas.$inferInsert)[] = [];
      const multas: ReciboAltaMultas["multas"] = [];
      let total = 0;
      for (const clave of personasClaves) {
        const persona = gente.get(clave);
        if (!persona)
          return fallo("Esa persona no está en la plantilla del Senior de esta temporada.");
        const id = crypto.randomUUID();
        const importeCentimos =
          importeBase * (persona.adestrador && !importeIndividual ? FACTOR_ADESTRADOR : 1);
        filas.push({
          id,
          actualizadoEn,
          temporadaId: temporada.id,
          jugadorId: persona.tipo === "jugador" ? persona.id : null,
          staffId: persona.tipo === "staff" ? persona.id : null,
          concepto: texto,
          importeCentimos,
          fecha: entrada.fecha,
          nota,
        });
        multas.push({ id, actualizadoEn, persona: persona.nombre });
        total += importeCentimos;
      }
      if (!Number.isSafeInteger(total) || total <= 0) return fallo("El importe no es válido.");
      await tx.insert(schema.multas).values(filas);
      return exito({ temporadaId: temporada.id, importeCentimos: total, multas });
    }),
  );
  return resultado.ok ? resultado.datos : resultado;
}

export async function ponerMulta({
  personaClave,
  ...entrada
}: NuevaMulta): Promise<Resultado<null>> {
  const resultado = await crearMultas({ ...entrada, personasClaves: [personaClave] });
  return resultado.ok ? exito(null) : resultado;
}

export async function ponerMultas(
  entrada: DatosAltaMultas & { temporadaId: string },
): Promise<Resultado<ReciboAltaMultas>> {
  if (!entrada.temporadaId) return fallo("No hay temporada activa.");
  return crearMultas(entrada, entrada.temporadaId);
}

export async function deshacerAltaMultas(
  recibo: Pick<ReciboAltaMultas, "temporadaId" | "multas">,
): Promise<Resultado<null>> {
  const ids = recibo.multas.map((multa) => multa.id);
  if (!ids.length || new Set(ids).size !== ids.length) return fallo("El recibo no es válido.");
  const { db } = await obtenerDb();
  const m = schema.multas;
  const resultado = await capturar("No se pudo deshacer el alta de multas.", () =>
    db.transaction(async (tx) => {
      const temporada = await temporadaActivaMultas(tx);
      if (temporada?.id !== recibo.temporadaId)
        return fallo("La temporada de estas multas ya no está activa.");
      const filtro = and(eq(m.temporadaId, recibo.temporadaId), inArray(m.id, ids));
      const filas = await tx
        .select({ id: m.id, actualizadoEn: m.actualizadoEn, pagadaEn: m.pagadaEn })
        .from(m)
        .where(filtro);
      const actuales = new Map(filas.map((fila) => [fila.id, fila]));
      const cambiadas = recibo.multas.flatMap((multa) => {
        const actual = actuales.get(multa.id);
        if (!actual) return [`${multa.persona} (retirada)`];
        if (actual.pagadaEn) return [`${multa.persona} (cobrada)`];
        if (actual.actualizadoEn !== multa.actualizadoEn) return [`${multa.persona} (modificada)`];
        return [];
      });
      if (cambiadas.length)
        return fallo(`El lote no se deshizo. Revisa estas multas. ${cambiadas.join(", ")}.`);
      await tx.delete(m).where(filtro);
      return exito(null);
    }),
  );
  return resultado.ok ? resultado.datos : resultado;
}

type EstadoPago = { id: string; actualizadoEn: string; pagadaEn: string | null };
type ReciboPago = EstadoPago & { anterior: string | null };

async function escribirPago(vista: EstadoPago, pagadaEn: string | null) {
  const { db } = await obtenerDb();
  const m = schema.multas;
  const resultado = await capturar("No se pudo cambiar el pago.", () =>
    db.transaction(async (tx) => {
      const activa = await temporadaActivaMultas(tx);
      if (!activa) return fallo("No hay temporada activa.");
      const filtro = and(eq(m.id, vista.id), eq(m.temporadaId, activa.id));
      const [actual] = await tx.select().from(m).where(filtro);
      if (
        !actual ||
        actual.actualizadoEn !== vista.actualizadoEn ||
        actual.pagadaEn !== vista.pagadaEn
      )
        return {
          ok: false as const,
          error: "La multa ha cambiado. Revisa su estado.",
          actual: actual ?? null,
        };
      const actualizadoEn = nuevaVersion(actual.actualizadoEn);
      await tx.update(m).set({ pagadaEn, actualizadoEn }).where(filtro);
      return exito({ id: vista.id, actualizadoEn, pagadaEn, anterior: actual.pagadaEn });
    }),
  );
  return resultado.ok ? resultado.datos : resultado;
}

export async function cambiarPagoMulta(vista: EstadoPago, pagar: boolean) {
  if (pagar === !!vista.pagadaEn) return fallo("El estado previo del pago no coincide.");
  return escribirPago(vista, pagar ? hoyLocal() : null);
}
export async function deshacerPagoMulta(recibo: ReciboPago) {
  if (recibo.anterior !== null && !esDia(recibo.anterior)) return fallo("Fecha de pago no válida.");
  return escribirPago(recibo, recibo.anterior);
}

interface ReciboCobroMultas {
  ids: string[];
  pagadaEn: string;
  actualizadoEn: string;
  importeCentimos: number;
}

/** Cobra las pendientes de esa persona en un único cambio y devuelve las filas que cobró. */
export async function cobrarPendientesPersona(
  personaClave: string,
  esperadas: { id: string; importeCentimos: number }[],
) {
  const [tipo, id, sobrante] = personaClave.split(":");
  if ((tipo !== "jugador" && tipo !== "staff") || !id || sobrante !== undefined) {
    return fallo("Elige a quién cobrar.");
  }
  const multas = schema.multas;
  const persona = tipo === "jugador" ? multas.jugadorId : multas.staffId;

  const resultado = await capturar("No se pudieron cobrar las multas pendientes.", async () => {
    const { db } = await obtenerDb();
    return db.transaction(async (tx) => {
      const temporada = await temporadaActivaMultas(tx);
      if (!temporada) throw new Error("No hay temporada activa.");
      const filtro = and(
        eq(multas.temporadaId, temporada.id),
        eq(persona, id),
        isNull(multas.pagadaEn),
      );
      const actuales = await tx.select().from(multas).where(filtro);
      const importes = new Map(esperadas.map((m) => [m.id, m.importeCentimos]));
      const importeCentimos = actuales.reduce((n, m) => n + m.importeCentimos, 0);
      if (
        esperadas.length !== actuales.length ||
        actuales.some((m) => importes.get(m.id) !== m.importeCentimos)
      )
        return {
          ok: false as const,
          error: `Las pendientes cambiaron. Nuevo total: ${euros(importeCentimos)}.`,
          actual: { pendientes: actuales, importeCentimos },
        };
      const ahora = new Date();
      const pagadaEn = hoyLocal(ahora);
      const actualizadoEn = nuevaVersion(...actuales.map((m) => m.actualizadoEn));
      const cobradas = await tx
        .update(multas)
        .set({ pagadaEn, actualizadoEn })
        .where(filtro)
        .returning({ id: multas.id, importeCentimos: multas.importeCentimos });
      return exito({
        ids: cobradas.map((multa) => multa.id),
        pagadaEn,
        actualizadoEn,
        importeCentimos: cobradas.reduce((total, multa) => total + multa.importeCentimos, 0),
      });
    });
  });
  return resultado.ok ? resultado.datos : resultado;
}

export async function deshacerCobroPendientes(
  cobro: Pick<ReciboCobroMultas, "ids" | "pagadaEn" | "actualizadoEn">,
): Promise<Resultado<null>> {
  const r = await capturar("No se pudo deshacer el cobro.", async () => {
    const { db } = await obtenerDb();
    return db.transaction(async (tx) => {
      const temporada = await temporadaActivaMultas(tx);
      if (!temporada) return fallo("No hay temporada activa.");
      if (!cobro.ids.length) return exito(null);
      const m = schema.multas;
      const filtro = and(eq(m.temporadaId, temporada.id), inArray(m.id, cobro.ids));
      const filas = await tx.select({ id: m.id }).from(m).where(filtro);
      if (filas.length !== cobro.ids.length)
        return fallo("El cobro ya no pertenece íntegro a la temporada activa.");
      const revertidas = await tx
        .update(m)
        .set({ pagadaEn: null, actualizadoEn: nuevaVersion(cobro.actualizadoEn) })
        .where(
          and(filtro, eq(m.pagadaEn, cobro.pagadaEn), eq(m.actualizadoEn, cobro.actualizadoEn)),
        )
        .returning({ id: m.id });
      return revertidas.length ? exito(null) : fallo("Las multas cambiaron después de este cobro.");
    });
  });
  return r.ok ? r.datos : r;
}

/** Quita una multa puesta por error. */
export async function quitarMulta(id: string): Promise<Resultado<null>> {
  const { db } = await obtenerDb();
  const m = schema.multas;
  const r = await capturar("No se pudo quitar la multa.", () =>
    db
      .delete(m)
      .where(
        and(
          eq(m.id, id),
          isNull(m.pagadaEn),
          eq(
            m.temporadaId,
            db
              .select({ id: schema.temporadas.id })
              .from(schema.temporadas)
              .where(eq(schema.temporadas.activa, true)),
          ),
        ),
      )
      .returning({ id: m.id }),
  );
  return !r.ok
    ? r
    : r.datos.length
      ? exito(null)
      : fallo(
          "Solo puedes quitar una multa pendiente de la temporada activa. Si está pagada, vuelve a pendiente primero.",
        );
}

export async function editarMultaPendiente(entrada: {
  id: string;
  actualizadoEn: string;
  fecha: string;
  importeCentimos: number;
  nota?: string | null;
}) {
  if (
    !esDia(entrada.fecha) ||
    !Number.isSafeInteger(entrada.importeCentimos) ||
    entrada.importeCentimos <= 0
  )
    return fallo("Revisa la fecha y el importe.");
  const { db } = await obtenerDb();
  const m = schema.multas;
  const r = await capturar("No se pudo editar la multa.", () =>
    db.transaction(async (tx) => {
      const temporada = await temporadaActivaMultas(tx);
      if (!temporada) return fallo("No hay temporada activa.");
      const [fila] = await tx
        .select({ actual: m, entrenamientoId: schema.asistencias.entrenamientoId })
        .from(m)
        .leftJoin(schema.asistencias, eq(schema.asistencias.multaId, m.id))
        .where(and(eq(m.id, entrada.id), eq(m.temporadaId, temporada.id)));
      if (
        !fila ||
        fila.entrenamientoId ||
        fila.actual.pagadaEn ||
        fila.actual.actualizadoEn !== entrada.actualizadoEn
      )
        return {
          ok: false as const,
          error: "Solo puedes editar una multa manual pendiente y actualizada.",
          actual: fila ?? null,
        };
      await tx
        .update(m)
        .set({
          fecha: entrada.fecha,
          importeCentimos: entrada.importeCentimos,
          nota: entrada.nota?.trim() || null,
          actualizadoEn: nuevaVersion(fila.actual.actualizadoEn),
        })
        .where(eq(m.id, entrada.id));
      return exito(null);
    }),
  );
  return r.ok ? r.datos : r;
}

export interface ConceptoEditado {
  id?: string;
  nombre: string;
  grupo: string;
  importeCentimos: number;
  porUnidad: boolean;
  opciones?: string[];
  activo: boolean;
}

/** Crea o cambia un concepto del catálogo. Las multas ya puestas no cambian. */
export async function guardarConcepto(entrada: ConceptoEditado): Promise<Resultado<null>> {
  const nombre = entrada.nombre.trim();
  if (!nombre) return fallo("El concepto necesita un nombre.");
  if (!GRUPOS_MULTA.includes(entrada.grupo as GrupoMulta)) return fallo("Grupo desconocido.");
  if (!(Number.isInteger(entrada.importeCentimos) && entrada.importeCentimos > 0)) {
    return fallo("El importe no es válido.");
  }
  const grupo = entrada.grupo as GrupoMulta;
  const clave = claveNombre(nombre);
  const { db } = await obtenerDb();
  const r = await capturar("No se pudo guardar el concepto.", () =>
    db.transaction(async (tx) => {
      await asegurarConceptos(tx);
      const [repetido] = await tx
        .select({ id: schema.multasConceptos.id })
        .from(schema.multasConceptos)
        .where(
          and(
            eq(schema.multasConceptos.grupo, grupo),
            eq(schema.multasConceptos.clave, clave),
            entrada.id ? ne(schema.multasConceptos.id, entrada.id) : undefined,
          ),
        );
      if (repetido) return fallo("Ya hay un concepto con ese nombre en ese grupo.");

      const valores = {
        nombre,
        clave,
        grupo,
        importeCentimos: entrada.importeCentimos,
        porUnidad: entrada.porUnidad,
        opciones: entrada.porUnidad
          ? [...new Set((entrada.opciones ?? []).map((o) => o.trim()))].filter(Boolean)
          : [],
        activo: entrada.activo,
      };
      if (entrada.id) {
        await tx
          .update(schema.multasConceptos)
          .set(valores)
          .where(eq(schema.multasConceptos.id, entrada.id));
      } else {
        await tx.insert(schema.multasConceptos).values({
          ...valores,
          orden: sql`(select coalesce(max(orden), -1) + 1 from multas_conceptos)`,
        });
      }
      return exito(null);
    }),
  );
  return r.ok ? r.datos : r;
}

export interface GastoEditado {
  actualizadoEn?: string;
  id?: string;
  concepto: string;
  importeCentimos: number;
  fecha: string;
  nota?: string;
}

/** Alta y edición solo en la temporada activa; misma barrera de sesión que ponerMulta. */
export async function guardarGasto(entrada: GastoEditado) {
  const error = errorGasto(entrada);
  if (error) return fallo(error);
  const { db } = await obtenerDb();
  const r = await capturar("No se pudo guardar el gasto.", () =>
    db.transaction(async (tx) => {
      const temporada = await temporadaActivaMultas(tx);
      if (!temporada) return fallo("No hay temporada activa.");
      const valores = {
        concepto: entrada.concepto.trim(),
        importeCentimos: entrada.importeCentimos,
        fecha: entrada.fecha,
        nota: entrada.nota?.trim() || null,
      };
      if (entrada.id) {
        const filtro = and(
          eq(schema.boteGastos.id, entrada.id),
          eq(schema.boteGastos.temporadaId, temporada.id),
        );
        const [actual] = await tx.select().from(schema.boteGastos).where(filtro);
        if (!actual || actual.actualizadoEn !== entrada.actualizadoEn)
          return {
            ok: false as const,
            error: "El gasto ha cambiado o no pertenece a la temporada activa.",
            actual: actual ?? null,
          };
        await tx
          .update(schema.boteGastos)
          .set({ ...valores, actualizadoEn: nuevaVersion(actual.actualizadoEn) })
          .where(filtro);
      } else {
        await tx.insert(schema.boteGastos).values({ ...valores, temporadaId: temporada.id });
      }
      return exito(null);
    }),
  );
  return r.ok ? r.datos : r;
}

export async function borrarGasto({ id, actualizadoEn }: Pick<GastoBote, "id" | "actualizadoEn">) {
  const { db } = await obtenerDb();
  const r = await capturar("No se pudo borrar el gasto.", () =>
    db.transaction(async (tx) => {
      const temporada = await temporadaActivaMultas(tx);
      if (!temporada) return fallo("No hay temporada activa.");
      const filtro = and(
        eq(schema.boteGastos.id, id),
        eq(schema.boteGastos.temporadaId, temporada.id),
      );
      const [actual] = await tx.select().from(schema.boteGastos).where(filtro);
      if (!actual || actual.actualizadoEn !== actualizadoEn) {
        return {
          ok: false as const,
          error: "El gasto ha cambiado o no pertenece a la temporada activa.",
          actual: actual ?? null,
        };
      }
      await tx.delete(schema.boteGastos).where(filtro);
      return exito(null);
    }),
  );
  return r.ok ? r.datos : r;
}
