"use server";

import { type ConexionDb, schema } from "@santiso/db";
import {
  claveNombre,
  esEquipoPropio,
  normalizarCategoria,
  normalizarNombreEquipo,
} from "@santiso/domain";
import { and, eq, or, sql } from "drizzle-orm";
import type { EquipoCatalogo } from "@/lib/equipos/modelo";
import type { EquipoDto } from "@/lib/dto";
import { urlMedia } from "@/lib/media";
import { capturar, exito, fallo, type Resultado } from "@/lib/resultado";
import {
  catalogoEquipos,
  equiposDeCompeticion,
  equiposPorIds,
  listarEquiposDeCategoria,
} from "@/lib/server/consultas/equipos";
import { obtenerDb } from "@/lib/server/db";
import { guardarImagenOpcional } from "@/lib/server/imagen";
import { soloAdmin } from "@/lib/server/acceso/permisos";

/**
 * Envoltorios de servidor para los componentes cliente. Las funciones de `consultas/` llevan
 * `server-only` y no pueden importarse desde el navegador: el cliente entra siempre por aquí.
 */
export async function cargarEquiposDeCompeticion(competicionId: string): Promise<EquipoDto[]> {
  return equiposDeCompeticion(competicionId);
}

export async function cargarEquiposPorIds(ids: string[]): Promise<EquipoDto[]> {
  return equiposPorIds(ids);
}

export async function cargarEquiposDeCategoria(categoria: string): Promise<EquipoDto[]> {
  return listarEquiposDeCategoria(categoria);
}

/** El equipo propio de una categoría (la ficha «UD Santiso» sin `id`); `null` si no hay. */
export async function cargarIdEquipoPropio(categoria: string): Promise<string | null> {
  const equipos = await listarEquiposDeCategoria(categoria);
  return equipos.find((e) => e.es_propio)?.id ?? null;
}

/**
 * Carga de la pantalla de equipos en una sola acción: la librería de la categoría y los
 * inscritos en la competición. Dos acciones separadas serían dos viajes en serie.
 */
export async function cargarPantallaEquipos(
  categoria: string,
  competicionId: string,
): Promise<{ todos: EquipoDto[]; inscritos: EquipoDto[] }> {
  const [todos, inscritos] = await Promise.all([
    listarEquiposDeCategoria(categoria),
    competicionId ? equiposDeCompeticion(competicionId) : Promise.resolve([]),
  ]);
  return { todos, inscritos };
}

/** Alta o edición de un equipo. `id` vacío es alta. `competicionId` lo inscribe tras guardarlo. */
export async function guardarEquipo(formulario: FormData): Promise<Resultado<EquipoDto>> {
  const sinPermiso = await soloAdmin();
  if (sinPermiso) return sinPermiso;
  const id = String(formulario.get("id") ?? "").trim();
  const escrito = String(formulario.get("nombre") ?? "").trim();
  const competicionId = String(formulario.get("competicionId") ?? "").trim();
  if (!escrito) return fallo("El nombre es obligatorio.", { nombre: "Obligatorio" });

  let categoria: ReturnType<typeof normalizarCategoria>;
  try {
    categoria = normalizarCategoria(String(formulario.get("categoria") ?? ""));
  } catch {
    return fallo("Categoría desconocida.", { categoria: "No válida" });
  }

  // Mismas reglas que el resto de la base: «MELIDE VETERANOS» se guarda como «Melide».
  const nombre = normalizarNombreEquipo(escrito, categoria);
  const clave = claveNombre(nombre);
  const { db } = await obtenerDb();
  const [chocante] = await db
    .select({ id: schema.equipos.id })
    .from(schema.equipos)
    .where(and(eq(schema.equipos.categoria, categoria), eq(schema.equipos.clave, clave)));
  if (chocante && chocante.id !== id) {
    return fallo("Ya existe un equipo con ese nombre en esta categoría.", { nombre: "Repetido" });
  }

  const aspecto = await leerAspecto(formulario);
  if (!aspecto.ok) return aspecto;

  const guardado = await capturar("No se pudo guardar el equipo.", async () => {
    // «Es propio» se decide al crearlo. Al editar no se recalcula por el nombre: renombrar al
    // Santiso lo dejaba como rival.
    const valores = { nombre, clave, categoria, ...aspecto.datos };
    const [fila] = id
      ? await db
          .update(schema.equipos)
          .set({ ...valores, colorFederacion: colorFederacionTras(aspecto.datos) })
          .where(eq(schema.equipos.id, id))
          .returning(COLUMNAS)
      : await db
          .insert(schema.equipos)
          .values({ ...valores, esPropio: esEquipoPropio(nombre) })
          .returning(COLUMNAS);
    if (!fila) throw new Error("La operación no devolvió ninguna fila");
    return fila;
  });
  if (!guardado.ok) return guardado;

  if (competicionId) {
    const inscrito = await inscribirEquipo(competicionId, guardado.datos.id);
    if (!inscrito.ok) return inscrito;
  }
  return exito(aDto(guardado.datos));
}

