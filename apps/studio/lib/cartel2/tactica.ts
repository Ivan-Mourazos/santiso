import type { Posicion } from "@santiso/domain";

/** Sistemas de juego disponibles para dibujar la alineación en el campo. */
export const SISTEMAS = ["4-4-2", "4-3-3", "4-2-3-1", "3-5-2", "4-1-4-1", "5-3-2"] as const;
export type Sistema = (typeof SISTEMAS)[number];

export type Linea = "POR" | "DEF" | "MED" | "DEL";

/** Posición en el campo, de 0 a 100. y=0 es el ataque (arriba), y=100 la portería propia. */
export interface Hueco {
  x: number;
  y: number;
  linea: Linea;
}

/** Once huecos con el id del jugador que ocupa cada uno, o null. El 0 es el portero. */
export type Huecos = (string | null)[];

type Jugador = { id: string; posicion: Posicion | null; posicionesConocidas?: readonly string[] };

const por = (): Hueco => ({ x: 50, y: 92, linea: "POR" });
const fila = (linea: Linea, puntos: [number, number][]): Hueco[] =>
  puntos.map(([x, y]) => ({ x, y, linea }));

const CUATRO_ATRAS = fila("DEF", [
  [13, 70],
  [37, 74],
  [63, 74],
  [87, 70],
]);
const DOS_ARRIBA = fila("DEL", [
  [34, 17],
  [66, 17],
]);

// Orden de cada sistema: portero, defensas, medios y delanteros, de izquierda a derecha.
const HUECOS: Record<Sistema, readonly Hueco[]> = {
  "4-4-2": [
    por(),
    ...CUATRO_ATRAS,
    ...fila("MED", [
      [13, 43],
      [37, 48],
      [63, 48],
      [87, 43],
    ]),
    ...DOS_ARRIBA,
  ],
  "4-3-3": [
    por(),
    ...CUATRO_ATRAS,
    ...fila("MED", [
      [22, 46],
      [50, 50],
      [78, 46],
    ]),
    ...fila("DEL", [
      [20, 20],
      [50, 15],
      [80, 20],
    ]),
  ],
  "4-2-3-1": [
    por(),
    ...CUATRO_ATRAS,
    ...fila("MED", [
      [26, 52],
      [74, 52],
      [16, 32],
      [50, 30],
      [84, 32],
    ]),
    ...fila("DEL", [[50, 5]]),
  ],
  "3-5-2": [
    por(),
    ...fila("DEF", [
      [25, 74],
      [50, 76],
      [75, 74],
    ]),
    ...fila("MED", [
      [10, 46],
      [30, 52],
      [50, 48],
      [70, 52],
      [90, 46],
    ]),
    ...DOS_ARRIBA,
  ],
  "4-1-4-1": [
    por(),
    ...CUATRO_ATRAS,
    ...fila("MED", [
      [50, 54],
      [13, 33],
      [37, 36],
      [63, 36],
      [87, 33],
    ]),
    ...fila("DEL", [[50, 10]]),
  ],
  "5-3-2": [
    por(),
    ...fila("DEF", [
      [10, 70],
      [30, 74],
      [50, 76],
      [70, 74],
      [90, 70],
    ]),
    ...fila("MED", [
      [25, 46],
      [50, 50],
      [75, 46],
    ]),
    ...DOS_ARRIBA,
  ],
};

export function huecosDe(sistema: Sistema): readonly Hueco[] {
  return HUECOS[sistema];
}

const LINEA_DE: Record<Posicion, Linea> = {
  POR: "POR",
  LD: "DEF",
  DFC: "DEF",
  LI: "DEF",
  MCD: "MED",
  MC: "MED",
  MCO: "MED",
  MD: "MED",
  MI: "MED",
  ED: "DEL",
  EI: "DEL",
  DC: "DEL",
};

export function lineaDe(posicion: Posicion | null): Linea | null {
  return posicion ? LINEA_DE[posicion] : null;
}

const CENTRO: Record<Posicion, readonly [number, number]> = {
  POR: [50, 92], LI: [10, 70], DFC: [50, 75], LD: [90, 70],
  MI: [10, 42], MCD: [50, 54], MC: [50, 45], MCO: [50, 30], MD: [90, 42],
  EI: [10, 18], DC: [50, 12], ED: [90, 18],
};

