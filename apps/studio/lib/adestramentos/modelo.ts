import type { Posicion } from "@santiso/domain";
import { lineaDe } from "@/lib/cartel2/tactica";
import { euros, importeDeMulta, type ConceptoMulta } from "@/lib/multas/modelo";

export type Estado = "presente" | "tarde" | "ausente";
export interface Marca {
  personaClave: string;
  estado: Estado;
  justificado: boolean;
  motivo?: string | null;
}

export interface PersonaLista {
  clave: string;
  id: string;
  tipo: "jugador" | "staff";
  nombre: string;
  detalle: string;
  adestrador: boolean;
  dorsal: number | null;
  posicion: Posicion | null;
  fotoUrl: string | null;
  orden: number | null;
}

export interface MarcaPrevia {
  personaClave: string;
  estado: Estado;
  justificado: boolean;
  motivo: string | null;
  multaId: string | null;
  pagadaEn: string | null;
  multaNota: string | null;
}

export interface DiferenciaConflicto {
  clave: string;
  etiqueta: string;
  servidor: string;
  local: string;
}

export function conceptoDe(marca: Pick<Marca, "estado" | "justificado">): string | null {
  if (marca.justificado || marca.estado === "presente") return null;
  return marca.estado === "tarde"
    ? "Chegar tarde (inxustificado)"
    : "Non asistencia (inxustificada)";
}
export function cambioDe(
  antes: Pick<Marca, "estado" | "justificado"> | undefined,
  despues: Marca,
  multa: { pagadaEn: string | null } | undefined,
) {
  const cambio =
    !antes || antes.estado !== despues.estado || antes.justificado !== despues.justificado;
  if (antes && conceptoDe(antes) && conceptoDe(despues) && !multa) return "mantener";
  if (!cambio) return "mantener";
  if (multa?.pagadaEn) return "avisar";
  if (conceptoDe(despues)) return "crear";
  return "quitar";
}

const ORDEN_LINEAS = ["POR", "DEF", "MED", "DEL", "—"] as const;

/** Jugadores por línea (POR, DEF, MED, DEL, sin puesto) y dorsal; sin dorsal al final. */
export function ordenarJugadoresLista<
  T extends Pick<PersonaLista, "nombre" | "dorsal" | "posicion">,
>(jugadores: readonly T[]): T[] {
  return [...jugadores].sort((a, b) => {
    const la = ORDEN_LINEAS.indexOf(lineaDe(a.posicion) ?? "—");
    const lb = ORDEN_LINEAS.indexOf(lineaDe(b.posicion) ?? "—");
    if (la !== lb) return la - lb;
    if (a.dorsal !== b.dorsal) {
      if (a.dorsal === null) return 1;
      if (b.dorsal === null) return -1;
      return a.dorsal - b.dorsal;
    }
    return a.nombre.localeCompare(b.nombre, "es");
  });
}

/** Técnicos según su orden en la temporada y, a igualdad, por nombre. */
export function ordenarTecnicosLista<T extends Pick<PersonaLista, "nombre" | "orden">>(
  tecnicos: readonly T[],
): T[] {
  return [...tecnicos].sort((a, b) => {
    if (a.orden !== b.orden) {
      if (a.orden === null) return 1;
      if (b.orden === null) return -1;
      return a.orden - b.orden;
    }
    return a.nombre.localeCompare(b.nombre, "es");
  });
}

