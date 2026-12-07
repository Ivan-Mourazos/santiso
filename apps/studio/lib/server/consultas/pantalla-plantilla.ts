import "server-only";
import { leerBajasDePlantilla } from "./bajas";
import { activa, marcaBaja, dias } from "@/lib/bajas/modelo";
import { obtenerDb } from "../db";
import type { Db, TransaccionDb } from "@santiso/db";
import type { Categoria } from "@santiso/domain";
import { jugadorSeguro } from "@/lib/actas/enlazar";
import type { JugadorDto } from "@/lib/dto";
import { hoyLocal } from "@/lib/jornada/semana";
import { resolverTemporada } from "../temporada";
import { partidosDelClub } from "./alineacion";
import { listarCompeticionesDeTemporada } from "./competiciones";
import { conLecturaEstadisticas, leerEstadisticasJugadores } from "./estadisticas-jugadores";
import { listarJugadores } from "./jugadores";
import { pantallaLiga } from "./liga";

export async function pantallaPlantilla(
  categoria: Categoria = "Senior",
  competicionId?: string,
  temporadaId?: string,
) {
  const temporada = await resolverTemporada(temporadaId);
  if (!temporada)
    return {
      temporada,
      filas: [],
      sinInscripcion: [],
      competiciones: [],
      proximo: null,
      disciplina: [],
      disciplinaPendiente: false,
    };
  const [plantilla, competiciones, partidos] = await Promise.all([
    listarJugadores(categoria, temporada.id),
    listarCompeticionesDeTemporada(temporada.id, categoria),
    categoria === "Senior" ? partidosDelClub(temporada.id, categoria, hoyLocal(), null) : [],
  ]);
  const seleccion = competiciones.filter((c) => !competicionId || c.id === competicionId);
  const [estadisticas, { disciplina, disciplinaPendiente }] = await conLecturaEstadisticas((tx) =>
    Promise.all([
      leerEstadisticasJugadores(tx, { categoria, temporadaId: temporada.id, competicionId }),
      disciplinaDeCompeticiones(seleccion, plantilla, tx),
    ]),
  );
  const cifras = new Map(estadisticas.filas.map((f) => [f.jugadorId, f]));

  const hoy = hoyLocal();
  const { db } = await obtenerDb();
  const bajas = await leerBajasDePlantilla(
    db,
    plantilla.map((j) => j.id),
  );
  const actuales = new Map(
    bajas
      .filter((b) => activa(b, hoy))
      .map(
        (b) =>
          [
            b.jugadorId,
            {
              ...marcaBaja(b),
              desde: b.desde,
              dias: dias(b.desde, hoy),
              hasta: b.hasta,
              lesion: b.tipo === "lesion",
              superada: b.tipo === "lesion" && !!b.hasta && b.hasta < hoy,
              nota: b.nota,
            },
          ] as const,
      ),
  );
  const filas = plantilla.map((jugador) => {
    const fila = cifras.get(jugador.id);
    const tarjetas = disciplina.filter((d) => d.jugadorId === jugador.id);
    const amarillas = tarjetas.reduce((n, d) => n + d.amarillas, 0);
    const rojas = tarjetas.reduce((n, d) => n + d.expulsiones, 0);
    const participa = Boolean(fila?.convocados);
    const hayDatos =
      participa ||
      fila?.goles ||
      fila?.golesPropia ||
      fila?.amarillas ||
      fila?.rojas ||
      tarjetas.length;
    return {
      jugador,
      baja: actuales.get(jugador.id),
      disciplina: tarjetas,
      cifras: hayDatos
        ? {
            convocados: participa ? fila!.convocados : null,
            partidosJugados: participa ? fila!.partidosJugados : null,
            titularidades: participa ? fila!.titularidades : null,
            goles: participa || fila?.goles ? fila!.goles : null,
            golesPropia: participa || fila?.golesPropia ? fila!.golesPropia : null,
            amarillas:
              participa || tarjetas.length || fila?.amarillas
                ? Math.max(amarillas, fila?.amarillas ?? 0)
                : null,
            rojas:
              participa || tarjetas.length || fila?.rojas
                ? Math.max(rojas, fila?.rojas ?? 0)
                : null,
          }
        : null,
    };
  });
  return {
    temporada,
    filas,
    sinInscripcion: estadisticas.filas.filter((fila) => fila.inscripcionAusente),
    competiciones,
    proximo: partidos[0] ?? null,
    disciplina,
    disciplinaPendiente,
  };
}

async function disciplinaDeCompeticiones(
  competiciones: { id: string }[],
  plantilla: JugadorDto[],
  lectura?: Db | TransaccionDb,
) {
  const ligas = await Promise.all(
    competiciones.map(async ({ id: competicionId }) => ({
      competicionId,
      liga: await pantallaLiga(competicionId, { apodos: false }, lectura),
    })),
  );
  const disciplina = ligas.flatMap(({ competicionId, liga }) =>
    liga.disciplina
      .filter((d) => liga.propios.includes(d.equipoId))
      .map((d) => ({
        ...d,
        competicionId,
        ciclo: liga.ciclo,
        jugadorId: jugadorSeguro(d.persona, plantilla)?.id ?? null,
      })),
  );
  return {
    disciplina,
    disciplinaPendiente: ligas.some(({ liga }) =>
      liga.propios.some((id) => liga.equiposPendientes.includes(id)),
    ),
  };
}

export async function avisosDisciplinaJugador(temporadaId: string, jugadorId: string) {
  const [plantilla, competiciones] = await Promise.all([
    listarJugadores("Senior", temporadaId),
    listarCompeticionesDeTemporada(temporadaId, "Senior"),
  ]);
  const { disciplina } = await disciplinaDeCompeticiones(competiciones, plantilla);
  return disciplina
    .filter((d) => d.jugadorId === jugadorId && d.situacion)
    .map(({ competicionId, situacion, motivo, enCiclo, ciclo }) => ({
      competicionId,
      situacion,
      motivo,
      enCiclo,
      ciclo,
    }));
}
