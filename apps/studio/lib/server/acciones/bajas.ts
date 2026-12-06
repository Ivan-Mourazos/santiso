"use server";
import { diaCorto } from "@/lib/jornada/fecha";
import { schema as s } from "@santiso/db";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { obtenerDb } from "../db";
import { nuevaVersion } from "../version-vestuario";
import { activa, etiqueta, solapadas, tipos, zonas, type Baja } from "@/lib/bajas/modelo";
import { esDia, hoyLocal } from "@/lib/jornada/semana";
import { cambioDe } from "@/lib/adestramentos/modelo";
import { exito, fallo } from "@/lib/resultado";

export async function historialBajas(jugadorId: string) {
  const { db } = await obtenerDb();
  const [bajas, faltas] = await Promise.all([
    db.select().from(s.bajas).where(eq(s.bajas.jugadorId, jugadorId)).orderBy(desc(s.bajas.desde)),
    db
      .select({ fecha: s.entrenamientos.fecha })
      .from(s.asistencias)
      .innerJoin(s.entrenamientos, eq(s.entrenamientos.id, s.asistencias.entrenamientoId))
      .where(
        and(
          eq(s.asistencias.jugadorId, jugadorId),
          eq(s.asistencias.estado, "ausente"),
          eq(s.asistencias.justificado, true),
        ),
      ),
  ]);
  return { bajas, faltas: faltas.map((f) => f.fecha) };
}
type Entrada = Baja & { id?: string; jugadorId: string; nota: string | null };
export async function guardarBaja(b: Entrada) {
  const { db } = await obtenerDb();
  if (
    !b ||
    typeof b.jugadorId !== "string" ||
    !b.jugadorId ||
    (b.id !== undefined && (typeof b.id !== "string" || !b.id)) ||
    typeof b.tipo !== "string" ||
    !Object.hasOwn(tipos, b.tipo) ||
    (b.tipo === "lesion"
      ? typeof b.zona !== "string" || !Object.hasOwn(zonas, b.zona)
      : b.zona !== null) ||
    !(b.estado === "baja" || (b.estado === "recuperacion" && b.tipo === "lesion")) ||
    typeof b.desde !== "string" ||
    !esDia(b.desde) ||
    [b.hasta, b.altaEn].some(
      (d) => d !== null && (typeof d !== "string" || !esDia(d) || d < b.desde),
    ) ||
    (b.nota !== null && (typeof b.nota !== "string" || b.nota.trim().length > 120))
  )
    return fallo("Revisa el tipo, la zona, las fechas y la nota de la baja.");
  return db.transaction(async (tx) => {
    const otras = await tx.select().from(s.bajas).where(eq(s.bajas.jugadorId, b.jugadorId));
    const anterior = otras.find((o) => o.id === b.id);
    if (b.id && !anterior) return fallo("La baja ya no existe.");
    if (otras.some((o) => o.id !== b.id && solapadas(b, o)))
      return fallo("Este jugador ya tiene una baja en esas fechas.");
    const valores = {
      tipo: b.tipo,
      zona: b.zona,
      desde: b.desde,
      hasta: b.hasta,
      altaEn: b.altaEn,
      estado: b.estado,
      nota: b.nota?.trim() || null,
    };
    const id = b.id ?? crypto.randomUUID();
    if (anterior) await tx.update(s.bajas).set(valores).where(eq(s.bajas.id, id));
    else await tx.insert(s.bajas).values({ ...valores, id, jugadorId: b.jugadorId });
    return exito({
      id,
      ofrecer:
        b.desde < hoyLocal() && (!anterior || b.desde < anterior.desde) && b.estado === "baja",
    });
  });
}
export async function eliminarBaja(id: string) {
  const { db } = await obtenerDb();
  await db.delete(s.bajas).where(eq(s.bajas.id, id));
}
export async function justificarFaltas(id: string) {
  const { db } = await obtenerDb();
  return db.transaction(async (tx) => {
    const b = await tx.select().from(s.bajas).where(eq(s.bajas.id, id)).get();
    if (!b || b.estado !== "baja") return fallo("La baja ya no está disponible para justificar.");
    const filas = await tx
      .select({ a: s.asistencias, e: s.entrenamientos, pagada: s.multas.pagadaEn })
      .from(s.asistencias)
      .innerJoin(s.entrenamientos, eq(s.entrenamientos.id, s.asistencias.entrenamientoId))
      .innerJoin(
        s.jugadoresTemporada,
        and(
          eq(s.jugadoresTemporada.jugadorId, b.jugadorId),
          eq(s.jugadoresTemporada.temporadaId, s.entrenamientos.temporadaId),
          eq(s.jugadoresTemporada.categoria, s.entrenamientos.categoria),
        ),
      )
      .leftJoin(s.multas, eq(s.multas.id, s.asistencias.multaId))
      .where(
        and(
          eq(s.asistencias.jugadorId, b.jugadorId),
          eq(s.asistencias.justificado, false),
          inArray(s.asistencias.estado, ["ausente", "tarde"]),
        ),
      );
    const avisos: string[] = [];
    let total = 0;
    for (const { a, e, pagada } of filas) {
      if (!activa(b, e.fecha) || e.fecha > hoyLocal()) continue;
      if (pagada !== null) {
        avisos.push(diaCorto(e.fecha, "fecha") + " · multa pagada, no se toca");
        continue;
      }
      await tx
        .update(s.asistencias)
        .set({ justificado: true, motivo: etiqueta(b) })
        .where(eq(s.asistencias.id, a.id));
      const cambio = cambioDe(
        a,
        { ...a, personaClave: "jugador:" + b.jugadorId, justificado: true },
        a.multaId ? { pagadaEn: pagada } : undefined,
      );
      if (a.multaId && cambio === "quitar")
        await tx.delete(s.multas).where(and(eq(s.multas.id, a.multaId), isNull(s.multas.pagadaEn)));
      await tx
        .update(s.entrenamientos)
        .set({ actualizadoEn: nuevaVersion(e.actualizadoEn) })
        .where(eq(s.entrenamientos.id, e.id));
      total++;
    }
    return exito({ total, avisos });
  });
}
