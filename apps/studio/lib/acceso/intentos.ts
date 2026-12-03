/** Límites compartidos por Entrar y Mi cuenta en este proceso. */
export const MAX_FALLOS = 5;
export const ESPERA_MS = 15 * 60_000;
export const MAX_POR_MINUTO = 60;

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
