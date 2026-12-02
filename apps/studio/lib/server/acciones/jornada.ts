"use server";

import { esDia, hoyLocal } from "@/lib/jornada/semana";
import { capturar, type Resultado } from "@/lib/resultado";
import { pantallaJornada, type PantallaJornada } from "@/lib/server/consultas/jornada";

const RE_MOMENTO = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/;

/** La semana del día pedido; sin día válido, la de hoy. */
export async function cargarPantallaJornada(
  dia?: string | null,
  momento?: string | null,
): Promise<Resultado<PantallaJornada>> {
  const elegido = esDia(dia) ? dia : hoyLocal();
  const instante =
    momento && RE_MOMENTO.test(momento) && esDia(momento.slice(0, 10)) ? momento : undefined;
  return capturar("No se pudo cargar la jornada.", () => pantallaJornada(elegido, instante));
}
