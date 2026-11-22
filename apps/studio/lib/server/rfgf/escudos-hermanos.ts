import { claveNombre, normalizarNombreEquipo } from "@santiso/domain";
import { quitarSiglasClub } from "./escudo-generico";

export function nombreParaEscudo(nombre: string) {
  return claveNombre(quitarSiglasClub(normalizarNombreEquipo(nombre, "Veteranos")));
}

export function parecidoParaEscudo(a: string, b: string) {
  if (!a || !b || a === b) return false;
  const menor = a.length <= b.length ? a : b;
  const mayor = a.length <= b.length ? b : a;
  return menor.length >= 5 && ` ${mayor} `.includes(` ${menor} `);
}
