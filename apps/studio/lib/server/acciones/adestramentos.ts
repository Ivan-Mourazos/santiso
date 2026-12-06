"use server";
import { leerBajasDePlantilla } from "../consultas/bajas";
import { schema as s } from "@santiso/db";
import { asegurarConceptos } from "../conceptos-asistencia";
import { nuevaVersion } from "../version-vestuario";
import { and, asc, desc, inArray, or, sql, eq, isNull } from "drizzle-orm";
import {
  conceptoDe,
  cambioDe,
  type Marca,
  type MarcaPrevia,
  type PersonaLista,
} from "@/lib/adestramentos/modelo";
import { urlMedia } from "@/lib/media";
import { CATEGORIA_MULTAS, esDia, importeDeMulta, textoDeConcepto } from "@/lib/multas/modelo";
import { capturar, exito, fallo } from "@/lib/resultado";
import { obtenerDb } from "../db";
import { personas } from "../personas-multas";

const SOLO_SENIOR = "Adestramentos solo está disponible para el Senior.";
type Lectura = Pick<Awaited<ReturnType<typeof obtenerDb>>["db"], "select">;
type Asistencia = typeof s.asistencias.$inferSelect;
type Entrenamiento = typeof s.entrenamientos.$inferSelect;
type ReferenciaFuera = Pick<MarcaPrevia, "personaClave" | "estado" | "justificado" | "multaId">;
const claveDe = (a: Asistencia) => (a.jugadorId ? `jugador:${a.jugadorId}` : `staff:${a.staffId}`);
const claveFuera = (id: string) => `vestuario.asistencia_fuera.${id}`;

function filasAsistencia(db: Lectura) {
  return db
    .select({
      asistencia: s.asistencias,
      nombreJugador: s.jugadores.nombre,
      apodoJugador: s.jugadores.apodo,
      multaConcepto: s.multas.concepto,
      multaNota: s.multas.nota,
      nombreStaff: s.staff.nombre,
      pagadaEn: s.multas.pagadaEn,
      importeCentimos: s.multas.importeCentimos,
    })
    .from(s.asistencias)
    .innerJoin(s.entrenamientos, eq(s.entrenamientos.id, s.asistencias.entrenamientoId))
    .leftJoin(s.jugadores, eq(s.jugadores.id, s.asistencias.jugadorId))
    .leftJoin(s.staff, eq(s.staff.id, s.asistencias.staffId))
    .leftJoin(s.multas, eq(s.multas.id, s.asistencias.multaId));
}

type Fila = Awaited<ReturnType<typeof filasAsistencia>>[number];
const nombreDeFila = (fila: Fila) =>
  fila.apodoJugador?.trim() || fila.nombreJugador || fila.nombreStaff || claveDe(fila.asistencia);

async function referenciasFuera(db: Lectura, ids: string[]) {
  if (!ids.length) return [];
  const ajustes = await db
    .select()
    .from(s.ajustes)
    .where(inArray(s.ajustes.id, ids.map(claveFuera)));
  return ajustes.flatMap((ajuste) =>
    (ajuste.valor as ReferenciaFuera[]).map((ref) => ({
      ...ref,
      entrenamientoId: ajuste.id.slice(claveFuera("").length),
    })),
  );
}

async function leerMultas(db: Lectura, referencias: readonly { multaId: string | null }[]) {
  const ids = [...new Set(referencias.flatMap((a) => (a.multaId ? [a.multaId] : [])))];
  return new Map(
    (ids.length ? await db.select().from(s.multas).where(inArray(s.multas.id, ids)) : []).map(
      (m) => [m.id, m],
    ),
  );
}

async function previasFuera(db: Lectura, ids: string[]) {
  const referencias = await referenciasFuera(db, ids);
  const multas = await leerMultas(db, referencias);
  return referencias.map((ref) => {
    const multa = ref.multaId ? multas.get(ref.multaId) : undefined;
    return {
      ...ref,
      multaId: multa?.id ?? null,
      motivo: null,
      pagadaEn: multa?.pagadaEn ?? null,
      multaNota: multa?.nota ?? null,
    };
  });
}