/** Menor distancia indica mejor encaje. Prima la línea y, a igualdad, el puesto habitual. */
export function afinidad(hueco: Hueco, jugador: Jugador): number {
  const puestos = [jugador.posicion, ...(jugador.posicionesConocidas ?? [])];
  let distancia = 300;
  for (const [indice, puesto] of puestos.entries()) {
    if (!puesto || !Object.hasOwn(CENTRO, puesto)) continue;
    const posicion = puesto as Posicion;
    const [x, y] = CENTRO[posicion];
    const otraLinea = lineaDe(posicion) === hueco.linea ? 0 : 200;
    distancia = Math.min(distancia, otraLinea + Math.hypot(hueco.x - x, hueco.y - y) + (indice ? 6 : 0));
  }
  return distancia;
}

const VACIOS = (): Huecos => Array<string | null>(11).fill(null);

/**
 * Coloca hasta once jugadores según su afinidad con los huecos del sistema.
 */
export function colocarAutomatico(sistema: Sistema, jugadores: Jugador[]): Huecos {
  return completar(sistema, VACIOS(), jugadores);
}

/**
 * Respeta lo ya colocado (quitando a quien no está en `jugadores` y los repetidos) y coloca a
 * los que faltan como `colocarAutomatico`, en los huecos que quedan libres.
 */
export function completar(sistema: Sistema, huecos: Huecos, jugadores: Jugador[]): Huecos {
  const puntos = huecosDe(sistema);
  const res = depurar(
    puntos.map((_, i) => huecos[i] ?? null),
    jugadores.map((j) => j.id),
  );
  const opciones = jugadores.flatMap((jugador) =>
    puntos.map((hueco, indice) => ({ id: jugador.id, indice, distancia: afinidad(hueco, jugador) })),
  );
  opciones.sort((a, b) => a.distancia - b.distancia);
  const colocados = new Set(res);
  for (const { id, indice } of opciones) {
    if (res[indice] !== null || colocados.has(id)) continue;
    res[indice] = id;
    colocados.add(id);
  }
  return res;
}

/** Pone al jugador en el hueco; si ya estaba en otro, ambos se intercambian. */
export function ponerEnHueco(huecos: Huecos, indice: number, jugadorId: string): Huecos {
  const res = [...huecos];
  const previo = res.indexOf(jugadorId);
  if (previo >= 0) res[previo] = res[indice] ?? null;
  res[indice] = jugadorId;
  return res;
}

export function quitarDeHueco(huecos: Huecos, indice: number): Huecos {
  const res = [...huecos];
  res[indice] = null;
  return res;
}

/** Recoloca a los mismos jugadores en el nuevo sistema. */
export function cambiarSistema(huecos: Huecos, nuevo: Sistema, jugadores: Jugador[]): Huecos {
  const porId = new Map(jugadores.map((j) => [j.id, j]));
  const presentes = huecos
    .filter((id): id is string => id !== null)
    .map((id) => porId.get(id) ?? { id, posicion: null });
  return colocarAutomatico(nuevo, presentes);
}

/** Vacía los huecos de jugadores no disponibles y los repetidos. */
export function depurar(huecos: Huecos, disponibles: readonly string[]): Huecos {
  const validos = new Set(disponibles);
  const vistos = new Set<string>();
  return huecos.map((id) => {
    if (id === null || !validos.has(id) || vistos.has(id)) return null;
    vistos.add(id);
    return id;
  });
}

/** Sistema y huecos guardados de un partido. */
export interface Colocacion {
  sistema: Sistema;
  huecos: Huecos;
}

/** `previa`: el once anunciado antes del partido. `final`: el de O Noso 11, después. */
export type MomentoColocacion = "previa" | "final";

/** Por qué no vale una colocación, o `null` si vale: sistema conocido, 11 huecos, sin repetir. */
export function errorDeColocacion(c: Colocacion): string | null {
  if (!(SISTEMAS as readonly string[]).includes(c.sistema)) return "Sistema desconocido.";
  if (!Array.isArray(c.huecos) || c.huecos.length !== huecosDe(c.sistema).length)
    return "La colocación debe tener 11 huecos.";
  const ids = c.huecos.filter((id): id is string => id !== null);
  if (ids.some((id) => typeof id !== "string" || !id)) return "Hueco no válido.";
  if (new Set(ids).size !== ids.length) return "Un jugador no puede ir en dos huecos.";
  return null;
}
