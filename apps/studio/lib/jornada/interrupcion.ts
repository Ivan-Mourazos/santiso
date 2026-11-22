export type RotuloInterrupcion = "Suspendido" | "Cancelado" | "Aplazado";

/** En una competición enlazada, «cancelado» representa una suspensión federativa. */
export function rotuloInterrupcion(
  estado: string | null | undefined,
  federacion: boolean,
): RotuloInterrupcion | null {
  if (estado === "aplazado") return "Aplazado";
  if (estado === "cancelado") return federacion ? "Suspendido" : "Cancelado";
  return null;
}