async function activa(db: Lectura) {
  const [t] = await db.select().from(s.temporadas).where(eq(s.temporadas.activa, true));
  if (!t) throw new Error("No hay temporada activa.");
  return t;
}
export async function cargarAdestramentos(categoria: string) {
  if (categoria !== CATEGORIA_MULTAS) return fallo(SOLO_SENIOR);
  return capturar(
    "No se pudieron cargar los entrenamientos. Comprueba la temporada activa.",
    async () => {
      const { db } = await obtenerDb();
      return db.transaction(async (db) => {
        const vinculos = await asegurarConceptos(db);
        const temporada = await activa(db);
        const entrenamientos = await db
          .select()
          .from(s.entrenamientos)
          .where(
            and(
              eq(s.entrenamientos.temporadaId, temporada.id),
              eq(s.entrenamientos.categoria, categoria),
            ),
          )
          .orderBy(desc(s.entrenamientos.fecha));
        const marcas = await filasAsistencia(db).where(
          and(
            eq(s.entrenamientos.temporadaId, temporada.id),
            eq(s.entrenamientos.categoria, categoria),
          ),
        );
        const fichasJugadores = new Map(
          (
            await db
              .select({
                jugadorId: s.jugadoresTemporada.jugadorId,
                dorsal: s.jugadoresTemporada.dorsal,
                posicion: s.jugadoresTemporada.posicion,
                foto: s.jugadoresTemporada.foto,
              })
              .from(s.jugadoresTemporada)
              .where(
                and(
                  eq(s.jugadoresTemporada.temporadaId, temporada.id),
                  eq(s.jugadoresTemporada.categoria, categoria),
                ),
              )
          ).map((f) => [f.jugadorId, f]),
        );
        const fichasStaff = new Map<string, { foto: string | null; orden: number }>();
        for (const f of await db
          .select({
            staffId: s.staffTemporada.staffId,
            foto: s.staffTemporada.foto,
            orden: s.staffTemporada.orden,
          })
          .from(s.staffTemporada)
          .where(
            and(
              eq(s.staffTemporada.temporadaId, temporada.id),
              eq(s.staffTemporada.tipo, "tecnico"),
              or(eq(s.staffTemporada.categoria, categoria), isNull(s.staffTemporada.categoria)),
            ),
          )
          .orderBy(
            sql`${s.staffTemporada.categoria} is null`,
            asc(s.staffTemporada.orden),
            asc(s.staffTemporada.id),
          )) {
          if (!fichasStaff.has(f.staffId)) fichasStaff.set(f.staffId, f);
        }
        const base = await personas(db, temporada.id, categoria);
        const actuales = base.map((p) => p.clave);
        const lista: PersonaLista[] = base.map((p) => {
          if (p.tipo === "jugador") {
            const j = fichasJugadores.get(p.id);
            return {
              ...p,
              dorsal: j?.dorsal ?? null,
              posicion: j?.posicion ?? null,
              fotoUrl: j?.foto ? urlMedia(j.foto) : null,
              orden: null,
            };
          }
          const st = fichasStaff.get(p.id);
          return {
            ...p,
            dorsal: null,
            posicion: null,
            fotoUrl: st?.foto ? urlMedia(st.foto) : null,
            orden: st?.orden ?? null,
          };
        });
        const conocidas = new Set(actuales);
        for (const fila of marcas) {
          const a = fila.asistencia;
          const clave = claveDe(a);
          if (!conocidas.has(clave)) {
            conocidas.add(clave);
            lista.push({
              clave,
              id: (a.jugadorId ?? a.staffId)!,
              tipo: a.jugadorId ? "jugador" : "staff",
              nombre: nombreDeFila(fila),
              detalle: "Fuera de la plantilla actual",
              adestrador: !!a.staffId,
              dorsal: null,
              posicion: null,
              fotoUrl: null,
              orden: null,
            });
          }
        }
        const conceptos = await db
          .select()
          .from(s.multasConceptos)
          .where(eq(s.multasConceptos.grupo, "adestramento"));
        return {
          temporada,
          entrenamientos,
          marcas,
          bajas: await leerBajasDePlantilla(
            db,
            lista.filter((p) => p.tipo === "jugador").map((p) => p.id),
          ),
          previasFuera: await previasFuera(
            db,
            entrenamientos.map((e) => e.id),
          ),
          personas: lista,
          conceptos,
          actuales,
          vinculos,
        };
      });
    },
  );
}
export async function guardarAdestramento(entrada: {
  id?: string;
  actualizadoEn?: string;
  categoria: string;
  fecha: string;
  hora?: string;
  nota?: string;
  marcas: Marca[];
  fuera?: string[];
}) {
  const { categoria } = entrada;
  if (categoria !== CATEGORIA_MULTAS) return fallo(SOLO_SENIOR);
  if (!esDia(entrada.fecha) || (entrada.hora && !/^([01]\d|2[0-3]):[0-5]\d$/.test(entrada.hora)))
    return fallo("Fecha u hora no válida.");
  if (
    !Array.isArray(entrada.marcas) ||
    (entrada.fuera !== undefined &&
      (!Array.isArray(entrada.fuera) || entrada.fuera.some((c) => typeof c !== "string"))) ||
    entrada.marcas.some(
      (m) =>
        !["presente", "tarde", "ausente"].includes(m.estado) ||
        typeof m.justificado !== "boolean" ||
        (m.motivo != null && typeof m.motivo !== "string"),
    ) ||
    new Set(entrada.marcas.map((m) => m.personaClave)).size !== entrada.marcas.length
  )
    return fallo("Lista no válida.");
  const resultado = await capturar(
    "No se pudo guardar. Revisa si ya hay un entrenamiento ese día.",
    async () => {
      const { db } = await obtenerDb();
      return db.transaction(async (tx) => {
        const temporada = await activa(tx);
        const lista = await personas(tx, temporada.id, categoria);
        async function conflicto(entrenamiento: Entrenamiento, error: string) {
          const filas = await filasAsistencia(tx).where(
            eq(s.asistencias.entrenamientoId, entrenamiento.id),
          );
          return {
            ok: false as const,
            error,
            actual: {
              entrenamiento,
              marcas: filas.map((fila) => ({
                ...fila.asistencia,
                nombre: nombreDeFila(fila),
                pagadaEn: fila.pagadaEn,
                multaNota: fila.multaNota,
              })),
              previasFuera: await previasFuera(tx, [entrenamiento.id]),
            },
          };
        }
        const [mismoDia] = await tx
          .select()
          .from(s.entrenamientos)
          .where(
            and(
              eq(s.entrenamientos.temporadaId, temporada.id),
              eq(s.entrenamientos.categoria, categoria),
              eq(s.entrenamientos.fecha, entrada.fecha),
            ),
          );
        let id = entrada.id;
        if (!id && mismoDia)
          return conflicto(
            mismoDia,
            "Otro móvil ya guardó una lista para ese día. Revisa las dos listas.",
          );
        if (id) {
          const [existente] = await tx
            .select()
            .from(s.entrenamientos)
            .where(
              and(
                eq(s.entrenamientos.id, id),
                eq(s.entrenamientos.temporadaId, temporada.id),
                eq(s.entrenamientos.categoria, categoria),
              ),
            );
          if (!existente)
            return {
              ok: false as const,
              error: "El entrenamiento ya no está en la temporada activa.",
              actual: null,
            };
          if (entrada.actualizadoEn !== existente.actualizadoEn)
            return conflicto(existente, "Otro móvil cambió esta lista. Revisa la versión actual.");
          if (mismoDia && mismoDia.id !== id)
            return fallo("Ya hay un entrenamiento ese día. Elige otra fecha.");
        }
        const anteriores = id
          ? await tx.select().from(s.asistencias).where(eq(s.asistencias.entrenamientoId, id))
          : [];
        const permitidas = new Set([...anteriores.map(claveDe), ...lista.map((p) => p.clave)]);
        const excluidas = new Set(entrada.fuera ?? []);
        const enviadas = new Set(entrada.marcas.map((m) => m.personaClave));
        if (
          [...excluidas].some((c) => enviadas.has(c) || !permitidas.has(c)) ||
          (entrada.id ? anteriores.map(claveDe) : [...permitidas]).some(
            (clave) => !enviadas.has(clave) && !excluidas.has(clave),
          ) ||
          entrada.marcas.some((m) => !permitidas.has(m.personaClave))
        )
          return fallo("La plantilla ha cambiado. Recarga la lista.");
        if (id) {
          await tx
            .update(s.entrenamientos)
            .set({
              fecha: entrada.fecha,
              actualizadoEn: nuevaVersion(entrada.actualizadoEn!),
              hora: entrada.hora?.trim() || null,
              nota: entrada.nota?.trim() || null,
            })
            .where(eq(s.entrenamientos.id, id));
        } else {
          const [nuevo] = await tx
            .insert(s.entrenamientos)
            .values({
              temporadaId: temporada.id,
              categoria,
              fecha: entrada.fecha,
              hora: entrada.hora?.trim() || null,
              nota: entrada.nota?.trim() || null,
            })
            .returning();
          id = nuevo!.id;
        }
        const avisos: string[] = [];
        const sinNorma = new Set<"tardeId" | "faltaId">();
        const vinculos = await asegurarConceptos(tx);
        const conceptos = await tx
          .select()
          .from(s.multasConceptos)
          .where(eq(s.multasConceptos.grupo, "adestramento"));
        const referencias = entrada.id ? await referenciasFuera(tx, [entrada.id]) : [];
        const apartadas = new Map(
          referencias.map(({ personaClave, estado, justificado, multaId }) => [
            personaClave,
            { personaClave, estado, justificado, multaId },
          ]),
        );
        const multas = await leerMultas(tx, [...anteriores, ...referencias]);
        const nombres = new Map(lista.map((p) => [p.clave, p.nombre]));
        let actualizarApartadas = false;
        const porPersona = new Map(anteriores.map((a) => [claveDe(a), a]));
        const pendientes: (typeof s.multas.$inferInsert)[] = [];
        const retirar: string[] = [];
        const borrarAsistencias: string[] = [];
        const marcas: (typeof s.asistencias.$inferInsert)[] = [];
        for (const antes of anteriores) {
          const clave = claveDe(antes);
          if (!excluidas.has(clave)) continue;
          borrarAsistencias.push(antes.id);
          const multa = antes.multaId ? multas.get(antes.multaId) : undefined;
          if (multa?.pagadaEn || (!multa && conceptoDe(antes))) {
            // La exclusión borra la asistencia. Guarda solo lo necesario para no duplicar
            // una multa pagada ni regenerar una perdonada al reincorporar a la persona.
            apartadas.set(clave, {
              personaClave: clave,
              estado: antes.estado,
              justificado: antes.justificado,
              multaId: multa?.id ?? null,
            });
            actualizarApartadas = true;
          }
          if (multa?.pagadaEn)
            avisos.push(
              `${nombres.get(clave) ?? clave}: multa pagada conservada. Revísala a mano en Multas.`,
            );
          else if (multa) retirar.push(multa.id);
        }
        for (const original of entrada.marcas) {
          const m = {
            ...original,
            justificado: original.estado === "presente" ? false : original.justificado,
            motivo: original.estado === "presente" ? null : original.motivo?.trim() || null,
          };
          const antes = porPersona.get(m.personaClave);
          const referencia = antes ?? apartadas.get(m.personaClave);
          const multa = referencia?.multaId ? multas.get(referencia.multaId) : undefined;
          const accion = cambioDe(referencia, m, multa);
          let multaId = multa?.id ?? null;
          if (apartadas.delete(m.personaClave)) actualizarApartadas = true;
          const persona = {
            jugadorId: m.personaClave.startsWith("jugador:") ? m.personaClave.slice(8) : null,
            staffId: m.personaClave.startsWith("staff:") ? m.personaClave.slice(6) : null,
          };
          if (multa?.pagadaEn) {
            if (accion === "avisar" || multa.nota !== m.motivo)
              avisos.push(
                `${nombres.get(m.personaClave) ?? m.personaClave}: multa pagada conservada. Revísala a mano en Multas.`,
              );
          } else if (accion === "mantener") {
            if (multa && (multa.fecha !== entrada.fecha || multa.nota !== m.motivo))
              pendientes.push({
                ...multa,
                fecha: entrada.fecha,
                nota: m.motivo,
                actualizadoEn: nuevaVersion(multa.actualizadoEn),
              });
          } else {
            const nombre = conceptoDe(m);
            const conceptoId = m.estado === "tarde" ? vinculos.tardeId : vinculos.faltaId;
            const concepto = nombre && conceptos.find((c) => c.id === conceptoId && c.activo);
            if (concepto) {
              multaId ??= crypto.randomUUID();
              pendientes.push({
                ...persona,
                id: multaId,
                temporadaId: temporada.id,
                fecha: entrada.fecha,
                nota: m.motivo,
                concepto: textoDeConcepto(concepto, 1, []),
                importeCentimos: importeDeMulta(concepto, 1, !!persona.staffId),
                actualizadoEn: multa ? nuevaVersion(multa.actualizadoEn) : nuevaVersion(),
              });
            } else {
              if (multaId) retirar.push(multaId);
              multaId = null;
              if (nombre) {
                sinNorma.add(m.estado === "tarde" ? "tardeId" : "faltaId");
                avisos.push(
                  `${nombre}: Vincular norma (ausente o inactiva). Asistencia guardada sin multa.`,
                );
              }
            }
          }
          if (
            !antes ||
            antes.estado !== m.estado ||
            antes.justificado !== m.justificado ||
            antes.motivo !== m.motivo ||
            antes.multaId !== multaId
          )
            marcas.push({
              ...persona,
              id: antes?.id,
              entrenamientoId: id!,
              estado: m.estado,
              justificado: m.justificado,
              motivo: m.motivo,
              multaId,
            });
        }
        if (borrarAsistencias.length)
          await tx.delete(s.asistencias).where(inArray(s.asistencias.id, borrarAsistencias));
        if (retirar.length) await tx.delete(s.multas).where(inArray(s.multas.id, retirar));
        if (pendientes.length)
          await tx
            .insert(s.multas)
            .values(pendientes)
            .onConflictDoUpdate({
              target: s.multas.id,
              set: {
                concepto: sql`excluded.concepto`,
                importeCentimos: sql`excluded.importe_centimos`,
                fecha: sql`excluded.fecha`,
                nota: sql`excluded.nota`,
                actualizadoEn: sql`excluded.actualizado_en`,
              },
            });
        if (marcas.length)
          await tx
            .insert(s.asistencias)
            .values(marcas)
            .onConflictDoUpdate({
              target: s.asistencias.id,
              set: {
                estado: sql`excluded.estado`,
                justificado: sql`excluded.justificado`,
                motivo: sql`excluded.motivo`,
                multaId: sql`excluded.multa_id`,
              },
            });
        if (actualizarApartadas) {
          const idAjuste = claveFuera(id!);
          if (apartadas.size) {
            const valor = [...apartadas.values()];
            await tx.insert(s.ajustes).values({ id: idAjuste, valor }).onConflictDoUpdate({
              target: s.ajustes.id,
              set: { valor },
            });
          } else {
            await tx.delete(s.ajustes).where(eq(s.ajustes.id, idAjuste));
          }
        }
        return exito({ id: id!, avisos, sinNorma: [...sinNorma] });
      });
    },
  );
  return resultado.ok ? resultado.datos : resultado;
}
export async function borrarAdestramento(id: string) {
  return capturar("No se pudo borrar el entrenamiento.", async () => {
    const { db } = await obtenerDb();
    return db.transaction(async (tx) => {
      const temporada = await activa(tx);
      const [e] = await tx
        .select()
        .from(s.entrenamientos)
        .where(
          and(
            eq(s.entrenamientos.id, id),
            eq(s.entrenamientos.temporadaId, temporada.id),
            eq(s.entrenamientos.categoria, CATEGORIA_MULTAS),
          ),
        );
      if (!e) throw new Error("Entrenamiento no válido");
      const filas = await tx
        .select({ multa: s.multas })
        .from(s.asistencias)
        .innerJoin(s.multas, eq(s.multas.id, s.asistencias.multaId))
        .where(eq(s.asistencias.entrenamientoId, id));
      const avisos: string[] = [];
      for (const { multa } of filas) {
        if (multa.pagadaEn) avisos.push("Multa pagada conservada. Revísala a mano en Multas.");
        else
          await tx
            .delete(s.multas)
            .where(and(eq(s.multas.id, multa.id), isNull(s.multas.pagadaEn)));
      }
      await tx.delete(s.entrenamientos).where(eq(s.entrenamientos.id, id));
      await tx.delete(s.ajustes).where(eq(s.ajustes.id, claveFuera(id)));
      return { avisos };
    });
  });
}