/**
 * «Editar» desde la ficha del equipo: escudo, 3D y colores. **Nunca el nombre** (lo manda la
 * federación) ni «es propio». Solo el administrador, también para los rivales.
 */
export async function guardarAspectoEquipo(formulario: FormData): Promise<Resultado<EquipoDto>> {
  const sinPermiso = await soloAdmin();
  if (sinPermiso) return sinPermiso;
  const id = String(formulario.get("id") ?? "").trim();
  if (!id) return fallo("Falta el equipo.");
  const aspecto = await leerAspecto(formulario);
  if (!aspecto.ok) return aspecto;
  const { db } = await obtenerDb();
  const guardado = await capturar("No se pudo guardar el equipo.", async () => {
    const [fila] = await db
      .update(schema.equipos)
      .set({ ...aspecto.datos, colorFederacion: colorFederacionTras(aspecto.datos) })
      .where(eq(schema.equipos.id, id))
      .returning(COLUMNAS);
    return fila ?? null;
  });
  if (!guardado.ok) return guardado;
  if (!guardado.datos) return fallo("Ese equipo ya no está.");
  return exito(aDto(guardado.datos));
}

/** Lo que cambia «Editar»: lo que el formulario no trae se queda como estaba. */
type Aspecto = {
  escudo?: string;
  escudo3d?: boolean;
  color?: string | null;
  color2?: string | null;
};

/** Escudo, 3D y colores del formulario, ya comprobados. */
async function leerAspecto(formulario: FormData): Promise<Resultado<Aspecto>> {
  // Color del equipo: vacío lo quita (vuelve a sacarse del escudo).
  const colorEscrito = formulario.has("color")
    ? String(formulario.get("color") ?? "").trim()
    : null;
  if (colorEscrito && !/^#[0-9a-f]{6}$/i.test(colorEscrito)) {
    return fallo("El color debe ser #rrggbb.", { color: "No válido" });
  }
  const color2Escrito = formulario.has("color2")
    ? String(formulario.get("color2") ?? "").trim()
    : null;
  if (color2Escrito && !/^#[0-9a-f]{6}$/i.test(color2Escrito)) {
    return fallo("El segundo color debe ser #rrggbb.", { color2: "No válido" });
  }
  // Sin primer color no hay segundo: los carteles sacarían el primero del escudo y el segundo
  // quedaría suelto.
  const sinPrimero = colorEscrito !== null && colorEscrito === "";

  const imagen = await guardarImagenOpcional(formulario, "escudo", "escudos");
  if (!imagen.ok) return imagen;
  return exito({
    ...(imagen.datos ? { escudo: imagen.datos } : {}),
    ...(formulario.has("escudo3d") ? { escudo3d: formulario.get("escudo3d") === "1" } : {}),
    ...(colorEscrito !== null ? { color: colorEscrito.toLowerCase() || null } : {}),
    ...(color2Escrito !== null || sinPrimero
      ? { color2: sinPrimero ? null : color2Escrito?.toLowerCase() || null }
      : {}),
  });
}

/** Un color cambiado a mano deja de ser el de la federación: ya no se vuelve a escribir. */
function colorFederacionTras(valores: Aspecto) {
  const nuevo = (columna: "color" | "color2") => {
    const valor = valores[columna];
    return valor === undefined ? schema.equipos[columna] : sql`${valor}`;
  };
  return sql<boolean>`case when ${schema.equipos.color} is ${nuevo("color")} and ${schema.equipos.color2} is ${nuevo("color2")} then ${schema.equipos.colorFederacion} else 0 end`;
}

const COLUMNAS = {
  id: schema.equipos.id,
  nombre: schema.equipos.nombre,
  categoria: schema.equipos.categoria,
  escudo: schema.equipos.escudo,
  esPropio: schema.equipos.esPropio,
  escudo3d: schema.equipos.escudo3d,
  color: schema.equipos.color,
  color2: schema.equipos.color2,
};

function aDto(fila: {
  id: string;
  nombre: string;
  categoria: string;
  escudo: string | null;
  esPropio: boolean;
  escudo3d: boolean;
  color: string | null;
  color2: string | null;
}): EquipoDto {
  return {
    id: fila.id,
    nombre: fila.nombre,
    categoria: fila.categoria,
    escudo_url: fila.escudo ? urlMedia(fila.escudo) : null,
    es_propio: fila.esPropio,
    escudo_3d: fila.escudo3d,
    color: fila.color,
    color_2: fila.color2,
  };
}

