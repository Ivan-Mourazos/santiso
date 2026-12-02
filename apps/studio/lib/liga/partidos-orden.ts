import { fechaPartido } from "@/lib/jornada/fecha";

/** Minuto de un evento del acta: vacío o espacios pasan a «—», nunca «′» suelto. */
export function textoMinuto(minuto: string | null | undefined): string {
  const limpio = minuto?.trim() ?? "";
  return limpio ? `${limpio}′` : "—";
}

function claveOrdenFecha(fecha: string | null): string {
  if (!fecha) return "~";
  return fechaPartido(fecha).hora ? fecha : `${fecha.slice(0, 10)}~`;
}

export function compararFechaPartido(a: { fecha: string | null }, b: { fecha: string | null }) {
  const ca = claveOrdenFecha(a.fecha);
  const cb = claveOrdenFecha(b.fecha);
  return ca < cb ? -1 : ca > cb ? 1 : 0;
}

export interface GrupoPartidosDia<T> {
  /** Encabezado del día cuando la jornada abarca más de una fecha; `null` si es día único. */
  dia: string | null;
  partidos: T[];
}

/**
 * Separa el partido propio (siempre arriba, sin cabecera de día redundante) y agrupa el resto por
 * orden cronológico y día, evitando cabeceras partidas como domingo → sábado → domingo.
 */
export function agruparPartidosJornada<
  T extends {
    fecha: string | null;
    local: { propio: boolean };
    visitante: { propio: boolean };
  },
>(partidos: readonly T[]): { propios: T[]; gruposResto: GrupoPartidosDia<T>[] } {
  const propios = partidos
    .filter((p) => p.local.propio || p.visitante.propio)
    .sort(compararFechaPartido);
  const resto = partidos
    .filter((p) => !p.local.propio && !p.visitante.propio)
    .sort(compararFechaPartido);
  const variosDias = new Set(partidos.map((p) => fechaPartido(p.fecha).dia)).size > 1;

  if (resto.length === 0) return { propios, gruposResto: [] };
  if (!variosDias) return { propios, gruposResto: [{ dia: null, partidos: resto }] };

  const gruposResto: GrupoPartidosDia<T>[] = [];
  for (const partido of resto) {
    const dia = fechaPartido(partido.fecha).dia;
    const ultimo = gruposResto.at(-1);
    if (ultimo && ultimo.dia === dia) ultimo.partidos.push(partido);
    else gruposResto.push({ dia, partidos: [partido] });
  }
  return { propios, gruposResto };
}
