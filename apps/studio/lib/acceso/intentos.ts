/** Límites compartidos por Entrar y Mi cuenta en este proceso. */
export const MAX_FALLOS = 5;
/** Lo que hay que esperar tras `MAX_FALLOS`, contado desde el último intento. */
export const ESPERA_MS = 15 * 60_000;
/** Tope de comprobaciones de contraseña por minuto entre todos los usuarios. */
export const MAX_POR_MINUTO = 60;

/**
 * Freno a quien prueba contraseñas. Cada intento se **reserva antes** de comprobar la clave,
 * así que varias peticiones a la vez no se cuelan: con `MAX_FALLOS` pendientes o fallidos, ese
 * usuario espera `ESPERA_MS`; y nadie pasa de `MAX_POR_MINUTO`. Un acierto libera sus intentos
 * y los anteriores. Vive en memoria: reiniciar el servidor lo borra (suficiente dentro de
 * Tailscale; fuera haría falta uno persistente).
 */
export function crearFreno() {
  const cuentas = new Map<string, { ultimo: number; intentos: number[] }>();
  const minuto: number[] = [];
  let secuencia = 0;
  return {
    reservar(clave: string, ahora = Date.now()) {
      while (minuto.length && ahora - minuto[0]! >= 60_000) minuto.shift();
      for (const [usuario, cuenta] of cuentas) {
        if (ahora - cuenta.ultimo >= ESPERA_MS) cuentas.delete(usuario);
      }
      const cuenta = cuentas.get(clave) ?? { ultimo: ahora, intentos: [] };
      const espera = Math.max(
        cuenta.intentos.length >= MAX_FALLOS ? cuenta.ultimo + ESPERA_MS - ahora : 0,
        minuto.length >= MAX_POR_MINUTO ? minuto[0]! + 60_000 - ahora : 0,
      );
      if (espera > 0) return { espera } as const;

      const turno = ++secuencia;
      minuto.push(ahora);
      cuenta.intentos.push(turno);
      cuenta.ultimo = ahora;
      cuentas.set(clave, cuenta);
      return {
        espera: 0,
        acierto() {
          // Un acierto lento no borra intentos que llegaron después.
          if (cuentas.get(clave) !== cuenta) return;
          cuenta.intentos = cuenta.intentos.filter((intento) => intento > turno);
          if (!cuenta.intentos.length) cuentas.delete(clave);
        },
      } as const;
    },
  };
}
