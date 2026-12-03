import { salir } from "@/lib/server/acciones/acceso";

/** Cierra la sesión y vuelve a la pantalla de entrada. */
export async function cerrarSesionYSalir(avisar: (mensaje: string, tipo: "error") => void) {
  const resultado = await salir().catch(() => null);
  if (!resultado?.ok) {
    avisar(resultado?.error ?? "No se pudo confirmar el cierre de sesión. Vuelve a intentarlo.", "error");
    return;
  }
  // Carga completa a propósito: no debe quedar en memoria nada de lo que ya se había pedido.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign("/entrar");
}
