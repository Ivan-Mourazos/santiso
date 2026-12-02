"use server";

/**
 * Libreta del partido en directo: apuntes personales del delegado para cerrar el acta con el
 * árbitro. Nunca escribe en el acta (`partido_eventos`), ni en participaciones ni en el partido.
 */
import { schema, type Db } from "@santiso/db";
import {
  DURACION_PARTE_MAX,
  DURACION_PARTE_MIN,
  ESTADOS_RELOJ,
  LADOS_EVENTO,
  MINUTO_MAXIMO,
  TIPOS_DIRECTO,
} from "@santiso/domain";
import { aliasedTable, and, asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { createHmac, randomBytes } from "node:crypto";
import { isDeepStrictEqual as igual } from "node:util";
import { cambioInvalido } from "@/lib/directo/duplicados";
import { ejecutarPaso, revisionSiguiente, RELOJ_INICIAL } from "@/lib/directo/reloj";
import type { OperacionDirecto, PantallaDirecto } from "@/lib/directo/tipos";
import { capturar, fallo, validar, type Resultado } from "@/lib/resultado";
import { listarJugadores } from "@/lib/server/consultas/jugadores";
import { obtenerDb } from "@/lib/server/db";

/** Las notas libres son más largas que el comentario de un gol o una tarjeta. */
const NOTA_MAXIMA = 500;
const entero = (min: number, max: number) => z.number().int().min(min).max(max);
const dorsal = entero(0, 999).nullable();

const esquemaEvento = z.object({
  id: z.string().min(1).max(64),
  tipo: z.enum(TIPOS_DIRECTO),
  lado: z.enum(LADOS_EVENTO),
  propia: z.boolean(),
  parte: z.union([z.literal(1), z.literal(2)]),
  minuto: entero(0, MINUTO_MAXIMO).nullable(),
  jugadorId: z.string().min(1).nullable(),
  jugadorSaleId: z.string().min(1).nullable(),
  dorsal,
  dorsalSale: dorsal,
  nota: z.string().max(NOTA_MAXIMA),
});

const esquemaReloj = z.object({
  revision: z.iso.datetime().optional(),
  duracionParte: entero(DURACION_PARTE_MIN, DURACION_PARTE_MAX),
  estado: z.enum(ESTADOS_RELOJ),
  inicioParte: z.number().int().nonnegative().nullable(),
  pausadoMs: z.number().int().nonnegative(),
  pausaDesde: z.number().int().nonnegative().nullable(),
});

const paso = z.object({
  accion: z.enum(["empezar", "descanso", "segunda", "final", "pausa", "seguir", "ajustar"]),
  instante: z.number().int().nonnegative(),
  minutos: entero(1, MINUTO_MAXIMO).optional(),
});
const comando = z.union([
  paso,
  z.object({
    accion: z.literal("deshacer"),
    anterior: esquemaReloj,
    paso,
    firma: z.string(),
    instante: z.number().int().nonnegative(),
  }),
]);

// Una confirmación solo sirve para este partido y esta revisión. Tras reiniciar Studio caduca.
const secreto = randomBytes(32);
// Permite recuperar la confirmación perdida mientras siga siendo el mismo paso.
const ultimoRecibo = new Map<string, string>();
function firmar(partidoId: string, anterior: unknown, siguiente: unknown, accion: unknown) {
  return createHmac("sha256", secreto)
    .update(JSON.stringify([partidoId, anterior, siguiente, accion]))
    .digest("hex");
}

const esquemaOperaciones = z
  .array(
    z.discriminatedUnion("op", [
      z.object({
        op: z.literal("guardar"),
        evento: esquemaEvento.refine((e) => !cambioInvalido(e)),
        base: esquemaEvento.nullable().optional(),
      }),
      z.object({ op: z.literal("borrar"), id: z.string().min(1), base: esquemaEvento.optional() }),
      z.object({
        op: z.literal("reloj"),
        reloj: esquemaReloj,
        base: esquemaReloj.optional(),
        comando: comando.optional(),
      }),
    ]),
  )
  .max(500);

/** Todo lo que pinta la pantalla de directo de un partido. */
export async function cargarDirecto(partidoId: string): Promise<Resultado<PantallaDirecto>> {
  const resultado = await capturar("No se pudo abrir el directo.", async () => {
    const { db } = await obtenerDb();
    const partido = await leerPartido(db, partidoId);
    if (!esPartidoPropioSenior(partido)) return permiso(partido);

    // Convocados si hay convocatoria; si no, la plantilla de la categoría esa temporada.
    const plantilla = await listarJugadores(partido.categoria, partido.temporadaId);
    const convocados = new Set(
      (
        await db
          .select({ id: schema.partidoConvocados.jugadorId })
          .from(schema.partidoConvocados)
          .where(eq(schema.partidoConvocados.partidoId, partidoId))
      ).map((f) => f.id),
    );
    const jugadores = plantilla
      .filter((j) => convocados.size === 0 || convocados.has(j.id))
      .map((j) => ({ id: j.id, nombre: j.apodo || j.nombre, dorsal: j.dorsal }));

    const datos: PantallaDirecto = {
      partido: {
        id: partido.id,
        categoria: partido.categoria,
        local: partido.local ?? "Local",
        visitante: partido.visitante ?? "Visitante",
        somosLocal: partido.localPropio === true,
      },
      ...(await leerEstado(db, partidoId)),
      jugadores,
    };
    return datos;
  });
  if (!resultado.ok) return resultado;
  return typeof resultado.datos === "string"
    ? fallo(resultado.datos)
    : { ok: true, datos: resultado.datos };
}

async function leerPartido(db: Pick<Db, "select">, partidoId: string) {
  const local = aliasedTable(schema.equipos, "local");
  const visitante = aliasedTable(schema.equipos, "visitante");
  const [partido] = await db
    .select({
      id: schema.partidos.id,
      categoria: schema.competiciones.categoria,
      temporadaId: schema.competiciones.temporadaId,
      local: local.nombre,
      visitante: visitante.nombre,
      localPropio: local.esPropio,
      visitantePropio: visitante.esPropio,
    })
    .from(schema.partidos)
    .innerJoin(schema.jornadas, eq(schema.jornadas.id, schema.partidos.jornadaId))
    .innerJoin(schema.competiciones, eq(schema.competiciones.id, schema.jornadas.competicionId))
    .leftJoin(local, eq(local.id, schema.partidos.equipoLocalId))
    .leftJoin(visitante, eq(visitante.id, schema.partidos.equipoVisitanteId))
    .where(eq(schema.partidos.id, partidoId));
  return partido;
}
type Partido = Awaited<ReturnType<typeof leerPartido>>;
function esPartidoPropioSenior(p: Partido): p is NonNullable<Partido> & { categoria: "Senior" } {
  return p?.categoria === "Senior" && !!(p.localPropio || p.visitantePropio);
}
function permiso(p: Awaited<ReturnType<typeof leerPartido>>) {
  return !p
    ? "Ese partido ya no existe."
    : p.categoria !== "Senior"
      ? "Veteranos es solo de consulta."
      : "La libreta es solo para partidos propios del Senior.";
}
async function leerEstado(db: Pick<Db, "select">, partidoId: string) {
  const [fila] = await db
    .select()
    .from(schema.partidoDirecto)
    .where(eq(schema.partidoDirecto.partidoId, partidoId));
  const filas = await db
    .select()
    .from(schema.partidoDirectoEventos)
    .where(eq(schema.partidoDirectoEventos.partidoId, partidoId))
    .orderBy(
      asc(schema.partidoDirectoEventos.parte),
      asc(schema.partidoDirectoEventos.minuto),
      asc(schema.partidoDirectoEventos.creadoEn),
    );
  return {
    reloj: fila ? esquemaReloj.parse({ ...fila, revision: fila.actualizadoEn }) : RELOJ_INICIAL,
    eventos: filas.map((f) => esquemaEvento.parse(f)),
  };
}
export async function refrescarDirecto(partidoId: string) {
  const resultado = await capturar("No se pudo actualizar la libreta.", async () => {
    const { db } = await obtenerDb();
    const partido = await leerPartido(db, partidoId);
    if (!esPartidoPropioSenior(partido)) return permiso(partido);
    return leerEstado(db, partidoId);
  });
  if (!resultado.ok) return resultado;
  return typeof resultado.datos === "string"
    ? fallo(resultado.datos)
    : { ok: true as const, datos: resultado.datos };
}

/**
 * Aplica el prefijo conciliable y devuelve el estado leído dentro de la misma transacción.
 */
export async function aplicarDirecto(partidoId: string, operaciones: OperacionDirecto[]) {
  const entrada = validar(esquemaOperaciones, operaciones);
  if (!entrada.ok) return fallo("Hay un apunte que no es válido.");
  const ops = entrada.datos;

  const { db } = await obtenerDb();
  const resultado = await capturar("No se pudieron guardar los apuntes.", () =>
    db.transaction(async (tx) => {
      const partido = await leerPartido(tx, partidoId);
      if (!esPartidoPropioSenior(partido)) return permiso(partido);
      const ids = ops.flatMap((o) =>
        o.op === "guardar" ? [o.evento.id] : o.op === "borrar" ? [o.id] : [],
      );
      if (
        ids.length &&
        (
          await tx
            .select({ partidoId: schema.partidoDirectoEventos.partidoId })
            .from(schema.partidoDirectoEventos)
            .where(inArray(schema.partidoDirectoEventos.id, ids))
        ).some((f) => f.partidoId !== partidoId)
      )
        return "Hay un apunte que es de otro partido.";
      // Un jugador borrado mientras el apunte esperaba en el móvil no puede atascar toda la cola:
      // se guarda sin jugador y conserva su dorsal.
      const referidos = [
        ...new Set(
          ops.flatMap((o) =>
            o.op === "guardar"
              ? [o.evento.jugadorId, o.evento.jugadorSaleId].filter((x): x is string => !!x)
              : [],
          ),
        ),
      ];
      const conocidos = new Set(
        referidos.length === 0
          ? []
          : (
              await tx
                .select({ id: schema.jugadores.id })
                .from(schema.jugadores)
                .where(inArray(schema.jugadores.id, referidos))
            ).map((f) => f.id),
      );
      const existe = (id: string | null) => (id && conocidos.has(id) ? id : null);

      const estado = await leerEstado(tx, partidoId);
      let aplicadas = 0;
      let firma: string | null = null;
      for (const o of ops) {
        if (o.base === undefined) break;
        if (o.op === "reloj") {
          const c = o.comando;
          if (!c) break;
          const siguiente =
            c.accion === "deshacer"
              ? c.firma === firmar(partidoId, c.anterior, o.base, c.paso) && {
                  ...c.anterior,
                  revision: revisionSiguiente(o.base, c.instante),
                }
              : ejecutarPaso(o.base, c);
          if (!igual(siguiente, o.reloj)) break;
          if (!igual(estado.reloj, o.reloj)) {
            if (!igual(estado.reloj, o.base)) break;
            const { revision: actualizadoEn, ...campos } = o.reloj;
            const valores = { ...campos, actualizadoEn };
            await tx
              .insert(schema.partidoDirecto)
              .values({ partidoId, ...valores })
              .onConflictDoUpdate({ target: schema.partidoDirecto.partidoId, set: valores });
            estado.reloj = o.reloj;
            if (c.accion !== "deshacer") {
              firma = firmar(partidoId, o.base, o.reloj, c);
              ultimoRecibo.set(partidoId, firma);
            }
          } else if (c.accion !== "deshacer") {
            const recibo = firmar(partidoId, o.base, o.reloj, c);
            if (ultimoRecibo.get(partidoId) === recibo) firma = recibo;
          }
        } else {
          const id = o.op === "guardar" ? o.evento.id : o.id;
          const actual = estado.eventos.find((e) => e.id === id) ?? null;
          const destino =
            o.op === "guardar"
              ? {
                  ...o.evento,
                  jugadorId: existe(o.evento.jugadorId),
                  jugadorSaleId: existe(o.evento.jugadorSaleId),
                }
              : null;
          if (!igual(actual, destino)) {
            if (!igual(actual, o.base)) break;
            const tabla = schema.partidoDirectoEventos;
            const filtro = and(eq(tabla.partidoId, partidoId), eq(tabla.id, id));
            if (!destino) await tx.delete(tabla).where(filtro);
            else if (actual) await tx.update(tabla).set(destino).where(filtro);
            else await tx.insert(tabla).values({ partidoId, ...destino });
            estado.eventos = estado.eventos.filter((e) => e.id !== id);
            if (destino) estado.eventos.push(destino);
          }
        }
        aplicadas++;
      }
      return { ...estado, aplicadas, firma };
    }),
  );
  if (!resultado.ok) return resultado;
  return typeof resultado.datos === "string"
    ? fallo(resultado.datos)
    : { ok: true as const, datos: resultado.datos };
}
