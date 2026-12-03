import type { ReglaClasificacion } from "@santiso/domain";
import { zonaDePuesto } from "@/lib/clasificacion/zonas";
import type { FilaClasificacion, PantallaClasificacion } from "@/lib/dto";
import type { FilaCartelClasificacion, RondaCartel } from "./types";

/**
 * Lo que el cartel de clasificación recibe del servidor. La liga es la misma tabla que enseña
 * Liga (`leerClasificacion`: oficial de la federación si está al día; si no, calculada con los
 * ajustes de puntos) con sus zonas; la copa, sus rondas.
 */
export type ClasificacionCartel =
  | { tipo: "liga"; filas: FilaCartelClasificacion[]; fuente: PantallaClasificacion["fuente"] }
  | { tipo: "copa"; rondas: RondaCartel[] };

/**
 * Filas de Liga en la forma del cartel. El puesto es el orden visible (como en la pantalla de
 * Liga) y la zona, la de ese puesto: el cartel no recalcula nada.
 */
export function filasDeCartel(
  filas: FilaClasificacion[],
  reglas: ReglaClasificacion[],
): FilaCartelClasificacion[] {
  return filas.map((f, i) => {
    const zona = zonaDePuesto(reglas, i + 1);
    return {
      id: f.equipoId,
      equipo_id: f.equipoId,
      posicion: i + 1,
      nombre: f.nombre,
      escudo_url: f.escudoUrl,
      pj: f.jugados,
      pg: f.ganados,
      pe: f.empatados,
      pp: f.perdidos,
      gf: f.golesFavor,
      gc: f.golesContra,
      pts: f.puntos,
      zona: zona ? { nombre: zona.nombre, color: zona.color } : null,
    };
  });
}

/** «Tabla oficial · J12» o «Calculada en el Studio»: de dónde salen los puntos del cartel. */
export function textoFuente(fuente: PantallaClasificacion["fuente"]) {
  return fuente.tipo === "oficial"
    ? `Tabla oficial de la federación, jornada ${fuente.jornada}.`
    : `Calculada en el Studio con los marcadores${fuente.ajustes.length ? " y los ajustes de puntos" : ""}. ${fuente.motivo}`.trim();
}
