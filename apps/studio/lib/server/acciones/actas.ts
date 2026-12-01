"use server";

import { schema } from "@santiso/db";
import { asc, eq } from "drizzle-orm";
import { actaDeGuardado } from "@/lib/actas/transformar";
import type { ParsedActa } from "@/lib/actas/types";
import type { CampoDto, JugadorDto, PartidoActaDto } from "@/lib/dto";
import { capturar, type Resultado } from "@/lib/resultado";
import { guardarActaCompleta } from "../guardar-acta";
import {
  alineacionPrevistaDePartido,
  eventosDePartido,
  jugadoresDePartido,
  participacionesDePartido,
  partidosParaActa,
} from "@/lib/server/consultas/actas";
import { listarCampos } from "@/lib/server/consultas/campos";
import { listarJugadores } from "@/lib/server/consultas/jugadores";
import { obtenerDb } from "@/lib/server/db";

/**
 * Todo lo que necesita un importador de actas, en una sola acción.
 * Sin `categoria` trae las tres, que es lo que usa el importador en lote.
 */
export async function cargarPantallaActa(categoria?: string): Promise<{
  partidos: PartidoActaDto[];
  jugadores: JugadorDto[];
  campos: CampoDto[];
}> {
  const [partidos, jugadores, campos] = await Promise.all([
    partidosParaActa(categoria),
    listarJugadores(categoria),
    listarCampos(),
  ]);
  return { partidos, jugadores, campos };
}

/** Vuelve a leer el partido del cartel tras importar su acta. */
export async function cargarPartidoParaActa(partidoId: string): Promise<PartidoActaDto | null> {
  if (!partidoId) return null;
  const [partido] = await partidosParaActa(undefined, partidoId);
  return partido ?? null;
}

/** Envoltorios de servidor: `consultas/` lleva `server-only` y el cliente no puede importarlo. */
export async function cargarEventosDePartido(partidoId: string) {
  return partidoId ? eventosDePartido(partidoId) : [];
}

/** Los del acta o, si aún no la hay, el once y la convocatoria guardados. */
export async function cargarJugadoresDePartido(partidoId: string) {
  return partidoId ? jugadoresDePartido(partidoId) : [];
}

/**
 * El acta guardada de un partido, en la forma del formulario de revisión, para corregirla.
 * `null` si el partido todavía no tiene convocatoria ni eventos.
 */
export async function cargarActaGuardada(partidoId: string): Promise<Resultado<ParsedActa | null>> {
  return capturar("No se pudo abrir el acta guardada.", async () => {
    const { db } = await obtenerDb();
    const [partido] = await db
      .select({
        golesLocal: schema.partidos.golesLocal,
        golesVisitante: schema.partidos.golesVisitante,
        campoId: schema.partidos.campoId,
      })
      .from(schema.partidos)
      .where(eq(schema.partidos.id, partidoId));
    if (!partido) return null;
    const [convocados, eventos] = await Promise.all([
      participacionesDePartido(partidoId),
      db
        .select({
          id: schema.partidoEventos.id,
          tipo: schema.partidoEventos.tipo,
          lado: schema.partidoEventos.lado,
          propia: schema.partidoEventos.propia,
          minuto: schema.partidoEventos.minuto,
          jugadorId: schema.partidoEventos.jugadorId,
          jugadorSaleId: schema.partidoEventos.jugadorSaleId,
          nombreRival: schema.partidoEventos.nombreRival,
        })
        .from(schema.partidoEventos)
        .where(eq(schema.partidoEventos.partidoId, partidoId))
        .orderBy(asc(schema.partidoEventos.minuto)),
    ]);
    if (convocados.length === 0 && eventos.length === 0) return null;
    return actaDeGuardado(partido, convocados, eventos);
  });
}

/**
 * Punto de partida del acta a mano: el once y la convocatoria guardados, sin eventos. El marcador
 * solo si el partido ya lo tiene. `null` si no hay once guardado.
 */
export async function cargarActaPrevista(partidoId: string): Promise<Resultado<ParsedActa | null>> {
  return capturar("No se pudo abrir el once guardado.", async () => {
    const { db } = await obtenerDb();
    const [partido] = await db
      .select({
        golesLocal: schema.partidos.golesLocal,
        golesVisitante: schema.partidos.golesVisitante,
        campoId: schema.partidos.campoId,
      })
      .from(schema.partidos)
      .where(eq(schema.partidos.id, partidoId));
    if (!partido) return null;
    const previstos = await alineacionPrevistaDePartido(partidoId);
    if (previstos.length === 0) return null;
    const acta = actaDeGuardado(partido, previstos, []);
    return {
      ...acta,
      marcadorLocal: partido.golesLocal === null ? "" : acta.marcadorLocal,
      marcadorVisitante: partido.golesVisitante === null ? "" : acta.marcadorVisitante,
    };
  });
}

export async function guardarActa(partidoId: string, acta: ParsedActa): Promise<Resultado<null>> {
  return guardarActaCompleta(partidoId, acta);
}
