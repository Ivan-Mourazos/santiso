import { rotuloInterrupcion } from "./interrupcion";
import { enSemana, esDia, semanaDe } from "./semana";

export interface PartidoComparable {
  estado: string;
  fecha: string | null;
  golesSantiso: number | null;
  golesRival: number | null;
  directoEstado?: string | null;
}

export interface PartidoConEstado extends PartidoComparable {
  federacion: boolean;
  santisoLocal: boolean;
  motivoProvisional: "sin_acta_oficial" | null;
  cobertura?: "leida" | "solo_marcador" | "revisar" | "desconocida";
}

/** Hora de pared local, igual que las fechas guardadas en el calendario. */
export function momentoLocal(ahora = new Date()) {
  const n = (v: number) => String(v).padStart(2, "0");
  return `${ahora.getFullYear()}-${n(ahora.getMonth() + 1)}-${n(ahora.getDate())}T${n(ahora.getHours())}:${n(ahora.getMinutes())}`;
}

/** Veteranos no hace convocatoria ni once: solo el Senior prepara el partido así. */
export function preparaConvocatoria(categoria: string) {
  return categoria !== "Veteranos";
}

/** Límite local de las dos horas de juego, también cuando el partido cruza medianoche. */
export function corteDeJuego(ahora: string) {
  const corte = new Date(ahora);
  corte.setMinutes(corte.getMinutes() - 120);
  return momentoLocal(corte);
}

/** Incluye el descanso entre partes y descarta relojes antiguos que quedaron abiertos. */
export function directoEnCurso(p: PartidoComparable, ahora: string) {
  const hoy = ahora.slice(0, 10);
  if (p.fecha) {
    const dia = p.fecha.slice(0, 10);
    if (dia > hoy || (dia < hoy && p.fecha < corteDeJuego(ahora))) return false;
  }
  return (
    p.estado === "en_juego" ||
    (!tieneResultado(p) &&
      p.estado !== "finalizado" &&
      (p.directoEstado === "primera" ||
        p.directoEstado === "descanso" ||
        p.directoEstado === "segunda"))
  );
}

export function tieneResultado(p: { golesSantiso: number | null; golesRival: number | null }) {
  return p.golesSantiso !== null && p.golesRival !== null;
}

/**
 * El marcador como se escribe en el fútbol: goles del local, goles del visitante, y delante lo
 * que significó para el Santiso. «3–8 Santiso / rival» se leía al revés tras perder 8–3 fuera.
 */
export function marcador(p: {
  estado: string;
  federacion: boolean;
  santisoLocal: boolean;
  golesSantiso: number | null;
  golesRival: number | null;
}) {
  if (rotuloInterrupcion(p.estado, p.federacion)) return null;
  if (p.golesSantiso === null || p.golesRival === null) return null;
  const cifras = p.santisoLocal
    ? `${p.golesSantiso}–${p.golesRival}`
    : `${p.golesRival}–${p.golesSantiso}`;
  const desenlace =
    p.golesSantiso > p.golesRival
      ? "Victoria"
      : p.golesSantiso < p.golesRival
        ? "Derrota"
        : "Empate";
  return { cifras, desenlace };
}

/** Pasar la hora de inicio no significa que el partido haya terminado: concede dos horas. */
export function trasPartido(p: PartidoComparable, ahora: string) {
  if (p.estado === "aplazado" || p.estado === "cancelado" || directoEnCurso(p, ahora)) return false;
  if (p.estado === "finalizado" || tieneResultado(p)) return true;
  if (!p.fecha) return false;
  if (!p.fecha.includes("T")) return p.fecha.slice(0, 10) < ahora.slice(0, 10);
  return p.fecha <= corteDeJuego(ahora);
}

/**
 * Estado corto del encuentro en Inicio. Nunca dice «Final» sin marcador: pasadas dos horas sin
 * resultado enseña «Pendiente de resultado» o lo que acredite la federación.
 */
export function estadoVisiblePartido(p: PartidoConEstado, ahora: string): string {
  const interrupcion = rotuloInterrupcion(p.estado, p.federacion);
  if (interrupcion) return interrupcion;
  if (directoEnCurso(p, ahora)) return "En juego";
  if (tieneResultado(p)) return p.motivoProvisional ? "Provisional" : "Final";
  if (trasPartido(p, ahora)) {
    return p.cobertura === "revisar" ? "Acta por revisar" : "Pendiente de resultado";
  }
  return p.santisoLocal ? "Casa" : "Fuera";
}

/**
 * Cuándo el último partido jugado sigue mandando sobre el próximo:
 * - Si hoy se juega el próximo, manda el de hoy.
 * - El mismo día en que se jugó el último, sigue en portada.
 * - El resto del fin de semana (p. ej. domingo tras jugar el sábado), sigue si no hay otro partido
 *   en esta misma semana. En semana doble manda el próximo. Los carteles nunca deciden la jornada.
 */
export function sigueEnMesa(
  diaUltimo: string | null | undefined,
  diaProximo: string | null | undefined,
  ahora: string,
) {
  const hoy = ahora.slice(0, 10);
  if (!diaUltimo) return false;
  const ultimoDia = diaUltimo.slice(0, 10);
  const proximoDia = diaProximo?.slice(0, 10) ?? null;
  if (proximoDia === hoy) return false;
  if (ultimoDia === hoy) return true;
  if (!esDia(hoy)) return false;
  const semana = semanaDe(hoy);
  return enSemana(ultimoDia, semana) && !enSemana(proximoDia, semana);
}

/**
 * Calendario deportivo compartido entre Inicio y Liga: prioriza el partido de hoy o el próximo en
 * semana doble, conserva el recién jugado durante su fin de semana y pasa al siguiente al abrir
 * nueva semana, sin depender de los carteles guardados.
 */
export function partidoEnMesa<T extends PartidoComparable>(
  proximo: T | null,
  ultimo: T | null,
  ahora: string,
): T | null {
  if (proximo && directoEnCurso(proximo, ahora)) return proximo;
  if (ultimo && sigueEnMesa(ultimo.fecha, proximo?.fecha, ahora)) return ultimo;
  return proximo ?? ultimo;
}

/** Enlace completo a un partido exacto dentro de Liga → Partidos. */
export function urlPartidoLiga(
  categoria: string,
  partido: { id: string; competicionId: string; jornadaNumero: number },
) {
  const params = new URLSearchParams({
    categoria,
    competicion: partido.competicionId,
    j: String(partido.jornadaNumero),
    partido: partido.id,
  });
  return `/admin/partidos?${params.toString()}`;
}

/** Acción contextual del Senior en Inicio: solo Directo el día del encuentro o con reloj activo. */
export function accionInicioSenior(
  p: PartidoConEstado & { id: string },
  categoria: string,
  ahora: string,
): { href: string; texto: string } | null {
  if (categoria !== "Senior" || rotuloInterrupcion(p.estado, p.federacion)) return null;
  const href = `/admin/directo?categoria=Senior&partido=${encodeURIComponent(p.id)}`;
  if (directoEnCurso(p, ahora)) return { href, texto: "Seguir directo" };
  if (
    p.fecha?.slice(0, 10) === ahora.slice(0, 10) &&
    !tieneResultado(p) &&
    p.estado !== "finalizado" &&
    p.directoEstado !== "final"
  ) {
    return { href, texto: "Abrir libreta" };
  }
  return null;
}
