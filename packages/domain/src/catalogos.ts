export const FORMATOS_COMPETICION = ["liga", "eliminatoria"] as const;
export type FormatoCompeticion = (typeof FORMATOS_COMPETICION)[number];

export const ESTADOS_PARTIDO = [
  "programado",
  "en_juego",
  "finalizado",
  "aplazado",
  "cancelado",
] as const;
export type EstadoPartido = (typeof ESTADOS_PARTIDO)[number];

export const TIPOS_EVENTO = ["gol", "tarjeta_amarilla", "tarjeta_roja", "cambio"] as const;
export type TipoEvento = (typeof TIPOS_EVENTO)[number];

/** Lo que se apunta en la libreta en directo: lo del acta más notas libres. */
export const TIPOS_DIRECTO = [...TIPOS_EVENTO, "nota"] as const;
export type TipoDirecto = (typeof TIPOS_DIRECTO)[number];

/** Equipo al que se anota un evento del acta. */
export const LADOS_EVENTO = ["propio", "rival"] as const;
export type LadoEvento = (typeof LADOS_EVENTO)[number];

export const TIPOS_STAFF = ["tecnico", "directiva"] as const;
export type TipoStaff = (typeof TIPOS_STAFF)[number];

export const POSICIONES = [
  "POR",
  "LD",
  "DFC",
  "LI",
  "MCD",
  "MC",
  "MCO",
  "MD",
  "MI",
  "ED",
  "EI",
  "DC",
] as const;
export type Posicion = (typeof POSICIONES)[number];

/** Minuto máximo admitido en un acta (prórroga más descuento). */
export const MINUTO_MAXIMO = 130;

/** Estados del cronómetro de la libreta en directo. */
export const ESTADOS_RELOJ = ["previo", "primera", "descanso", "segunda", "final"] as const;
export type EstadoReloj = (typeof ESTADOS_RELOJ)[number];

/** Minutos por parte admitidos en la libreta en directo. */
export const DURACION_PARTE_MIN = 10;
export const DURACION_PARTE_MAX = 60;

/** Comprueba y estrecha el tipo de un texto a un catálogo cerrado. */
export function esValorDe<T extends string>(valores: readonly T[], valor: string): valor is T {
  // includes() exige el tipo de los elementos (T); ampliar a string es seguro porque solo se lee.
  return (valores as readonly string[]).includes(valor);
}
