import type { schema } from "@santiso/db";
export type Baja = Pick<
  typeof schema.bajas.$inferSelect,
  "tipo" | "zona" | "estado" | "desde" | "hasta" | "altaEn"
>;
export const tipos = {
  lesion: "Lesión",
  enfermedad: "Enfermedad",
  trabajo: "Trabajo",
  viaje: "Viaje",
  personal: "Personal",
  otra: "Otra",
};
export const zonas = {
  muscular: "Muscular",
  rodilla: "Rodilla",
  tobillo: "Tobillo",
  pie: "Pie",
  espalda: "Espalda",
  hombro_brazo: "Hombro / brazo",
  cabeza: "Cabeza",
  golpe: "Golpe",
  otra: "Otra",
};
export function activa(b: Baja, fecha: string) {
  return (
    b.desde <= fecha &&
    (!b.altaEn || fecha < b.altaEn) &&
    (b.tipo === "lesion" || !b.hasta || fecha <= b.hasta)
  );
}
export function solapadas(a: Baja, b: Baja) {
  const inicio = a.desde > b.desde ? a.desde : b.desde;
  return activa(a, inicio) && activa(b, inicio);
}
export function etiqueta(b: Baja) {
  return b.tipo === "lesion" && b.zona
    ? `${b.estado === "recuperacion" ? "Recuperación" : "Lesión"} · ${zonas[b.zona]}`
    : `Baja · ${tipos[b.tipo]}`;
}
export interface MarcaDisponibilidad {
  texto: string;
  duda: boolean;
}
export type MarcasDeBajas = Record<string, MarcaDisponibilidad>;
export function marcaBaja(b: Baja): MarcaDisponibilidad {
  return { texto: etiqueta(b), duda: b.estado === "recuperacion" };
}
export function precarga(b: Baja | undefined) {
  return b && b.estado === "baja"
    ? { estado: "ausente" as const, justificado: true, motivo: etiqueta(b) }
    : { estado: "presente" as const, justificado: false, motivo: "" };
}
export function inicioTemporada(fecha: string) {
  return Number(fecha.slice(0, 4)) - (fecha.slice(5, 7) < "07" ? 1 : 0);
}
export function resumenTemporadas(bajas: Baja[], faltas: string[], hoy: string) {
  const cursos = new Map<number, { inicio: number; dias: number; faltas: number }>();
  for (const b of bajas) {
    const fin = [
      hoy,
      b.tipo === "lesion" ? null : b.hasta,
      b.altaEn ? new Date(Date.parse(b.altaEn) - 86400000).toISOString().slice(0, 10) : null,
    ]
      .filter((s): s is string => s !== null)
      .sort()[0]!;
    for (let desde = b.desde; desde <= fin;) {
      const anio = inicioTemporada(desde);
      const limite = Math.min(Date.parse(fin), Date.UTC(anio + 1, 5, 30));
      const hasta = new Date(limite).toISOString().slice(0, 10);
      const curso = cursos.get(anio) ?? { inicio: anio, dias: 0, faltas: 0 };
      curso.dias += dias(desde, hasta);
      curso.faltas += faltas.filter((f) => desde <= f && f <= hasta).length;
      cursos.set(anio, curso);
      desde = new Date(limite + 86400000).toISOString().slice(0, 10);
    }
  }
  return [...cursos.values()].sort((a, b) => b.inicio - a.inicio);
}
export function dias(desde: string, hasta: string) {
  return Math.round((Date.parse(hasta) - Date.parse(desde)) / 86400000) + 1;
}
