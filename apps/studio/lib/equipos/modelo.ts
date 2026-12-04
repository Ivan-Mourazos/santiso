import { claveNombre } from "@santiso/domain";
import type { EquipoDto } from "@/lib/dto";

export interface InscripcionEquipo {
  id: string;
  nombre: string;
  temporadaId: string;
  temporadaNombre: string;
}
export interface EquipoCatalogo extends EquipoDto {
  competiciones: InscripcionEquipo[];
  numeroPartidos: number;
}
export interface FiltroEquipos {
  texto: string;
  soloSinEscudo: boolean;
}
export interface BorradorEquipo {
  id: string;
  nombre: string;
  /** El escudo ya tiene volumen: los carteles no le añaden relieve. */
  escudo3d: boolean;
  /** `#rrggbb` o vacío (se saca del escudo). */
  color: string;
  /** Segundo color, `#rrggbb` o vacío. Solo cuenta si hay primero. */
  color2: string;
}

export function filtrarEquipos(lista: EquipoCatalogo[], filtro: FiltroEquipos): EquipoCatalogo[] {
  const texto = claveNombre(filtro.texto);
  return lista.filter(
    (equipo) =>
      (!filtro.soloSinEscudo || !equipo.escudo_url) && claveNombre(equipo.nombre).includes(texto),
  );
}
export function borradorDeEquipo(equipo: EquipoDto | null): BorradorEquipo {
  return {
    id: equipo?.id ?? "",
    nombre: equipo?.nombre ?? "",
    escudo3d: equipo?.escudo_3d ?? false,
    color: equipo?.color ?? "",
    color2: equipo?.color_2 ?? "",
  };
}
export function formularioDeEquipo(
  borrador: BorradorEquipo,
  destino: { categoria: string; competicionId?: string },
  escudo: Blob | null,
): FormData {
  const form = new FormData();
  form.set("id", borrador.id);
  form.set("nombre", borrador.nombre);
  form.set("categoria", destino.categoria);
  form.set("escudo3d", borrador.escudo3d ? "1" : "0");
  form.set("color", borrador.color);
  form.set("color2", borrador.color ? borrador.color2 : "");
  if (destino.competicionId) form.set("competicionId", destino.competicionId);
  if (escudo) form.set("escudo", escudo);
  return form;
}

/** «Editar» de la ficha: escudo, 3D y colores. Sin nombre ni categoría: los manda la federación. */
export function formularioDeAspecto(
  aspecto: { id: string; escudo3d: boolean; color: string; color2: string },
  escudo: Blob | null,
): FormData {
  const form = new FormData();
  form.set("id", aspecto.id);
  form.set("escudo3d", aspecto.escudo3d ? "1" : "0");
  form.set("color", aspecto.color);
  form.set("color2", aspecto.color ? aspecto.color2 : "");
  if (escudo) form.set("escudo", escudo);
  return form;
}
