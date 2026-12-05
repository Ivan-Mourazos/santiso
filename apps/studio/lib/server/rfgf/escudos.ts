import "server-only";
import { escribirConVinculo } from "./vinculo";

import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { codigoDeTemporada } from "@santiso/actas";
import { DIR_MEDIA, schema, type Db } from "@santiso/db";
import { and, asc, eq, exists, inArray, isNotNull, isNull, ne, notExists, or, count, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import sharp from "sharp";
import { exigirSesion } from "@/lib/server/db";
import { guardarImagen, resolverRutaMedia, type CarpetaMedia } from "@/lib/server/media";
import { exito, fallo } from "@/lib/resultado";
import { direccionesEscudo } from "@/lib/rfgf/jornada";
import { PausaFederacion } from "./cuota";
import { conCandadoRfgf } from "./candado";
import type { DescargadorEscudos } from "./descargador";
import { dibujarEscudoGenerico } from "./escudo-generico";
import { nombreParaEscudo, parecidoParaEscudo } from "./escudos-hermanos";
import { prepararEscudoGenerado } from "./fondo-escudo";
import { LimiteCodex, type GeneradorEscudos } from "./generador-escudos";

const { equipos, rfgfEscudos: escudos, rfgfClubes: clubes } = schema;
const PAGINA = "https://www.futgal.es/pnfg/NPcd/NFG_VisCompeticiones_Club";
const CARPETA_ORIGINALES: CarpetaMedia = "escudos-federacion";
const rivalSinEscudo = and(eq(equipos.esPropio, false), isNull(equipos.escudo));
const estadosVisibles = ["pendiente", "generando", "propuesto", "error"] as const;
const SIN_ORIGINAL = "La federación no publica un escudo para este club.";
const GENERICO = '{"tipo":"generico"}';
const HERMANO = "hermano:";
const HERMANO_RECHAZADO = "hermano rechazado";
const ausenciaConfirmada = and(isNull(escudos.original), eq(escudos.error, SIN_ORIGINAL));
type Escudo = typeof escudos.$inferSelect;

export function codigoTemporadaEscudos(nombre: string) {
  const inicio = /^(\d{4})(?:\/\d{2}|-\d{4})$/.exec(nombre)?.[1];
  return inicio ? codigoDeTemporada(`${inicio}-${Number(inicio) + 1}`) : null;
}

function esGenerico(descripcion: string | null) {
  try {
    return descripcion !== null && JSON.parse(descripcion)?.tipo === "generico";
  } catch {
    return false;
  }
}

function genericoEnSustitucion(
  fila: Pick<Escudo, "estado" | "propuesto" | "descripcion" | "original">,
) {
  return esGenerico(fila.descripcion) &&
    (fila.estado === "pendiente" || (fila.estado === "propuesto" && fila.original))
    ? fila.propuesto
    : null;
}

function rivalConEscudo(clave: string) {
  return and(eq(equipos.esPropio, false), eq(equipos.escudo, clave));
}

function equiposConGenerico(db: Pick<Db, "select">) {
  return db
    .select({ id: equipos.id })
    .from(equipos)
    .where(
      and(
        eq(equipos.clubCodigo, escudos.clubCodigo),
        eq(equipos.esPropio, false),
        eq(equipos.escudo, escudos.propuesto),
      ),
    );
}

async function cerrarSustitucionSinGenerico(db: Pick<Db, "select" | "update">, fila: Escudo) {
  const [cerrada] = await db
    .update(escudos)
    .set({ estado: "aceptado", error: null })
    .where(and(mismaVersion(fila), eq(escudos.estado, fila.estado), notExists(equiposConGenerico(db))))
    .returning({ codigo: escudos.clubCodigo });
  return Boolean(cerrada);
}

async function cerrarSustitucionesSinGenerico(db: Db) {
  const filas = await db
    .select()
    .from(escudos)
    .where(
      and(
        inArray(escudos.estado, ["pendiente", "propuesto"]),
        isNotNull(escudos.propuesto),
        notExists(equiposConGenerico(db)),
      ),
    );
  for (const fila of filas) {
    if (genericoEnSustitucion(fila)) await cerrarSustitucionSinGenerico(db, fila);
  }
}

function faltanEscudos(db: Pick<Db, "select">) {
  return exists(
    db
      .select({ id: equipos.id })
      .from(equipos)
      .where(and(eq(equipos.clubCodigo, escudos.clubCodigo), rivalSinEscudo)),
  );
}

async function urlsDeJornada(db: Pick<Db, "selectDistinct">, codigos?: string[]) {
  const filas = await db
    .selectDistinct({ codigo: equipos.clubCodigo, url: equipos.escudoJornadaUrl })
    .from(equipos)
    .where(
      and(
        codigos ? inArray(equipos.clubCodigo, codigos) : isNotNull(equipos.clubCodigo),
        isNotNull(equipos.escudoJornadaUrl),
      ),
    );
  const urls = new Map<string, string | null>();
  for (const { codigo, url } of filas) urls.set(codigo!, urls.has(codigo!) ? null : url);
  return urls;
}

export async function registrarEscudosObservados(
  db: Db,
  escudosPorEquipo: ReadonlyMap<string, string>,
) {
  if (!escudosPorEquipo.size) return;
  await escribirConVinculo(db, async (tx) => {
    const filas = await tx
      .select({ id: equipos.id, codigo: equipos.clubCodigo })
      .from(equipos)
      .where(inArray(equipos.id, [...escudosPorEquipo.keys()]));
    const codigos = [...new Set(filas.flatMap(({ codigo }) => (codigo ? [codigo] : [])))];
    const anteriores = await urlsDeJornada(tx, codigos);
    for (const { id } of filas) {
      const url = escudosPorEquipo.get(id)!;
      await tx
        .update(equipos)
        .set({ escudoJornadaUrl: url })
        .where(
          and(
            eq(equipos.id, id),
            or(isNull(equipos.escudoJornadaUrl), ne(equipos.escudoJornadaUrl, url)),
          ),
        );
    }
    for (const [codigo, url] of await urlsDeJornada(tx, codigos)) {
      if (!url) continue;
      const [fila] = await tx.select().from(escudos).where(eq(escudos.clubCodigo, codigo));
      if (!fila) continue;
      const generico = esGenerico(fila.descripcion);
      const asignado = fila.estado === "aceptado" && generico ? fila.propuesto : null;
      const nueva = anteriores.get(codigo) !== url;
      const errorSinOriginal = fila.estado === "error" && fila.error === SIN_ORIGINAL;
      if (asignado) {
        if (fila.originalUrl === url || (!nueva && fila.error)) continue;
      } else if (
        fila.original ||
        (!(generico && fila.estado === "propuesto") &&
          !(nueva && (errorSinOriginal || (generico && fila.estado === "rechazado"))))
      )
        continue;
      await tx
        .update(escudos)
        .set({
          estado: "pendiente",
          original: null,
          originalUrl: null,
          propuesto: asignado,
          descripcion: asignado
            ? GENERICO
            : fila.descripcion === HERMANO_RECHAZADO
              ? HERMANO_RECHAZADO
              : null,
          intentos: 0,
          error: SIN_ORIGINAL,
        })
        .where(
          and(
            eq(escudos.clubCodigo, codigo),
            asignado
              ? exists(
                  tx
                    .select({ id: equipos.id })
                    .from(equipos)
                    .where(and(eq(equipos.clubCodigo, codigo), rivalConEscudo(asignado))),
                )
              : faltanEscudos(tx),
          ),
        );
    }
  });
}

async function resolverEscudosHermanos(db: Db) {
  const urls = await urlsDeJornada(db);
  const filas = await db
    .select({
      id: equipos.id,
      codigo: equipos.clubCodigo,
      nombre: equipos.nombre,
      escudo: equipos.escudo,
      escudo3d: equipos.escudo3d,
      propio: equipos.esPropio,
      nombreClub: clubes.nombre,
      localidad: clubes.localidad,
      direccion: clubes.direccion,
      fundacion: clubes.fechaFundacion,
      estado: escudos.estado,
      descripcion: escudos.descripcion,
    })
    .from(equipos)
    .leftJoin(clubes, eq(clubes.codigo, equipos.clubCodigo))
    .leftJoin(escudos, eq(escudos.clubCodigo, equipos.clubCodigo))
    .orderBy(asc(equipos.nombre), asc(equipos.id));
  const conNombre = filas.map((fila) => ({
    ...fila,
    claves: [fila.nombreClub, fila.nombre]
      .flatMap((nombre) => (nombre ? [nombreParaEscudo(nombre)] : []))
      .filter(Boolean),
  }));
  const donantes = conNombre.filter((fila) => fila.escudo);
  const propuestos = new Set<string>();
  for (const fila of conNombre) {
    if (!fila.codigo || fila.escudo || fila.propio) continue;
    if (fila.estado === "rechazado") continue;
    const mismoClub = donantes.find((d) => d.codigo === fila.codigo);
    const puedeProponer = !fila.estado || fila.estado === "pendiente" || fila.estado === "error";
    // La cola conserva las decisiones explícitas. Un equipo nuevo del mismo club sí hereda su imagen.
    if (
      !mismoClub &&
      (!puedeProponer ||
        urls.get(fila.codigo) ||
        fila.descripcion === HERMANO_RECHAZADO ||
        propuestos.has(fila.codigo))
    )
      continue;
    const exactos = donantes.filter((d) => d.claves.some((clave) => fila.claves.includes(clave)));
    const exacto = new Set(exactos.map((d) => d.escudo)).size === 1 ? exactos[0] : undefined;
    const seguro = mismoClub ?? exacto;
    if (seguro) {
      await db
        .update(equipos)
        .set({ escudo: seguro.escudo, escudo3d: seguro.escudo3d })
        .where(and(eq(equipos.id, fila.id), eq(equipos.clubCodigo, fila.codigo), rivalSinEscudo));
      continue;
    }
    const candidato =
      exactos[0] ??
      donantes.find(
        (d) =>
          fila.localidad &&
          d.localidad === fila.localidad &&
          ((fila.direccion && d.direccion === fila.direccion) ||
            (fila.fundacion && d.fundacion === fila.fundacion)),
      ) ??
      donantes.find((d) =>
        d.claves.some((clave) => fila.claves.some((otra) => parecidoParaEscudo(clave, otra))),
      );
    if (!candidato) continue;
    const propuesta = {
      estado: "propuesto" as const,
      propuesto: candidato.escudo,
      descripcion: HERMANO + candidato.nombre,
    };
    await db
      .insert(escudos)
      .values({ clubCodigo: fila.codigo, ...propuesta })
      .onConflictDoUpdate({
        target: escudos.clubCodigo,
        set: propuesta,
        setWhere: and(
          inArray(escudos.estado, ["pendiente", "error"]),
          or(isNull(escudos.descripcion), ne(escudos.descripcion, HERMANO_RECHAZADO)),
        ),
      });
    propuestos.add(fila.codigo);
  }
}

export async function clubesSinOriginal(db: Db) {
  const filas = await db
    .selectDistinct({ codigo: equipos.clubCodigo })
    .from(equipos)
    .leftJoin(escudos, eq(escudos.clubCodigo, equipos.clubCodigo))
    .where(
      and(
        or(
          rivalSinEscudo,
          and(
            eq(equipos.esPropio, false),
            eq(escudos.descripcion, GENERICO),
            eq(equipos.escudo, escudos.propuesto),
          ),
        ),
        isNotNull(equipos.clubCodigo),
        or(
          isNull(escudos.clubCodigo),
          and(eq(escudos.estado, "pendiente"), isNull(escudos.original)),
        ),
      ),
    )
    .orderBy(asc(equipos.clubCodigo))
    .limit(2);
  return filas.map(({ codigo }) => codigo!);
}

function rutaMedia(clave: string, raiz: string) {
  const ruta = resolverRutaMedia(clave.split("/"), raiz);
  if (!ruta) throw new Error("La clave del escudo no es válida.");
  return ruta;
}

async function hermanoPorImagen(
  db: Db,
  codigo: string,
  direccion: string,
  bytes: Buffer,
  raiz: string,
) {
  const donantes = await db
    .select({
      nombre: equipos.nombre,
      escudo: equipos.escudo,
      original: escudos.original,
      url: escudos.originalUrl,
      descripcion: escudos.descripcion,
    })
    .from(equipos)
    .leftJoin(
      escudos,
      and(eq(escudos.clubCodigo, equipos.clubCodigo), eq(escudos.estado, "aceptado")),
    )
    .where(and(isNotNull(equipos.escudo), ne(equipos.clubCodigo, codigo)))
    .orderBy(asc(equipos.nombre), asc(equipos.id));
  const fichero = new URL(direccion).pathname;
  const coincidencias = new Map<string, { nombre: string; original: string }>();
  for (const donante of donantes) {
    if (!donante.escudo || esGenerico(donante.descripcion) || coincidencias.has(donante.escudo))
      continue;
    const mismoFichero = donante.url && URL.parse(donante.url)?.pathname === fichero;
    for (const clave of new Set([donante.original, donante.escudo])) {
      if (!clave) continue;
      const local = await Promise.resolve()
        .then(() => readFile(rutaMedia(clave, raiz)))
        .catch(() => null);
      if (local && (local.equals(bytes) || (mismoFichero && clave === donante.original))) {
        coincidencias.set(donante.escudo, { nombre: donante.nombre, original: clave });
        break;
      }
    }
  }
  const [coincidencia] = coincidencias;
  return coincidencias.size === 1 && coincidencia
    ? { propuesto: coincidencia[0], ...coincidencia[1] }
    : null;
}

const mensaje = (error: unknown, defecto: string) =>
  error instanceof Error && !("code" in error) ? error.message : defecto;

export async function descargarEscudos(
  db: Db,
  d: DescargadorEscudos,
  codTemporada: string,
  raiz = DIR_MEDIA,
  maximo = 2,
) {
  await exigirSesion();
  return conCandadoRfgf(
    "traer escudos",
    null,
    () => descargarEscudosSinCandado(db, d, codTemporada, raiz, maximo),
    (aviso) => aviso,
  );
}

async function descargarEscudosSinCandado(
  db: Db,
  d: DescargadorEscudos,
  codTemporada: string,
  raiz: string,
  maximo: number,
) {
  await resolverEscudosHermanos(db);
  await cerrarSustitucionesSinGenerico(db);
  const pendientes = (await clubesSinOriginal(db)).slice(0, maximo);
  const urls = await urlsDeJornada(db, pendientes);
  for (const clubCodigo of pendientes) {
    const jornada = urls.get(clubCodigo);
    const [fuente] = await db.select().from(escudos).where(eq(escudos.clubCodigo, clubCodigo));
    const asignado = fuente ? genericoEnSustitucion(fuente) : null;
    const url = new URL(PAGINA);
    url.search = new URLSearchParams({
      cod_primaria: "1000123",
      codclub: clubCodigo,
      codtemporada: codTemporada,
    }).toString();
    let original: string | null = null;
    let originalUrl: string | null = null;
    let archivoNuevo: string | null = null;
    let propuesta: { propuesto: string; nombre: string } | null = null;
    let error: string | null = null;
    try {
      const [ficha] =
        asignado || (fuente?.error === SIN_ORIGINAL && jornada)
          ? []
          : direccionesEscudo(await d.html(url.href));
      const direccion = ficha ?? jornada ?? (await urlsDeJornada(db, [clubCodigo])).get(clubCodigo);
      if (!direccion) throw new Error(SIN_ORIGINAL);
      const bytes = await d.imagen(direccion);
      // Algunos clubes suben escudos grandes (más de 1 MP): se aceptan hasta 4096 × 4096.
      const { format } = await sharp(bytes, { limitInputPixels: 4096 * 4096 }).metadata();
      if (!format || !["jpeg", "png", "webp", "gif", "avif"].includes(format)) {
        throw new Error("Formato de escudo federativo no admitido.");
      }
      const hermano =
        !asignado && !ficha && fuente?.descripcion !== HERMANO_RECHAZADO
          ? await hermanoPorImagen(db, clubCodigo, direccion, Buffer.from(bytes), raiz)
          : null;
      if (hermano) {
        original = hermano.original;
        propuesta = hermano;
      } else {
        archivoNuevo = `${CARPETA_ORIGINALES}/${randomUUID()}.${format === "jpeg" ? "jpg" : format}`;
        await mkdir(path.join(raiz, CARPETA_ORIGINALES), { recursive: true });
        await writeFile(rutaMedia(archivoNuevo, raiz), bytes);
        original = archivoNuevo;
      }
      originalUrl = direccion;
    } catch (causa) {
      if (causa instanceof PausaFederacion) throw causa;
      error = mensaje(causa, "No se pudo descargar o guardar el escudo de la federación.");
    }
    let registrado = false;
    try {
      const estado: Escudo["estado"] = error
        ? asignado
          ? "aceptado"
          : "error"
        : propuesta || asignado
          ? "propuesto"
          : "pendiente";
      const cambios = {
        original,
        originalUrl,
        error,
        estado,
        ...(propuesta && {
          propuesto: propuesta.propuesto,
          descripcion: HERMANO + propuesta.nombre,
        }),
      };
      registrado = await db.transaction(async (tx) => {
        if (fuente && asignado && (await cerrarSustitucionSinGenerico(tx, fuente))) return false;
        // Una jornada puede aportar un original mientras se consulta la ficha.
        if (error === SIN_ORIGINAL && (await urlsDeJornada(tx, [clubCodigo])).get(clubCodigo))
          return false;
        const [rival] = await tx
          .select({ id: equipos.id })
          .from(equipos)
          .where(
            and(
              eq(equipos.clubCodigo, clubCodigo),
              asignado ? or(rivalSinEscudo, rivalConEscudo(asignado)) : rivalSinEscudo,
            ),
          )
          .limit(1);
        if (!rival) return false;
        const [fila] = await tx
          .insert(escudos)
          .values({ clubCodigo, ...cambios })
          .onConflictDoUpdate({
            target: escudos.clubCodigo,
            set: cambios,
            setWhere: and(
              eq(escudos.estado, "pendiente"),
              isNull(escudos.original),
              fuente ? mismaVersion(fuente) : undefined,
            ),
          })
          .returning({ codigo: escudos.clubCodigo });
        return Boolean(fila);
      });
    } finally {
      if (archivoNuevo && (!registrado || !original))
        await rm(rutaMedia(archivoNuevo, raiz), { force: true });
    }
  }
  return pendientes.length;
}

function procesoVivo(pid: number | null) {
  if (!pid || pid < 1) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ESRCH";
  }
}

