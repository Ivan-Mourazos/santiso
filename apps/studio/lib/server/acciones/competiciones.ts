"use server";

import { schema, type TransaccionDb } from "@santiso/db";
import {
  esValorDe,
  FORMATOS_COMPETICION,
  normalizarCategoria,
  normalizarNombreCompeticion,
  type ReglaClasificacion,
  reglasClasificacionSchema,
} from "@santiso/domain";
import { and, eq, max, min } from "drizzle-orm";
import type { CompeticionDto } from "@/lib/dto";
import { capturar, exito, fallo, type Resultado } from "@/lib/resultado";
import { avisoSolape } from "@/lib/clasificacion/zonas";
import { grupoDeEnlace } from "@/lib/rfgf/enlace";
import { listarCompeticiones, reglasDeCompeticion } from "@/lib/server/consultas/competiciones";
import { temporadaActivaId } from "@/lib/server/consultas/temporadas";
import { obtenerDb } from "@/lib/server/db";
import { soloAdmin } from "@/lib/server/acceso/permisos";
import { ErrorDeVinculo, conResultadoDeVinculo, exigirGrupoLibre } from "@/lib/server/rfgf/vinculo";
import {
  leerCalendarioFederacion,
  prepararPrevia,
  recordarPrevia,
} from "@/lib/server/rfgf/calendario";
import { conCandadoRfgf } from "@/lib/server/rfgf/candado";
import { crearDescargador } from "@/lib/server/rfgf/descargador";

export async function cargarCompeticiones(): Promise<Resultado<CompeticionDto[]>> {
  return capturar("No se pudieron cargar las competiciones.", listarCompeticiones);
}

/** Lectura de reglas para los componentes cliente; `consultas/` lleva `server-only`. */
export async function cargarReglas(competicionId: string): Promise<ReglaClasificacion[]> {
  return competicionId ? reglasDeCompeticion(competicionId) : [];
}

export async function crearCompeticion(entrada: {
  nombre: string;
  categoria: string;
  formato: string;
}): Promise<Resultado<CompeticionDto>> {
  const sinPermiso = await soloAdmin();
  if (sinPermiso) return sinPermiso;
  const nombre = entrada.nombre.trim();
  if (!nombre) return fallo("El nombre es obligatorio.", { nombre: "Obligatorio" });

  let categoria: ReturnType<typeof normalizarCategoria>;
  try {
    categoria = normalizarCategoria(entrada.categoria);
  } catch {
    return fallo("Categoría desconocida.", { categoria: "No válida" });
  }
  if (!esValorDe(FORMATOS_COMPETICION, entrada.formato)) {
    return fallo("Formato desconocido.", { formato: "No válido" });
  }
  const formato = entrada.formato;

  const temporadaId = await temporadaActivaId();
  if (!temporadaId) return fallo("No hay temporada activa: crea una antes.");

  const { db } = await obtenerDb();
  return conResultadoDeVinculo("No se pudo crear la competición.", () =>
    db.transaction((tx) => insertarCompeticion(tx, temporadaId, categoria, nombre, formato)),
  );
}

async function insertarCompeticion(
  tx: TransaccionDb,
  temporadaId: string,
  categoria: ReturnType<typeof normalizarCategoria>,
  nombre: string,
  formato: (typeof FORMATOS_COMPETICION)[number],
) {
  const [existente] = await tx
    .select({ id: schema.competiciones.id })
    .from(schema.competiciones)
    .where(
      and(
        eq(schema.competiciones.temporadaId, temporadaId),
        eq(schema.competiciones.categoria, categoria),
        eq(schema.competiciones.nombre, nombre),
      ),
    );
  if (existente) throw new ErrorDeVinculo("Ya existe una competición con ese nombre.");

  const [ultimo] = await tx
    .select({ orden: max(schema.competiciones.orden) })
    .from(schema.competiciones)
    .where(
      and(
        eq(schema.competiciones.temporadaId, temporadaId),
        eq(schema.competiciones.categoria, categoria),
      ),
    );
  const [creada] = await tx
    .insert(schema.competiciones)
    .values({ temporadaId, categoria, nombre, formato, orden: (ultimo?.orden ?? 0) + 10 })
    .returning({
      id: schema.competiciones.id,
      categoria: schema.competiciones.categoria,
      nombre: schema.competiciones.nombre,
      orden: schema.competiciones.orden,
      formato: schema.competiciones.formato,
    });
  if (!creada) throw new Error("La inserción no devolvió ninguna fila");
  return { ...creada, activa: true };
}

/**
 * Alta a partir del enlace de futgal.es: nombre y formato salen de la federación y la competición
 * queda enlazada. Solo crea la competición; sus equipos y partidos se traen desde Federación.
 */
