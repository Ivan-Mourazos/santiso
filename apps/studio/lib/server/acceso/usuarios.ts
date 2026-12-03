import "server-only";

import { type ConexionDb, schema } from "@santiso/db";
import { and, asc, count, eq, ne } from "drizzle-orm";
import {
  claveCorrecta,
  errorDeClave,
  errorDeUsuario,
  hashDeClave,
  normalizarUsuario,
} from "@/lib/acceso/claves";

type Db = ConexionDb["db"];
export type TxAcceso = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type Rol = (typeof schema.ROLES_USUARIO)[number];

export interface UsuarioDto {
  id: string;
  usuario: string;
  nombre: string;
  rol: Rol;
  activo: boolean;
}

/** Error con un mensaje que se puede enseñar tal cual a quien usa la pantalla. */
export class ErrorDeUsuario extends Error {}

const columnas = {
  id: schema.usuarios.id,
  usuario: schema.usuarios.usuario,
  nombre: schema.usuarios.nombre,
  rol: schema.usuarios.rol,
  activo: schema.usuarios.activo,
};

export async function hayUsuarios(db: Pick<Db, "select">): Promise<boolean> {
  const [fila] = await db.select({ total: count() }).from(schema.usuarios);
  return (fila?.total ?? 0) > 0;
}

export function listarUsuarios(db: Db): Promise<UsuarioDto[]> {
  return db.select(columnas).from(schema.usuarios).orderBy(asc(schema.usuarios.nombre));
}

export async function crearUsuario(
  db: Pick<Db, "select" | "insert">,
  entrada: { usuario: string; nombre: string; rol: Rol; clave: string },
): Promise<UsuarioDto> {
  const usuario = normalizarUsuario(entrada.usuario);
  const nombre = entrada.nombre.trim();
  const problema = errorDeUsuario(usuario) ?? errorDeClave(entrada.clave);
  if (problema) throw new ErrorDeUsuario(problema);
  if (!nombre) throw new ErrorDeUsuario("Falta el nombre.");
  const [repetido] = await db
    .select({ id: schema.usuarios.id })
    .from(schema.usuarios)
    .where(eq(schema.usuarios.usuario, usuario));
  if (repetido) throw new ErrorDeUsuario("Ya hay alguien con ese usuario.");
  const [creado] = await db
    .insert(schema.usuarios)
    .values({ usuario, nombre, rol: entrada.rol, claveHash: await hashDeClave(entrada.clave) })
    .returning(columnas);
  if (!creado) throw new Error("La inserción no devolvió ninguna fila");
  return creado;
}

// Se comprueba una contraseña aunque el usuario no exista: así responder tarda lo mismo y no
// se puede averiguar qué usuarios hay midiendo el tiempo.
const HASH_DE_RELLENO = hashDeClave("relleno-para-usuarios-que-no-existen");

/** El usuario si las credenciales valen y está activo; `null` en cualquier otro caso. */
export async function comprobarCredenciales(
  db: Db,
  usuario: string,
  clave: string,
): Promise<(UsuarioDto & { claveHash: string }) | null> {
  const [fila] = await db
    .select({ ...columnas, claveHash: schema.usuarios.claveHash })
    .from(schema.usuarios)
    .where(eq(schema.usuarios.usuario, normalizarUsuario(usuario)));
  const buena = await claveCorrecta(clave, fila?.claveHash ?? (await HASH_DE_RELLENO));
  if (!fila || !buena || !fila.activo) return null;
  return fila;
}

/**
 * Cambia la contraseña y cierra las sesiones abiertas de ese usuario, salvo `conservarSesion`
 * (la de quien se cambia la suya): si se cambia porque alguien la sabía, deja de servirle.
 */
export async function cambiarClave(
  db: Db,
  usuarioId: string,
  clave: string,
  conservarSesion?: string,
  hashActual?: string,
): Promise<void> {
  const problema = errorDeClave(clave);
  if (problema) throw new ErrorDeUsuario(problema);
  const claveHash = await hashDeClave(clave);
  await db.transaction(async (tx) => {
    const cambiados = await tx.update(schema.usuarios).set({ claveHash })
      .where(and(eq(schema.usuarios.id, usuarioId), hashActual === undefined ? undefined : and(
        eq(schema.usuarios.activo, true), eq(schema.usuarios.claveHash, hashActual),
      )))
      .returning({ id: schema.usuarios.id });
    if (!cambiados.length) throw new ErrorDeUsuario(hashActual ? "La contraseña actual ya no es válida." : "Ese usuario ya no existe.");
    await tx.delete(schema.sesiones).where(and(
      eq(schema.sesiones.usuarioId, usuarioId),
      conservarSesion ? ne(schema.sesiones.id, conservarSesion) : undefined,
    ));
  });
}

/** Da o quita el acceso. Quitarlo cierra sus sesiones. Siempre queda un administrador activo. */
export async function activarUsuario(db: Db, usuarioId: string, activo: boolean): Promise<void> {
  await db.transaction(async (tx) => {
    const [actual] = await tx
      .select(columnas)
      .from(schema.usuarios)
      .where(eq(schema.usuarios.id, usuarioId));
    if (!actual) throw new ErrorDeUsuario("Ese usuario ya no existe.");
    if (!activo && actual.rol === "admin") {
      const [otros] = await tx
        .select({ total: count() })
        .from(schema.usuarios)
        .where(
          and(
            eq(schema.usuarios.rol, "admin"),
            eq(schema.usuarios.activo, true),
            ne(schema.usuarios.id, usuarioId),
          ),
        );
      if (!otros?.total) throw new ErrorDeUsuario("Tiene que quedar un administrador con acceso.");
    }
    await tx.update(schema.usuarios).set({ activo }).where(eq(schema.usuarios.id, usuarioId));
    if (!activo) await tx.delete(schema.sesiones).where(eq(schema.sesiones.usuarioId, usuarioId));
  });
}
