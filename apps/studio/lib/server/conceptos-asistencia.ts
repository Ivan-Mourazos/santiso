import { schema as s } from "@santiso/db";
import { claveNombre, validarAjuste } from "@santiso/domain";
import { eq } from "drizzle-orm";
import { CONCEPTOS_DEL_CLUB } from "@/lib/multas/modelo";
import { conceptoDe } from "@/lib/adestramentos/modelo";
import type { obtenerDb } from "./db";

type Tx = Pick<Awaited<ReturnType<typeof obtenerDb>>["db"], "select" | "insert">;
const clave = "vestuario.conceptos_asistencia";

export async function asegurarConceptos(tx: Tx) {
  const [ajuste] = await tx.select().from(s.ajustes).where(eq(s.ajustes.id, clave));
  if (ajuste) return validarAjuste(clave, ajuste.valor);
  let filas = await tx.select().from(s.multasConceptos);
  if (!filas.length)
    filas = await tx
      .insert(s.multasConceptos)
      .values(CONCEPTOS_DEL_CLUB.map((c, orden) => ({ ...c, clave: claveNombre(c.nombre), orden })))
      .returning();
  function buscar(estado: "tarde" | "ausente") {
    const nombre = conceptoDe({ estado, justificado: false })!;
    const coincidencias = filas.filter(
      (c) => c.grupo === "adestramento" && claveNombre(c.nombre) === claveNombre(nombre),
    );
    return coincidencias.length === 1 ? coincidencias[0]!.id : null;
  }
  const valor = { tardeId: buscar("tarde"), faltaId: buscar("ausente") };
  await tx.insert(s.ajustes).values({ id: clave, valor });
  return valor;
}