export async function crearCompeticionDesdeEnlace(entrada: {
  enlace: string;
  categoria: string;
  /** Si se escribe, manda sobre el de la federación. */
  nombre?: string;
}): Promise<Resultado<CompeticionDto>> {
  const sinPermiso = await soloAdmin();
  if (sinPermiso) return sinPermiso;
  const enlace = entrada.enlace.trim();
  const grupo = grupoDeEnlace(enlace);
  if (!grupo) {
    return fallo(
      "Ese enlace no vale. Pega el del calendario o el de una jornada de la competición en futgal.es.",
    );
  }
  return conCandadoRfgf(
    "alta desde enlace",
    null,
    async () => {
      const { db } = await obtenerDb();
      return conResultadoDeVinculo("No se pudo crear la competición con su enlace.", async () => {
        const categoria = normalizarCategoria(entrada.categoria);
        const temporadaId = await temporadaActivaId();
        if (!temporadaId) throw new ErrorDeVinculo("No hay temporada activa.");
        await exigirGrupoLibre(db, grupo);
        const calendario = await leerCalendarioFederacion(grupo, crearDescargador()).catch(
          (error: unknown) => {
            throw new ErrorDeVinculo(
              `No se pudo leer esa competición en la federación: ${error instanceof Error ? error.message : "motivo desconocido"}`,
            );
          },
        );
        const nombre =
          entrada.nombre?.trim() || normalizarNombreCompeticion(calendario.competicion);
        const formato = calendario.jornadas.some((j) => j.fase) ? "eliminatoria" : "liga";
        const { creada, previa } = await db.transaction(async (tx) => {
          await exigirGrupoLibre(tx, grupo);
          const [activa] = await tx
            .select()
            .from(schema.temporadas)
            .where(eq(schema.temporadas.activa, true));
          if (activa?.id !== temporadaId)
            throw new ErrorDeVinculo("Ha cambiado la temporada activa.");
          const creada = await insertarCompeticion(tx, temporadaId, categoria, nombre, formato);
          const vinculo = { competicionId: creada.id, enlace, temporadaId };
          await tx.insert(schema.rfgfCompeticiones).values({ competicionId: creada.id, enlace });
          return { creada, previa: await prepararPrevia(tx, calendario, vinculo) };
        });
        recordarPrevia(previa);
        return creada;
      });
    },
    fallo,
  );
}

/**
 * La que abre Studio al entrar en Partidos, Clasificación, Goleadores, Calendario o Carteles: la
 * primera por `orden` de su temporada y categoría. Fijarla es pasarla por delante de las demás.
 */
export async function fijarCompeticionPorDefecto(id: string): Promise<Resultado<null>> {
  const sinPermiso = await soloAdmin();
  if (sinPermiso) return sinPermiso;
  const { db } = await obtenerDb();
  return capturar("No se pudo fijar la competición por defecto.", () =>
    db.transaction(async (tx) => {
      const [competicion] = await tx
        .select({
          temporadaId: schema.competiciones.temporadaId,
          categoria: schema.competiciones.categoria,
          orden: schema.competiciones.orden,
        })
        .from(schema.competiciones)
        .where(eq(schema.competiciones.id, id));
      if (!competicion) throw new Error("La competición no existe.");
      const [primera] = await tx
        .select({ orden: min(schema.competiciones.orden) })
        .from(schema.competiciones)
        .where(
          and(
            eq(schema.competiciones.temporadaId, competicion.temporadaId),
            eq(schema.competiciones.categoria, competicion.categoria),
          ),
        );
      const menor = primera?.orden ?? competicion.orden;
      await tx
        .update(schema.competiciones)
        .set({ orden: menor - 10 })
        .where(eq(schema.competiciones.id, id));
      return null;
    }),
  );
}

/** Borra una competición vacía. Con jornadas se niega: el borrado en cascada se llevaría partidos. */
export async function borrarCompeticion(id: string): Promise<Resultado<null>> {
  const sinPermiso = await soloAdmin();
  if (sinPermiso) return sinPermiso;
  const { db } = await obtenerDb();
  const [jornada] = await db
    .select({ id: schema.jornadas.id })
    .from(schema.jornadas)
    .where(eq(schema.jornadas.competicionId, id));
  if (jornada) return fallo("No se puede borrar: la competición tiene jornadas.");

  const resultado = await capturar("No se pudo borrar la competición.", async () => {
    await db.delete(schema.competiciones).where(eq(schema.competiciones.id, id));
    return null;
  });
  return resultado.ok ? exito(null) : resultado;
}

export async function guardarReglas(
  competicionId: string,
  reglas: unknown,
): Promise<Resultado<null>> {
  const sinPermiso = await soloAdmin();
  if (sinPermiso) return sinPermiso;
  const analizado = reglasClasificacionSchema.safeParse(reglas);
  if (!analizado.success) return fallo("Las reglas de clasificación no son válidas.");
  const solape = avisoSolape(analizado.data);
  if (solape) return fallo(solape);

  const { db } = await obtenerDb();
  const resultado = await capturar("No se pudieron guardar las reglas.", async () => {
    const [guardada] = await db
      .update(schema.competiciones)
      .set({ reglasClasificacion: analizado.data })
      .where(
        and(
          eq(schema.competiciones.id, competicionId),
          eq(schema.competiciones.categoria, "Senior"),
        ),
      )
      .returning({ id: schema.competiciones.id });
    return guardada;
  });
  if (!resultado.ok) return resultado;
  return resultado.datos ? exito(null) : fallo("Elige una competición Senior para editar zonas.");
}
