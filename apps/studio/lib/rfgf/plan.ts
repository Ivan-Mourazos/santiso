import { parecido } from "@/lib/importar/emparejar";
import type { EstadoPartido } from "@santiso/domain";

/** Un partido nuestro, con lo justo para decidir qué falta por traer de la federación. */
export interface PartidoLocal {
  id: string;
  jornada: number;
  local: string;
  visitante: string;
  /** Hora local de pared «YYYY-MM-DDTHH:mm», o `null` si no tiene fecha. */
  fecha: string | null;
  conMarcador: boolean;
  estado?: EstadoPartido;
  /** Juega el Santiso. */
  propio: boolean;
  /** Ya tiene convocatoria guardada (acta). */
  conActa: boolean;
  /** Campo asignado, si lo tiene. Solo hace falta para poner al día los horarios. */
  campoId?: string | null;
  /** Ya se sabe quién lo arbitró. */
  conArbitro?: boolean;
  /** Sus goles y tarjetas ya están en las tablas de la liga. */
  conEventos?: boolean;
  /** Ya se intentó leer el acta. Evita repetir descargas de actas antiguas o por revisar. */
  actaTratada?: boolean;
}

/** Como mucho, estas jornadas por pasada: sin prisa y sin cargar la web de la federación. */
export const MAXIMO_JORNADAS = 3;

export function estaInterrumpido(partido: PartidoLocal): boolean {
  return partido.estado === "aplazado" || partido.estado === "cancelado";
}

/** A un partido le falta algo si no tiene marcador o, siendo del Santiso, no tiene acta. */
export const leFaltaAlgo = (partido: PartidoLocal) =>
  !partido.conMarcador || (partido.propio && !partido.conActa);

/**
 * Jornadas que merece la pena mirar: las que tienen algún partido ya empezado al que le falta
 * algo. `ahora` es hora local de pared, con el mismo formato que la fecha de los partidos.
 * Las más antiguas primero.
 */
export function jornadasPendientes(
  partidos: readonly PartidoLocal[],
  ahora: string,
): number[] {
  const jornadas = new Set<number>();
  for (const partido of partidos) {
    if (estaInterrumpido(partido)) continue;
    if (!partido.fecha || partido.fecha > ahora) continue;
    if (leFaltaAlgo(partido)) jornadas.add(partido.jornada);
  }
  return [...jornadas].sort((a, b) => a - b).slice(0, MAXIMO_JORNADAS);
}

/** Cada equipo debe parecerse al menos esto al nuestro… */
const MINIMO_EQUIPO = 0.4;
/** …y entre los dos sumar esto: uno casi exacto compensa a otro escrito distinto. */
const MINIMO_CRUCE = 1.2;
/** Ventaja sobre el segundo candidato para darlo por bueno. */
const VENTAJA_CRUCE = 0.2;

/**
 * En las ligas de veteranos la federación añade la categoría al nombre («MELIDE VETERANOS»).
 * No distingue a un equipo de otro dentro de la misma liga y sí estropea el parecido.
 */
const sinCategoria = (nombre: string) =>
  nombre.replace(/\bveteranos?\b/giu, " ").replace(/\s+/gu, " ").trim() || nombre;

/**
 * El partido nuestro que corresponde a un acta, por los dos equipos y en su orden. La
 * federación escribe algunos nombres distinto («MELIDE VETERANOS» es aquí «Melide»), así que
 * no se exige que los dos casen perfectos: como cada equipo juega una vez por jornada, basta
 * con que el cruce destaque claramente. `null` si no hay ninguno claro o si valdrían dos.
 */
export function partidoDeActa<T extends PartidoLocal>(
  local: string,
  visitante: string,
  candidatos: readonly T[],
): T | null {
  const puntuados = candidatos
    .map((partido) => {
      const l = parecido(sinCategoria(local), sinCategoria(partido.local));
      const v = parecido(sinCategoria(visitante), sinCategoria(partido.visitante));
      return { partido, minimo: Math.min(l, v), total: l + v };
    })
    .filter((c) => c.minimo >= MINIMO_EQUIPO && c.total >= MINIMO_CRUCE)
    .sort((a, b) => b.total - a.total);
  const [mejor, segundo] = puntuados;
  if (!mejor) return null;
  if (segundo && mejor.total - segundo.total < VENTAJA_CRUCE) return null;
  return mejor.partido;
}

/** Jornadas ya jugadas que se ponen al día en cada pasada: catorce actas como mucho. */
export const JORNADAS_ATRASADAS = 2;

/**
 * Las jornadas jugadas más recientes con algún partido cuyos goles y tarjetas aún no están en
 * las tablas de la liga. Lo último primero: las sanciones para el siguiente partido salen de la
 * jornada recién jugada. Pocas cada vez: son siete actas por jornada.
 */
export function jornadasSinEventos(partidos: readonly PartidoLocal[], ahora: string, incluirTratadas = false): number[] {
  const jornadas = new Set(
    partidos
      .filter((p) => p.conMarcador && !p.conEventos && !estaInterrumpido(p) && (incluirTratadas || !p.actaTratada) && (p.fecha ? p.fecha <= ahora : incluirTratadas))
      .map((p) => p.jornada),
  );
  return [...jornadas].sort((a, b) => b - a).slice(0, JORNADAS_ATRASADAS);
}

/** Reloj civil de la federación, también cuando el servidor usa otra zona. */
const relojMadrid = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", hourCycle: "h23",
});

export function diaMadrid(fecha: Date): string {
  return relojMadrid.format(fecha).slice(0, 10);
}

export function turnoMadrid(fecha: Date): string {
  const dia = diaMadrid(fecha);
  const hora = Number(relojMadrid.format(fecha).slice(-2));
  if (hora >= 21) return dia + "T21";
  if (hora >= 10) return dia + "T10";
  const ayer = new Date(Date.parse(dia + "T12:00Z") - 86_400_000);
  return ayer.toISOString().slice(0, 10) + "T21";
}

/** La última comprobación manual también cubre el turno abierto. */
export function tocaPasadaDiaria(ahora: Date, ultima: Date | null): boolean {
  return !ultima || turnoMadrid(ultima) < turnoMadrid(ahora);
}
