/** Evita reutilizar una versión incluso con dos escrituras en el mismo milisegundo. */
export function nuevaVersion(...anteriores: string[]) {
  return new Date(Math.max(Date.now(), ...anteriores.map((v) => Date.parse(v) + 1))).toISOString();
}
