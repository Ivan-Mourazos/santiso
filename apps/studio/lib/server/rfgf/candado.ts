import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";

const contexto = new AsyncLocalStorage<boolean>();
export const comoFondo = <T>(tarea: () => Promise<T>) => contexto.run(true, tarea);

export type OperacionRfgf =
  | "alta desde enlace"
  | "cambio de enlace"
  | "traer calendario"
  | "traer jornada"
  | "traer acta"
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
  liberacionFondo?: Promise<void>;
}

declare global {
  var santisoRedRfgfEnMarcha: Readonly<ReservaRfgf> | undefined;
}

export function avisoRfgfOcupada(incluirFondo = false): string | null {
  const activa = globalThis.santisoRedRfgfEnMarcha;
  return activa && (incluirFondo || !activa.liberacionFondo)
    ? `Ocupada: ${activa.operacion} desde las ${horaMadrid(activa.iniciadaEn)}`
    : null;
}

function horaMadrid(iso: string): string {
  return new Intl.DateTimeFormat("es-ES", {
    timeZone: "Europe/Madrid",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));
}

/** Los botones esperan una unidad de fondo. Dos operaciones manuales no se encolan. */
export async function conCandadoRfgf<T, U>(
  operacion: OperacionRfgf,
  competicionId: string | null,
  tarea: () => Promise<T>,
  siOcupada: (aviso: string) => U,
): Promise<T | U> {
  const fondo = contexto.getStore();
  const activa = globalThis.santisoRedRfgfEnMarcha;
  if (activa) {
    const aviso = `Ocupada: ${activa.operacion} desde las ${horaMadrid(activa.iniciadaEn)}`;
    if (fondo || !activa.liberacionFondo) return siOcupada(aviso);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        activa.liberacionFondo,
        new Promise<void>((fin) => {
          timer = setTimeout(fin, 90_000);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
    if (globalThis.santisoRedRfgfEnMarcha) return siOcupada(avisoRfgfOcupada(true) ?? aviso);
  }
  let liberar: (() => void) | undefined;
  globalThis.santisoRedRfgfEnMarcha = {
    operacion,
    competicionId,
    iniciadaEn: new Date().toISOString(),
    liberacionFondo: fondo
      ? new Promise<void>((fin) => {
          liberar = fin;
        })
      : undefined,
  };
  try {
    return await tarea();
  } finally {
    globalThis.santisoRedRfgfEnMarcha = undefined;
    liberar?.();
  }
}
