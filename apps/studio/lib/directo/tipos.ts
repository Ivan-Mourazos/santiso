/** Tipos de la libreta en directo, compartidos por servidor y pantalla. */
import type { LadoEvento, TipoDirecto } from "@santiso/domain";
import type { ComandoReloj, RelojDirecto } from "./reloj";

export interface EventoDirecto {
  /** Lo genera el móvil: reenviar tras un corte no duplica. */
  id: string;
  /** «nota»: apunte libre, sin jugador; `lado` queda en «propio» y no se muestra. */
  tipo: TipoDirecto;
  lado: LadoEvento;
  propia: boolean;
  parte: 1 | 2;
  minuto: number | null;
  /** Jugador propio: autor, amonestado o el que entra. */
  jugadorId: string | null;
  /** Cambios: el que sale. */
  jugadorSaleId: string | null;
  dorsal: number | null;
  dorsalSale: number | null;
  nota: string;
}

export type OperacionDirecto =
  | { op: "guardar"; evento: EventoDirecto; base?: EventoDirecto | null }
  | { op: "borrar"; id: string; base?: EventoDirecto }
  | { op: "reloj"; reloj: RelojDirecto; base?: RelojDirecto; comando?: ComandoReloj };

export interface JugadorDirecto {
  id: string;
  nombre: string;
  dorsal: number | null;
}

export interface PantallaDirecto {
  partido: {
    id: string;
    categoria: string;
    local: string;
    visitante: string;
    somosLocal: boolean;
  };
  reloj: RelojDirecto;
  eventos: EventoDirecto[];
  jugadores: JugadorDirecto[];
}