type Tx = Parameters<Parameters<ConexionDb["db"]["transaction"]>[0]>[0];

/** Comprueba el enlace dentro de la misma transacción que escribe la inscripción. */
async function conCompeticion<T>(
  competicionId: string,
  mensaje: string,
  operar: (tx: Tx, categoria: ReturnType<typeof normalizarCategoria>, esTecnico: boolean) => Promise<Resultado<T>>,
): Promise<Resultado<T>> {
  const { db } = await obtenerDb();
  const permiso = await soloAdmin();
  const resultado = await capturar(mensaje, () => db.transaction(async (tx) => {
    const [destino] = await tx.select({
      categoria: schema.competiciones.categoria,
      enlace: schema.rfgfCompeticiones.competicionId,
    }).from(schema.competiciones)
      .leftJoin(schema.rfgfCompeticiones, eq(schema.rfgfCompeticiones.competicionId, schema.competiciones.id))
      .where(eq(schema.competiciones.id, competicionId));
    if (!destino) return fallo("La competición no existe.");
    if (destino.enlace && permiso) return permiso;
    return operar(tx, destino.categoria, Boolean(permiso));
  }));
  return resultado.ok ? resultado.datos : resultado;
}

export async function crearRivalLocal(competicionId: string, escrito: string): Promise<Resultado<null>> {
  return conCompeticion(competicionId, "No se pudo crear el rival.", async (tx, categoria) => {
    const nombre = normalizarNombreEquipo(escrito.trim(), categoria);
    if (!nombre || esEquipoPropio(nombre)) return fallo("Escribe el nombre de un rival.");
    const [rival] = await tx.insert(schema.equipos)
      .values({ nombre, clave: claveNombre(nombre), categoria, esPropio: false })
      .onConflictDoNothing().returning({ id: schema.equipos.id });
    if (!rival) return fallo("Ese rival ya existe. Inscríbelo desde la lista.");
    await tx.insert(schema.competicionEquipos).values({ competicionId, equipoId: rival.id });
    return exito(null);
  });
}

async function cambiarInscripcion(competicionId: string, equipoId: string, alta: boolean) {
  return conCompeticion(competicionId, "No se pudo cambiar la inscripción.", async (tx, categoria, esTecnico) => {
    if (esTecnico) {
      const [rival] = await tx.select({ propio: schema.equipos.esPropio, categoria: schema.equipos.categoria })
        .from(schema.equipos).where(eq(schema.equipos.id, equipoId));
      if (!rival || rival.propio || rival.categoria !== categoria) return fallo("Elige un rival de esta categoría.");
    }
    if (alta) {
      await tx.insert(schema.competicionEquipos).values({ competicionId, equipoId }).onConflictDoNothing();
    } else {
      await tx.delete(schema.competicionEquipos).where(and(
        eq(schema.competicionEquipos.competicionId, competicionId),
        eq(schema.competicionEquipos.equipoId, equipoId),
      ));
    }
    return exito(null);
  });
}

export async function inscribirEquipo(competicionId: string, equipoId: string): Promise<Resultado<null>> {
  return cambiarInscripcion(competicionId, equipoId, true);
}

export async function quitarEquipoDeCompeticion(competicionId: string, equipoId: string): Promise<Resultado<null>> {
  return cambiarInscripcion(competicionId, equipoId, false);
}

/**
 * Borra un equipo de la librería. Se niega si tiene partidos: la clave foránea es `restrict`
 * y el borrado fallaría con un error de SQLite en vez de con un mensaje entendible.
 */
export async function borrarEquipo(id: string): Promise<Resultado<null>> {
  const sinPermiso = await soloAdmin();
  if (sinPermiso) return sinPermiso;
  const { db } = await obtenerDb();
  const [partido] = await db
    .select({ id: schema.partidos.id })
    .from(schema.partidos)
    .where(or(eq(schema.partidos.equipoLocalId, id), eq(schema.partidos.equipoVisitanteId, id)));
  if (partido) return fallo("No se puede borrar: el equipo tiene partidos.");

  const resultado = await capturar("No se pudo borrar el equipo.", async () => {
    await db.transaction(async (tx) => {
      await tx.delete(schema.competicionEquipos).where(eq(schema.competicionEquipos.equipoId, id));
      await tx.delete(schema.equipos).where(eq(schema.equipos.id, id));
    });
    return null;
  });
  return resultado.ok ? exito(null) : resultado;
}

/** Lectura enriquecida de la biblioteca para la pantalla de Equipos. */
export async function cargarCatalogoEquipos(): Promise<EquipoCatalogo[]> {
  return catalogoEquipos();
}