export async function recuperarEscudosHuerfanos(db: Db) {
  const filas = await db.select().from(escudos).where(eq(escudos.estado, "generando"));
  for (const fila of filas) {
    // El programador entra aquí entre pasadas, cuando ya terminó su propio generador.
    if (fila.generadorPid !== process.pid && procesoVivo(fila.generadorPid)) continue;
    await db
      .update(escudos)
      .set({ estado: fila.error === SIN_ORIGINAL ? "error" : "pendiente", generadorPid: null })
      .where(and(mismaVersion(fila), eq(escudos.estado, "generando")));
  }
}

/** Con la cuota de ChatGPT agotada no se lanza Codex hasta esta hora (ms). */
declare global {
  var santisoPausaCodexHasta: number | undefined;
}
export function pausaCodexHasta() {
  const pausaHasta = globalThis.santisoPausaCodexHasta ?? 0;
  return pausaHasta > Date.now() ? new Date(pausaHasta).toISOString() : null;
}
export const reiniciarPausaEscudos = () => {
  globalThis.santisoPausaCodexHasta = undefined;
};

export async function generarSiguienteEscudo(
  db: Db,
  generador: GeneradorEscudos | null,
  raiz = DIR_MEDIA,
  ahora = Date.now(),
) {
  await resolverEscudosHermanos(db);
  const puedeUsarIa = generador && ahora >= (globalThis.santisoPausaCodexHasta ?? 0);
  const activo = alias(escudos, "escudo_activo");
  const candidato = db
    .select({ codigo: escudos.clubCodigo })
    .from(escudos)
    .where(
      and(
        or(
          and(eq(escudos.estado, "error"), ausenciaConfirmada),
          puedeUsarIa
            ? and(eq(escudos.estado, "pendiente"), isNotNull(escudos.original))
            : undefined,
        ),
        faltanEscudos(db),
      ),
    )
    .orderBy(asc(escudos.actualizadoEn), asc(escudos.clubCodigo))
    .limit(1);
  // La reserva y la comprobación del candado ocurren en una sola escritura, incluso entre procesos.
  const [fila] = await db
    .update(escudos)
    .set({ estado: "generando", generadorPid: process.pid })
    .where(
      and(
        inArray(escudos.clubCodigo, candidato),
        notExists(
          db
            .select({ codigo: activo.clubCodigo })
            .from(activo)
            .where(eq(activo.estado, "generando")),
        ),
      ),
    )
    .returning();
  if (!fila) return;

  let propuesto: string | null = null;
  let descripcion: string | null = null;
  let error: string | null = null;
  let limite = false;
  try {
    const [club] = await db
      .select({ nombre: clubes.nombre, camiseta: clubes.camiseta })
      .from(clubes)
      .where(eq(clubes.codigo, fila.clubCodigo));
    if (!club) throw new Error("El club ya no figura en la federación.");
    if (fila.original && generador) {
      const generado = await generador.generar(rutaMedia(fila.original, raiz), {
        club: club.nombre,
        nota: fila.nota,
      });
      const limpia = await prepararEscudoGenerado(generado.imagen);
      propuesto = await guardarImagen(limpia, "escudos", raiz);
      descripcion = generado.descripcion;
    } else {
      const [equipo] = await db
        .select({ color: equipos.color, color2: equipos.color2 })
        .from(equipos)
        .where(
          and(
            eq(equipos.clubCodigo, fila.clubCodigo),
            eq(equipos.esPropio, false),
            isNotNull(equipos.color),
          ),
        )
        .orderBy(asc(equipos.colorFederacion), asc(equipos.nombre), asc(equipos.id))
        .limit(1);
      const imagen = await dibujarEscudoGenerico({
        color: equipo?.color ?? null,
        color2: equipo?.color2 ?? null,
        ...club,
      });
      propuesto = await guardarImagen(imagen, "escudos", raiz);
      descripcion = GENERICO;
    }
  } catch (causa) {
    error = mensaje(causa, "No se pudo generar o guardar el escudo.");
    // Cuota agotada: no es culpa del escudo, no cuenta como intento y se espera a que vuelva.
    if (causa instanceof LimiteCodex) {
      limite = true;
      globalThis.santisoPausaCodexHasta = causa.hasta.getTime();
    }
  }
  const intentos = Math.min(3, fila.intentos + Number(error !== null && !limite));
  let guardado = false;
  try {
    const [actualizada] = await db
      .update(escudos)
      .set({
        estado: error ? (!fila.original || intentos >= 3 ? "error" : "pendiente") : "propuesto",
        generadorPid: null,
        propuesto,
        descripcion: descripcion ?? fila.descripcion,
        intentos,
        error,
      })
      .where(and(mismaVersion(fila), eq(escudos.estado, "generando")))
      .returning();
    guardado = Boolean(actualizada);
  } finally {
    if (!guardado && propuesto) await rm(rutaMedia(propuesto, raiz), { force: true });
  }
  return true;
}

