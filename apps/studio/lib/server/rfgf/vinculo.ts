import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";
import type { DescargadorRfgf } from "./descargador";
import { schema, type Db, type TransaccionDb } from "@santiso/db";
import { and, eq } from "drizzle-orm";
import { grupoDeEnlace, type GrupoRfgf } from "@/lib/rfgf/enlace";
import { normalizarTemporada } from "@/lib/plantilla/historial";
import { fallo, type Resultado } from "@/lib/resultado";

export interface Vinculo {
  competicionId: string;
  enlace: string;
  temporadaId: string;
}

export class ErrorDeVinculo extends Error {}

export async function conResultadoDeVinculo<T>(
  mensaje: string,
  tarea: () => Promise<T>,
): Promise<Resultado<T>> {
  try {
    return { ok: true, datos: await tarea() };
  } catch (error) {
    if (error instanceof ErrorDeVinculo) return fallo(error.message);
    console.error(mensaje, error);
    return fallo(mensaje);
  }
}

export function exigirTemporada(publicada: string, local: string) {
  const temporada = normalizarTemporada(publicada);
  if (!temporada || temporada !== normalizarTemporada(local))
    throw new ErrorDeVinculo(`El calendario es de ${publicada} y la temporada activa es ${local}.`);
}

// El código de primaria y la página concreta son de navegación. El grupo se identifica
// dentro de la competición y temporada aunque la URL escriba los números con ceros.
export function mismoGrupo(a: GrupoRfgf | null, b: GrupoRfgf) {
  return (
    a !== null &&
    Number(a.codTemporada) === Number(b.codTemporada) &&
    Number(a.codCompeticion) === Number(b.codCompeticion) &&
    Number(a.codGrupo) === Number(b.codGrupo)
  );
}

export async function exigirGrupoLibre(tx: Db | TransaccionDb, grupo: GrupoRfgf, salvo?: string) {
  const filas = await tx
    .select({
      competicionId: schema.rfgfCompeticiones.competicionId,
      enlace: schema.rfgfCompeticiones.enlace,
    })
    .from(schema.rfgfCompeticiones);
  for (const fila of filas) {
    if (fila.competicionId !== salvo && mismoGrupo(grupoDeEnlace(fila.enlace), grupo))
      throw new ErrorDeVinculo("Ese grupo ya está enlazado a otra competición.");
  }
}

export async function leerVinculo(db: Db | TransaccionDb, competicionId: string) {
  const [fila] = await db
    .select({
      competicionId: schema.competiciones.id,
      temporadaId: schema.temporadas.id,
      temporada: schema.temporadas.nombre,
      categoria: schema.competiciones.categoria,
      nombre: schema.competiciones.nombre,
      formato: schema.competiciones.formato,
      enlace: schema.rfgfCompeticiones.enlace,
      horariosEn: schema.rfgfCompeticiones.horariosEn,
    })
    .from(schema.rfgfCompeticiones)
    .innerJoin(
      schema.competiciones,
      eq(schema.competiciones.id, schema.rfgfCompeticiones.competicionId),
    )
    .innerJoin(schema.temporadas, eq(schema.temporadas.id, schema.competiciones.temporadaId))
    .where(and(eq(schema.competiciones.id, competicionId), eq(schema.temporadas.activa, true)));
  return fila;
}

export async function exigirVinculo(db: Db | TransaccionDb, esperado: Vinculo) {
  const fila = await leerVinculo(db, esperado.competicionId);
  if (!fila || fila.enlace !== esperado.enlace || fila.temporadaId !== esperado.temporadaId)
    throw new ErrorDeVinculo(
      "Ha cambiado el enlace o la temporada. Vuelve a abrir la competición.",
    );
  return fila;
}

// Una operación conserva el vínculo que vio al empezar, también en las escrituras de sus auxiliares.
const enCurso = new AsyncLocalStorage<Vinculo>();

export async function comprobarVinculoEnCurso(db: Db | TransaccionDb) {
  const vinculo = enCurso.getStore();
  if (vinculo) await exigirVinculo(db, vinculo);
}

export function escribirConVinculo<T>(db: Db, escribir: (tx: TransaccionDb) => Promise<T>) {
  return db.transaction(async (tx) => {
    await comprobarVinculoEnCurso(tx);
    return escribir(tx);
  });
}

export function conVinculo<T>(
  db: Db,
  vinculo: Vinculo,
  red: DescargadorRfgf,
  tarea: (red: DescargadorRfgf) => Promise<T>,
) {
  async function pedir<R>(lectura: () => Promise<R>) {
    await exigirVinculo(db, vinculo);
    const resultado = await lectura();
    await exigirVinculo(db, vinculo);
    return resultado;
  }
  return enCurso.run(vinculo, () =>
    tarea({
      html: (url) => pedir(() => red.html(url)),
      pdf: (url) => pedir(() => red.pdf(url)),
    }),
  );
}
