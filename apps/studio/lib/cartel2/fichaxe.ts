/**
 * Fichaje desde la plantilla: lo que se rellena al elegir un jugador inscrito. Después todo se
 * puede seguir retocando a mano en el formulario.
 */
import { claveNombre, POSICIONES, type Posicion } from "@santiso/domain";

/** Demarcación en gallego, como el resto del cartel. */
export const POSICION_CARTEL: Record<Posicion, string> = {
  POR: "Porteiro",
  LD: "Lateral dereito",
  DFC: "Defensa central",
  LI: "Lateral esquerdo",
  MCD: "Medio centro defensivo",
  MC: "Medio centro",
  MCO: "Mediapunta",
  MD: "Interior dereito",
  MI: "Interior esquerdo",
  ED: "Extremo dereito",
  EI: "Extremo esquerdo",
  DC: "Dianteiro centro",
};

export interface JugadorFichaxe {
  id: string;
  nombre: string;
  apodo?: string | null;
  posicion?: string | null;
  foto_url?: string | null;
}

/** «Sánchez Vázquez, Iván» → ["Iván", "Sánchez Vázquez"]; «Hugo Cea Amor» → ["Hugo", "Cea Amor"]. */
function pilaYApellidos(nombre: string): [string, string] {
  const limpio = nombre.trim().replace(/\s+/g, " ");
  const coma = /^([^,]+),\s*(.+)$/.exec(limpio);
  if (coma) return [coma[2]!.trim(), coma[1]!.trim()];
  const [pila = "", ...resto] = limpio.split(" ");
  return [pila, resto.join(" ")];
}

/**
 * Campos del cartel para un jugador. Con apodo, el apodo va en grande y su nombre de pila con el
 * primer apellido en pequeño (solo el de pila si el apodo ya es ese apellido: «Ramos»); sin
 * apodo, nombre de pila en pequeño y apellidos en grande.
 */
export function fichaxeDeJugador(j: JugadorFichaxe) {
  const [pila, apellidos] = pilaYApellidos(j.nombre);
  const apodo = j.apodo?.trim() ?? "";
  const primerApellido = apellidos.split(" ")[0] ?? "";
  const posicion = POSICIONES.find((p) => p === j.posicion);
  return {
    nombre:
      apodo && claveNombre(apodo) !== claveNombre(primerApellido)
        ? [pila, primerApellido].filter(Boolean).join(" ")
        : pila,
    apellido: apodo || apellidos,
    detalle: posicion ? POSICION_CARTEL[posicion] : "",
    foto: j.foto_url || "",
  };
}
