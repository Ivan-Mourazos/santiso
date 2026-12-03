import "server-only";

export type OperacionRfgf =
  | "alta desde enlace"
  | "cambio de enlace"
  | "traer calendario"
  | "traer jornada"
  | "traer acta"
  | "traer horarios"
  | "traer cifras"
  | "comparar clasificación"
  | "comprobar competición"
  | "comprobar competiciones"
  | "repaso de actas"
  | "repaso histórico"
  | "traer temporadas de jugador"
  | "traer temporada histórica"
  | "traer escudos"
  | "traer clubes";

interface ReservaRfgf {
  operacion: OperacionRfgf;
  competicionId: string | null;
  iniciadaEn: string;
}

declare global {
  var santisoRedRfgfEnMarcha: Readonly<ReservaRfgf> | undefined;
}

export function avisoRfgfOcupada(): string | null {
  const activa = globalThis.santisoRedRfgfEnMarcha;
  return activa ? `Ocupada: ${activa.operacion} desde las ${horaMadrid(activa.iniciadaEn)}` : null;
}

function horaMadrid(iso: string): string {
  return new Intl.DateTimeFormat("es-ES", {
    timeZone: "Europe/Madrid",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));
}

/** Prueba y toma la reserva antes del primer await. La segunda operación nunca espera. */
export async function conCandadoRfgf<T, U>(
  operacion: OperacionRfgf,
  competicionId: string | null,
  tarea: () => Promise<T>,
  siOcupada: (aviso: string) => U,
): Promise<T | U> {
  const aviso = avisoRfgfOcupada();
  if (aviso) return siOcupada(aviso);
  globalThis.santisoRedRfgfEnMarcha = {
    operacion,
    competicionId,
    iniciadaEn: new Date().toISOString(),
  };
  try {
    return await tarea();
  } finally {
    globalThis.santisoRedRfgfEnMarcha = undefined;
  }
}
