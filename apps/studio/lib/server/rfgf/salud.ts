import "server-only";

import { schema, type Db, type TransaccionDb } from "@santiso/db";
import { inArray } from "drizzle-orm";
import { avisoRfgfOcupada } from "./candado";
import { pausaCodexHasta } from "./escudos";
import { peticionesHoy } from "./cuota";
import { obtenerDb } from "@/lib/server/db";

export async function guardarSalud(
  db: Db | TransaccionDb,
  suceso: "fallo" | "exito" | "corte",
  datos:
    | { fecha: string; competicionId: string; errores?: string[] }
    | { fecha: string; hasta: string; motivo: string },
) {
  await db
    .insert(schema.ajustes)
    .values({ id: "rfgf:salud:" + suceso, valor: datos })
    .onConflictDoUpdate({ target: schema.ajustes.id, set: { valor: datos } });
}

export async function guardarCorte(inicio: number, fin: number, motivo: string) {
  await guardarSalud((await obtenerDb()).db, "corte", {
    fecha: new Date(inicio).toISOString(),
    hasta: new Date(fin).toISOString(),
    motivo,
  });
}

export async function leerSalud(db: Db) {
  const ahora = new Date();
  const { planCola } = await import("./cola");
  const [cola, peticiones] = await Promise.all([planCola(db, ahora), peticionesHoy(db, ahora)]);
  const filas = await db
    .select({ id: schema.ajustes.id, valor: schema.ajustes.valor })
    .from(schema.ajustes)
    .where(
      inArray(schema.ajustes.id, ["rfgf:salud:exito", "rfgf:salud:fallo", "rfgf:salud:corte"]),
    );
  const registro = (tipo: string) => {
    const valor = filas.find((f) => f.id === "rfgf:salud:" + tipo)?.valor;
    return valor && typeof valor === "object" ? (valor as Record<string, unknown>) : {};
  };
  const texto = (valor: unknown) => (typeof valor === "string" ? valor : null);
  const fallo = registro("fallo");
  const corte = registro("corte");
  return {
    enCola: cola.length,
    peticiones,
    automatico: process.env.STUDIO_RFGF_RED === "1" && process.env.STUDIO_RFGF_AUTO === "1",
    exito: texto(registro("exito").fecha),
    fallo: texto(fallo.fecha),
    motivoFallo: Array.isArray(fallo.errores)
      ? fallo.errores.filter((e) => typeof e === "string").join(" · ")
      : "",
    corte: texto(corte.fecha),
    hasta: texto(corte.hasta),
    motivoCorte: texto(corte.motivo),
    ocupado: avisoRfgfOcupada(true),
    fondo: Boolean(globalThis.santisoRedRfgfEnMarcha?.liberacionFondo),
    pausaCodex: pausaCodexHasta(),
  };
}
