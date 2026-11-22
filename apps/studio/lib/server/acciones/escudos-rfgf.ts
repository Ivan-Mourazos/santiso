"use server";

import { z } from "zod";
import { capturar, validar } from "@/lib/resultado";
import { soloAdmin } from "@/lib/server/acceso/permisos";
import { obtenerDb } from "@/lib/server/db";
import { escudosParaRevisar, revisarEscudo } from "@/lib/server/rfgf/escudos";

const revision = z.object({
  clubCodigo: z.string().min(1).max(100),
  actualizadoEn: z.iso.datetime(),
  decision: z.enum(["aceptar", "federacion", "repetir", "descartar"]),
  nota: z.string().trim().max(500).nullable(),
});

export async function cargarEscudosRfgf() {
  const permiso = await soloAdmin();
  if (permiso) return permiso;
  return capturar("No se pudo cargar la lista de escudos.", async () => {
    const { db } = await obtenerDb();
    return escudosParaRevisar(db);
  });
}

export async function contarEscudosRfgf() {
  const lista = await cargarEscudosRfgf();
  if (!lista.ok) return lista;
  return {
    ok: true as const,
    datos: lista.datos.filter(({ estado }) => estado === "propuesto").length,
  };
}

export async function revisarEscudoRfgf(entrada: z.input<typeof revision>) {
  const permiso = await soloAdmin();
  if (permiso) return permiso;
  const datos = validar(revision, entrada);
  if (!datos.ok) return datos;
  const r = await capturar("No se pudo guardar la revisión del escudo.", async () => {
    const { db } = await obtenerDb();
    return revisarEscudo(db, datos.datos, datos.datos.decision, datos.datos.nota || null);
  });
  return r.ok ? r.datos : r;
}