const mismaVersion = (fila: Pick<Escudo, "clubCodigo" | "actualizadoEn">) =>
  and(eq(escudos.clubCodigo, fila.clubCodigo), eq(escudos.actualizadoEn, fila.actualizadoEn));

export interface EscudoParaRevisar {
  clubCodigo: string;
  club: string;
  equipos: { id: string; nombre: string; categoria: string }[];
  generico: boolean;
  sustituyeGenerico: boolean;
  hermano: string | null;
  sinOriginal: boolean;
  original: string | null;
  propuesto: string | null;
  estado: Escudo["estado"];
  intentos: number;
  nota: string | null;
  error: string | null;
  actualizadoEn: string;
}

function escudoVisible(db: Db) {
  const sustituyeGenerico = and(
    sql`case when json_valid(${escudos.descripcion}) then json_extract(${escudos.descripcion}, '$.tipo') = 'generico' else 0 end`,
    ne(escudos.propuesto, ""),
    or(eq(escudos.estado, "pendiente"), and(eq(escudos.estado, "propuesto"), ne(escudos.original, ""))),
  );
  return and(
    or(
      inArray(escudos.estado, ["aceptado", "rechazado"]),
      faltanEscudos(db),
      and(
        eq(escudos.descripcion, GENERICO),
        isNotNull(escudos.propuesto),
        or(eq(escudos.estado, "pendiente"), isNotNull(escudos.original)),
      ),
    ),
    or(sql`not coalesce((${sustituyeGenerico}), 0)`, exists(equiposConGenerico(db))),
  );
}

