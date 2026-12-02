import type { TipoEventoLiga } from "./eventos";

/** Un evento de la liga con lo que hace falta para las tablas. */
export interface EventoLiga {
  equipoId: string;
  equipo: string;
  persona: string;
  personaClave: string;
  tipo: TipoEventoLiga;
  tecnico: boolean;
  partidoId: string;
  /** Número de la jornada del partido. */
  jornada: number;
}

export interface Goleador {
  personaClave: string;
  persona: string;
  equipoId: string;
  equipo: string;
  goles: number;
  /** Puesto en la tabla; los empatados comparten puesto. */
  puesto: number;
}

/** Qué le pasa a alguien de cara al siguiente partido de su equipo. */
export type Situacion = "sancionado" | "expulsado" | "apercibido" | null;

export interface Disciplina {
  personaClave: string;
  persona: string;
  equipoId: string;
  equipo: string;
  amarillas: number;
  enCiclo: number;
  /** Rojas directas y dobles amarillas. */
  expulsiones: number;
  situacion: Situacion;
  /** La frase que explica la situación, para enseñarla tal cual. */
  motivo: string;
}

const clave = (e: Pick<EventoLiga, "equipoId" | "personaClave">) =>
  `${e.equipoId}|${e.personaClave}`;

/** Goleadores de la liga, de más a menos goles. Los goles en propia no cuentan. */
export function goleadores(eventos: readonly EventoLiga[]): Goleador[] {
  const suma = new Map<string, Omit<Goleador, "puesto">>();
  for (const e of eventos) {
    if (e.tipo !== "gol") continue;
    const fila = suma.get(clave(e));
    if (fila) fila.goles += 1;
    else
      suma.set(clave(e), {
        persona: e.persona,
        personaClave: e.personaClave,
        equipoId: e.equipoId,
        equipo: e.equipo,
        goles: 1,
      });
  }
  const orden = [...suma.values()].sort(
    (a, b) => b.goles - a.goles || a.persona.localeCompare(b.persona, "es"),
  );
  let puesto = 0;
  return orden.map((fila, i) => {
    if (i === 0 || fila.goles !== orden[i - 1]!.goles) puesto = i + 1;
    return { ...fila, puesto };
  });
}

export interface PartidoDisciplina {
  id: string;
  local: string;
  visitante: string;
  fecha: string | null;
  jornada: number;
  estado: string;
  cobertura: string;
}

/** Partidos con resultado, ya excluidas las interrupciones. Un hueco afecta al ciclo de toda la temporada. */
export function contextoDisciplina(partidos: readonly PartidoDisciplina[]) {
  const ultimosLeidos = new Map<string, PartidoDisciplina>();
  const leidos = new Set<string>();
  const pendientes = new Set<string>();
  const conFecha = new Set<string>();
  const sinFecha = new Set<string>();
  for (const p of partidos) {
    for (const equipo of [p.local, p.visitante]) {
      if (p.fecha?.trim()) conFecha.add(equipo);
      else sinFecha.add(equipo);
    }
  }
  const orden = [...partidos].sort(
    (a, b) =>
      (a.fecha ?? "").localeCompare(b.fecha ?? "") ||
      a.jornada - b.jornada ||
      a.id.localeCompare(b.id),
  );
  for (const p of orden) {
    const firme = p.estado === "finalizado" && p.cobertura === "leida";
    if (firme) leidos.add(p.id);
    for (const equipo of [p.local, p.visitante]) {
      if (firme) ultimosLeidos.set(equipo, p);
      else pendientes.add(equipo);
      if (conFecha.has(equipo) && sinFecha.has(equipo)) pendientes.add(equipo);
    }
  }
  return { ultimosLeidos, leidos, pendientes };
}

/** La doble amarilla empareja exclusivamente tarjetas del mismo jugador, equipo y partido. */
export function disciplina(
  eventos: readonly EventoLiga[],
  ciclo: number,
  contexto: ReturnType<typeof contextoDisciplina>,
): Disciplina[] {
  const personas = new Map<string, EventoLiga[]>();
  for (const e of eventos) {
    if (
      !contexto.leidos.has(e.partidoId) ||
      e.tecnico ||
      e.tipo === "gol" ||
      e.tipo === "gol_propia"
    )
      continue;
    const lista = personas.get(clave(e));
    if (lista) lista.push(e);
    else personas.set(clave(e), [e]);
  }

  const filas: Disciplina[] = [];
  for (const lista of personas.values()) {
    const { equipoId, equipo, personaClave, persona } = lista[0]!;
    const ultimo = contexto.ultimosLeidos.get(equipoId);
    const dobles = new Map<string, number>();
    for (const e of lista) {
      if (e.tipo === "doble_amarilla") dobles.set(e.partidoId, (dobles.get(e.partidoId) ?? 0) + 1);
    }
    const simples = lista.filter((e) => {
      if (e.tipo !== "amarilla") return false;
      const restantes = dobles.get(e.partidoId) ?? 0;
      if (!restantes) return true;
      dobles.set(e.partidoId, restantes - 1);
      return false;
    });
    const resto = ciclo > 0 ? simples.length % ciclo : 0;
    const completa = ciclo > 0 && simples.length > 0 && resto === 0;
    const expulsion = ultimo
      ? lista.find((e) => e.partidoId === ultimo.id && e.tipo !== "amarilla")
      : undefined;
    const cumple = Boolean(ultimo && completa && simples.some((e) => e.partidoId === ultimo.id));
    const enCiclo = cumple ? ciclo : resto;
    let situacion: Situacion = null;
    let motivo = "";
    if (expulsion && ultimo) {
      situacion = "expulsado";
      motivo =
        expulsion.tipo === "doble_amarilla"
          ? `Doble amarilla en la jornada ${ultimo.jornada}. Un partido de suspensión.`
          : `Roja directa en la jornada ${ultimo.jornada}. Al menos un partido de suspensión.`;
      if (cumple) motivo += " También completa el ciclo de amarillas.";
    } else if (cumple) {
      situacion = "sancionado";
      motivo = `${ciclo} amarillas. Se pierde el siguiente partido.`;
    } else if (ciclo > 1 && enCiclo === ciclo - 1) {
      situacion = "apercibido";
      motivo = "Con la siguiente amarilla, un partido de sanción.";
    }
    const amarillas = lista.filter((e) => e.tipo === "amarilla").length;
    filas.push({
      persona,
      personaClave,
      equipoId,
      equipo,
      amarillas,
      enCiclo,
      expulsiones: lista.length - amarillas,
      situacion,
      motivo,
    });
  }
  const peso = { expulsado: 0, sancionado: 1, apercibido: 2 } as const;
  return filas.sort(
    (a, b) =>
      (a.situacion ? peso[a.situacion] : 3) - (b.situacion ? peso[b.situacion] : 3) ||
      b.enCiclo + b.expulsiones * 2 - (a.enCiclo + a.expulsiones * 2) ||
      b.amarillas - a.amarillas ||
      a.persona.localeCompare(b.persona, "es"),
  );
}