export function resumenBorrador(entrada: {
  marcas: readonly Marca[];
  fuera: readonly string[];
  anteriores: readonly MarcaPrevia[];
  conceptos: readonly Pick<ConceptoMulta, "id" | "importeCentimos" | "porUnidad" | "activo">[];
  vinculos: { tardeId: string | null; faltaId: string | null };
}) {
  const { marcas, fuera, anteriores, conceptos, vinculos } = entrada;
  let presentes = 0;
  let tardes = 0;
  let faltas = 0;
  let nuevas = 0;
  let importeNuevasCentimos = 0;
  let pendientesRetiran = 0;
  let cobradasRevisar = 0;

  const porPersona = new Map(anteriores.map((a) => [a.personaClave, a]));
  const enLista = new Set(marcas.map((m) => m.personaClave));
  const excluidas = new Set(fuera);

  for (const original of marcas) {
    if (original.estado === "presente") presentes++;
    else if (original.estado === "tarde") tardes++;
    else faltas++;

    const m: Marca = {
      ...original,
      justificado: original.estado === "presente" ? false : original.justificado,
      motivo: original.estado === "presente" ? null : original.motivo?.trim() || null,
    };
    const antes = porPersona.get(m.personaClave);
    const multa = antes?.multaId ? { pagadaEn: antes.pagadaEn } : undefined;
    const accion = cambioDe(antes, m, multa);

    if (antes?.multaId && antes.pagadaEn) {
      if (accion === "avisar" || antes.multaNota !== m.motivo) cobradasRevisar++;
    } else if (accion !== "mantener") {
      const nombre = conceptoDe(m);
      const conceptoId = m.estado === "tarde" ? vinculos.tardeId : vinculos.faltaId;
      const concepto = nombre ? conceptos.find((c) => c.id === conceptoId && c.activo) : undefined;
      if (concepto) {
        if (!antes?.multaId) {
          nuevas++;
          importeNuevasCentimos += importeDeMulta(concepto, 1, m.personaClave.startsWith("staff:"));
        }
      } else if (antes?.multaId) {
        pendientesRetiran++;
      }
    }
  }

  for (const antes of anteriores) {
    if (enLista.has(antes.personaClave) || !excluidas.has(antes.personaClave)) continue;
    if (antes.multaId) {
      if (antes.pagadaEn) cobradasRevisar++;
      else pendientesRetiran++;
    }
  }

  const avisosPrevia: string[] = [];
  if (nuevas > 0) {
    avisosPrevia.push(
      `${nuevas} ${nuevas === 1 ? "nueva" : "nuevas"} · ${euros(importeNuevasCentimos)}`,
    );
  }
  if (pendientesRetiran > 0) {
    avisosPrevia.push(
      `${pendientesRetiran} ${pendientesRetiran === 1 ? "pendiente se retira" : "pendientes se retiran"}`,
    );
  }
  if (cobradasRevisar > 0) {
    avisosPrevia.push(
      `${cobradasRevisar} ${cobradasRevisar === 1 ? "cobrada a revisar" : "cobradas a revisar"}`,
    );
  }

  return {
    presentes,
    tardes,
    faltas,
    nuevas,
    importeNuevasCentimos,
    pendientesRetiran,
    cobradasRevisar,
    avisosPrevia,
  };
}

function textoMarcaConflicto(m: Marca | undefined): string {
  if (!m) return "Fuera de lista";
  if (m.estado === "presente") return "Presente";
  const base = m.estado === "tarde" ? "Tarde" : "Falta";
  const just = m.justificado ? "justificada" : "sin justificar";
  const motivo = m.motivo?.trim();
  return `${base} (${just})${motivo ? ` · «${motivo}»` : ""}`;
}

function normalizarMarca(m: Marca | undefined): string {
  if (!m) return "fuera";
  if (m.estado === "presente") return "presente";
  return `${m.estado}:${m.justificado ? "1" : "0"}:${m.motivo?.trim() ?? ""}`;
}

export function diferenciasConflicto(
  local: {
    fecha: string;
    hora: string;
    nota: string;
    marcas: readonly Marca[];
  },
  servidor: {
    entrenamiento: { fecha: string; hora: string | null; nota: string | null };
    marcas: readonly {
      jugadorId: string | null;
      staffId: string | null;
      estado: Estado;
      justificado: boolean;
      motivo: string | null;
    }[];
  },
  nombres: ReadonlyMap<string, string>,
): DiferenciaConflicto[] {
  const difs: DiferenciaConflicto[] = [];
  if (servidor.entrenamiento.fecha !== local.fecha) {
    difs.push({
      clave: "fecha",
      etiqueta: "Fecha",
      servidor: servidor.entrenamiento.fecha,
      local: local.fecha || "—",
    });
  }
  const horaSrv = servidor.entrenamiento.hora?.trim() ?? "";
  const horaLoc = local.hora.trim();
  if (horaSrv !== horaLoc) {
    difs.push({
      clave: "hora",
      etiqueta: "Hora",
      servidor: horaSrv || "—",
      local: horaLoc || "—",
    });
  }
  const notaSrv = servidor.entrenamiento.nota?.trim() ?? "";
  const notaLoc = local.nota.trim();
  if (notaSrv !== notaLoc) {
    difs.push({
      clave: "nota",
      etiqueta: "Nota",
      servidor: notaSrv || "—",
      local: notaLoc || "—",
    });
  }

  const mapaServidor = new Map<string, Marca>(
    servidor.marcas.map((a) => {
      const personaClave = a.jugadorId ? `jugador:${a.jugadorId}` : `staff:${a.staffId}`;
      return [
        personaClave,
        {
          personaClave,
          estado: a.estado,
          justificado: a.justificado,
          motivo: a.motivo,
        },
      ];
    }),
  );
  const mapaLocal = new Map<string, Marca>(local.marcas.map((m) => [m.personaClave, m]));
  const claves = new Set([...mapaServidor.keys(), ...mapaLocal.keys()]);

  for (const clave of claves) {
    const mSrv = mapaServidor.get(clave);
    const mLoc = mapaLocal.get(clave);
    if (normalizarMarca(mSrv) !== normalizarMarca(mLoc)) {
      difs.push({
        clave,
        etiqueta: nombres.get(clave) ?? clave,
        servidor: textoMarcaConflicto(mSrv),
        local: textoMarcaConflicto(mLoc),
      });
    }
  }

  return difs;
}