export async function contarEscudosPropuestos(db: Db): Promise<number> {
  const [fila] = await db
    .select({ total: count() })
    .from(escudos)
    .innerJoin(clubes, eq(clubes.codigo, escudos.clubCodigo))
    .where(and(
      eq(escudos.estado, "propuesto"),
      escudoVisible(db),
      exists(db.select({ id: equipos.id }).from(equipos)
        .where(and(eq(equipos.clubCodigo, escudos.clubCodigo), eq(equipos.esPropio, false)))),
    ));
  return fila!.total;
}

export async function escudosParaRevisar(db: Db): Promise<EscudoParaRevisar[]> {
  await cerrarSustitucionesSinGenerico(db);
  const filas = await db
    .select({
      codigo: escudos.clubCodigo,
      club: clubes.nombre,
      equipoId: equipos.id,
      equipo: equipos.nombre,
      categoria: equipos.categoria,
      original: escudos.original,
      propuesto: escudos.propuesto,
      estado: escudos.estado,
      intentos: escudos.intentos,
      nota: escudos.nota,
      descripcion: escudos.descripcion,
      error: escudos.error,
      actualizadoEn: escudos.actualizadoEn,
    })
    .from(escudos)
    .innerJoin(clubes, eq(clubes.codigo, escudos.clubCodigo))
    .innerJoin(equipos, eq(equipos.clubCodigo, escudos.clubCodigo))
    .where(and(eq(equipos.esPropio, false), escudoVisible(db)))
    .orderBy(asc(clubes.nombre), asc(equipos.nombre), asc(equipos.categoria));
  const fichas = new Map<string, EscudoParaRevisar>();
  for (const { codigo, equipoId, equipo, categoria, descripcion, ...fila } of filas) {
    const sustituyeGenerico = Boolean(genericoEnSustitucion({ ...fila, descripcion }));
    let ficha = fichas.get(codigo);
    if (!ficha) {
      ficha = {
        ...fila,
        clubCodigo: codigo,
        equipos: [],
        generico: esGenerico(descripcion),
        sustituyeGenerico,
        hermano: descripcion?.startsWith(HERMANO) ? descripcion.slice(HERMANO.length) : null,
        sinOriginal: !fila.original && fila.error === SIN_ORIGINAL,
      };
      fichas.set(codigo, ficha);
    }
    ficha.equipos.push({ id: equipoId, nombre: equipo, categoria });
  }
  return [...fichas.values()];
}

