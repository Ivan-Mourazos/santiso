import type { ReglaClasificacion } from "@santiso/domain";

/** Una zona en pantalla: tramo continuo o lista explícita de puestos. */
export interface Fila {
  id: string;
  nombre: string;
  desde: string;
  hasta: string;
  lista?: string;
  color: string;
}

export const aFila = (r: ReglaClasificacion): Fila => ({
  id: r.id,
  nombre: r.nombre,
  desde: String(Math.min(...r.puestos)),
  hasta: String(Math.max(...r.puestos)),
  ...(Math.max(...r.puestos) - Math.min(...r.puestos) + 1 !== r.puestos.length
    ? { lista: [...r.puestos].sort((a, b) => a - b).join(", ") }
    : {}),
  color: r.color,
});

export const entero = (texto: string) => {
  const n = texto.trim() ? Number(texto) : NaN;
  return Number.isSafeInteger(n) ? n : NaN;
};

/** En tablas antiguas con solape prevalece la primera zona, también en la vista previa. */
export function zonaDePuesto<T extends { puestos: number[] }>(zonas: T[], puesto: number) {
  return zonas.find((zona) => zona.puestos.includes(puesto));
}

export function avisoSolape(zonas: { puestos: number[]; nombre: string }[]) {
  const ocupados = new Map<number, string>();
  for (const [i, zona] of zonas.entries()) {
    const nombre = zona.nombre.trim() || `Zona ${i + 1}`;
    for (const puesto of zona.puestos) {
      const anterior = ocupados.get(puesto);
      if (anterior) return `El puesto ${puesto} está en «${anterior}» y en «${nombre}».`;
      ocupados.set(puesto, nombre);
    }
  }
  return null;
}

function tramoContiene(f: Fila, puesto: number) {
  return puesto >= entero(f.desde) && puesto <= entero(f.hasta);
}

export function puestosPrevios(f: Fila, equipos: number) {
  if (f.lista !== undefined)
    return f.lista
      .split(",")
      .map(entero)
      .filter((p) => p >= 1 && p <= equipos);
  return Array.from({ length: equipos }, (_, i) => i + 1).filter((p) => tramoContiene(f, p));
}

/** Zonas válidas listas para guardar, o el primer error que se enseña. */
export function validarZonas(
  filas: Fila[],
  equipos: number,
): { zonas: ReglaClasificacion[] } | { error: string } {
  const zonas: ReglaClasificacion[] = [];
  for (const f of filas) {
    const nombre = f.nombre.trim();
    if (!nombre) return { error: "Cada zona necesita un nombre." };
    const lista = f.lista?.split(",").map(entero);
    const desde = lista ? Math.min(...lista) : entero(f.desde);
    const hasta = lista ? Math.max(...lista) : entero(f.hasta);
    if (!(desde >= 1) || !(hasta >= desde)) {
      return { error: `${nombre}: el tramo de puestos no es válido.` };
    }
    if (hasta > equipos) {
      return { error: `${nombre}: la tabla solo tiene ${equipos} puestos.` };
    }
    const puestos = lista ?? Array.from({ length: hasta - desde + 1 }, (_, i) => desde + i);
    zonas.push({ id: f.id, nombre, puestos, color: f.color });
  }
  const error = avisoSolape(zonas);
  return error ? { error } : { zonas };
}
