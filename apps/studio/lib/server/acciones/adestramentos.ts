"use server";
import { schema as s } from "@santiso/db";
import { asegurarConceptos } from "../conceptos-asistencia";
import { nuevaVersion } from "../version-vestuario";
import { and, desc, inArray, sql, eq, isNull } from "drizzle-orm";
import { conceptoDe, cambioDe, type Marca } from "@/lib/adestramentos/modelo";
import { CATEGORIA_MULTAS, esDia, importeDeMulta, textoDeConcepto } from "@/lib/multas/modelo";
import { capturar, exito, fallo } from "@/lib/resultado";
import { obtenerDb } from "../db";
import { personas } from "../personas-multas";

const SOLO_SENIOR = "Adestramentos solo está disponible para el Senior.";

async function activa(db: Pick<Awaited<ReturnType<typeof obtenerDb>>["db"], "select">) {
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
        const marcas = await db
          .select({
            asistencia: s.asistencias,
            nombreJugador: s.jugadores.nombre,
            apodoJugador: s.jugadores.apodo,
            multaConcepto: s.multas.concepto,
            nombreStaff: s.staff.nombre,
            pagadaEn: s.multas.pagadaEn,
            importeCentimos: s.multas.importeCentimos,
          })
          .from(s.asistencias)
          .innerJoin(s.entrenamientos, eq(s.entrenamientos.id, s.asistencias.entrenamientoId))
          .leftJoin(s.jugadores, eq(s.jugadores.id, s.asistencias.jugadorId))
          .leftJoin(s.staff, eq(s.staff.id, s.asistencias.staffId))
          .leftJoin(s.multas, eq(s.multas.id, s.asistencias.multaId))
          .where(
            and(
              eq(s.entrenamientos.temporadaId, temporada.id),
              eq(s.entrenamientos.categoria, categoria),
            ),
          );
        const lista = await personas(db, temporada.id, categoria);
        const actuales = lista.map((p) => p.clave);
        for (const { asistencia: a, nombreJugador, nombreStaff, apodoJugador } of marcas) {
          const clave = a.jugadorId ? `jugador:${a.jugadorId}` : `staff:${a.staffId}`;
          if (!lista.some((p) => p.clave === clave))
            lista.push({
              clave,
              id: (a.jugadorId ?? a.staffId)!,
              tipo: a.jugadorId ? "jugador" : "staff",
              nombre: nombreJugador ? apodoJugador?.trim() || nombreJugador : nombreStaff!,
              detalle: "Fuera de la plantilla actual",
              adestrador: !!a.staffId,
            });
        }
        const conceptos = await db
          .select()
          .from(s.multasConceptos)
          .where(eq(s.multasConceptos.grupo, "adestramento"));
        return {
          temporada,
          entrenamientos,
          marcas,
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
}) {
  const { categoria } = entrada;
  if (categoria !== CATEGORIA_MULTAS) return fallo(SOLO_SENIOR);
  if (!esDia(entrada.fecha) || (entrada.hora && !/^([01]\d|2[0-3]):[0-5]\d$/.test(entrada.hora)))
    return fallo("Fecha u hora no válida.");
  if (
    !Array.isArray(entrada.marcas) ||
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
        const anteriores = entrada.id
          ? await tx
              .select()
              .from(s.asistencias)
              .where(eq(s.asistencias.entrenamientoId, entrada.id))
          : [];
        const [mismoDia] = await tx
          .select({ id: s.entrenamientos.id })
          .from(s.entrenamientos)
          .where(
            and(
              eq(s.entrenamientos.temporadaId, temporada.id),
              eq(s.entrenamientos.categoria, categoria),
              eq(s.entrenamientos.fecha, entrada.fecha),
            ),
          );
        if (mismoDia && mismoDia.id !== entrada.id)
          return fallo("Ya hay un entrenamiento ese día. Elige otra fecha.");
        let id = entrada.id;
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
            return {
              ok: false as const,
              error: "Otro móvil cambió esta lista. Revisa la versión actual.",
              actual: { entrenamiento: existente, marcas: anteriores },
            };
        }
        const claveDe = (a: typeof s.asistencias.$inferSelect) =>
          a.jugadorId ? `jugador:${a.jugadorId}` : `staff:${a.staffId}`;
        const permitidas = new Set([...anteriores.map(claveDe), ...lista.map((p) => p.clave)]);
        if (
          (entrada.id ? anteriores.map(claveDe) : [...permitidas]).some(
            (clave) => !entrada.marcas.some((m) => m.personaClave === clave),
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
        const ids = anteriores.flatMap((a) => (a.multaId ? [a.multaId] : []));
        const multas = new Map(
          (ids.length ? await tx.select().from(s.multas).where(inArray(s.multas.id, ids)) : []).map(
            (m) => [m.id, m],
          ),
        );
        const porPersona = new Map(anteriores.map((a) => [claveDe(a), a]));
        const pendientes: (typeof s.multas.$inferInsert)[] = [];
        const retirar: string[] = [];
        const marcas: (typeof s.asistencias.$inferInsert)[] = [];
        for (const original of entrada.marcas) {
          const m = {
            ...original,
            justificado: original.estado === "presente" ? false : original.justificado,
            motivo: original.estado === "presente" ? null : original.motivo?.trim() || null,
          };
          const antes = porPersona.get(m.personaClave);
          const multa = antes?.multaId ? multas.get(antes.multaId) : undefined;
          const accion = cambioDe(antes, m, multa);
          let multaId = antes?.multaId ?? null;
          const persona = {
            jugadorId: m.personaClave.startsWith("jugador:") ? m.personaClave.slice(8) : null,
            staffId: m.personaClave.startsWith("staff:") ? m.personaClave.slice(6) : null,
          };
          if (multa?.pagadaEn) {
            if (accion === "avisar" || multa.nota !== m.motivo)
              avisos.push(
                `${lista.find((p) => p.clave === m.personaClave)?.nombre ?? m.personaClave}: multa pagada conservada. Revísala a mano en Multas.`,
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
      return { avisos };
    });
  });
}