export type DecisionEscudo = "aceptar" | "federacion" | "repetir" | "descartar";
const cambio = () => fallo("El escudo ha cambiado. Actualiza la lista y vuelve a intentarlo.");

export async function revisarEscudo(
  db: Db,
  version: Pick<Escudo, "clubCodigo" | "actualizadoEn">,
  decision: DecisionEscudo,
  nota: string | null,
  raiz = DIR_MEDIA,
) {
  const [fila] = await db
    .select()
    .from(escudos)
    .where(
      and(
        mismaVersion(version),
        inArray(
          escudos.estado,
          decision === "repetir" ? [...estadosVisibles, "rechazado"] : estadosVisibles,
        ),
      ),
    );
  if (!fila || fila.estado === "generando") return cambio();
  const vigente = and(mismaVersion(fila), eq(escudos.estado, fila.estado));
  const genericoAsignado = genericoEnSustitucion(fila);
  if (genericoAsignado) {
    if (await cerrarSustitucionSinGenerico(db, fila)) return exito(null);
    if (!fila.original || decision === "aceptar" || decision === "repetir") return cambio();
    if (decision === "descartar") {
      const [actualizada] = await db
        .update(escudos)
        .set({ estado: "aceptado", error: null })
        .where(vigente)
        .returning();
      return actualizada ? exito(null) : cambio();
    }
  }
  if (decision === "repetir" || decision === "descartar") {
    const rechazaHermano = fila.descripcion?.startsWith(HERMANO);
    const sinOriginal = fila.error === SIN_ORIGINAL;
    const [actualizada] = await db
      .update(escudos)
      .set(
        decision === "descartar" && !rechazaHermano
          ? { estado: "rechazado" }
          : {
              estado: rechazaHermano && sinOriginal ? "error" : "pendiente",
              intentos: 0,
              nota,
              error: rechazaHermano && sinOriginal ? SIN_ORIGINAL : null,
              propuesto: null,
              descripcion: rechazaHermano
                ? HERMANO_RECHAZADO
                : fila.descripcion === HERMANO_RECHAZADO
                  ? HERMANO_RECHAZADO
                  : null,
            },
      )
      .where(vigente)
      .returning();
    return actualizada ? exito(null) : cambio();
  }

  let clave = fila.estado === "propuesto" ? fila.propuesto : null;
  const usarOriginal = decision === "federacion";
  if (usarOriginal && fila.original) {
    clave = await guardarImagen(await readFile(rutaMedia(fila.original, raiz)), "escudos", raiz);
  } else if (usarOriginal) {
    return fallo("El club todavía no tiene escudo de la federación.");
  }
  if (!clave) return cambio();
  const asignada = clave;
  const destinatarios = and(
    eq(equipos.clubCodigo, fila.clubCodigo),
    genericoAsignado ? or(rivalSinEscudo, rivalConEscudo(genericoAsignado)) : rivalSinEscudo,
  );
  let guardado = false;
  try {
    const resultado = await db.transaction(async (tx) => {
      const [actualizada] = await tx
        .update(escudos)
        .set({
          estado: "aceptado",
          error: null,
          ...(genericoAsignado && { propuesto: null, descripcion: null }),
        })
        .where(
          and(
            vigente,
            genericoAsignado ? exists(equiposConGenerico(tx)) : undefined,
          ),
        )
        .returning();
      if (!actualizada) {
        if (genericoAsignado && (await cerrarSustitucionSinGenerico(tx, fila))) return null;
        return cambio();
      }
      await tx
        .update(equipos)
        .set({
          escudo: asignada,
          escudo3d:
            !usarOriginal && fila.descripcion?.startsWith(HERMANO)
              ? Boolean(
                  (
                    await tx
                      .select({ escudo3d: equipos.escudo3d })
                      .from(equipos)
                      .where(eq(equipos.escudo, asignada))
                      .limit(1)
                  )[0]?.escudo3d,
                )
              : false,
        })
        .where(destinatarios);
      return exito(null);
    });
    if (!resultado) return exito(null);
    guardado = resultado.ok;
    return resultado;
  } finally {
    if (usarOriginal && !guardado) await rm(rutaMedia(asignada, raiz), { force: true });
  }
}
