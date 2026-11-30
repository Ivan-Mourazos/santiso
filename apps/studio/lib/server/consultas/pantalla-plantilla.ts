import "server-only";
import type { Categoria } from "@santiso/domain";
import { jugadorSeguro } from "@/lib/actas/enlazar";
import { hoyLocal } from "@/lib/jornada/semana";
import { resolverTemporada } from "../temporada";
import { partidosDelClub } from "./alineacion";
import { listarCompeticionesDeTemporada } from "./competiciones";
import { conLecturaEstadisticas, leerEstadisticasJugadores } from "./estadisticas-jugadores";
import { listarJugadores } from "./jugadores";
import { pantallaLiga } from "./liga";

export async function pantallaPlantilla(categoria: Categoria = "Senior", competicionId?: string, temporadaId?: string) {
  const temporada = await resolverTemporada(temporadaId);
  if (!temporada) return { temporada, filas: [], competiciones: [], proximo: null, disciplina: [] };
  const [plantilla, competiciones, partidos] = await Promise.all([
    listarJugadores(categoria, temporada.id),
    listarCompeticionesDeTemporada(temporada.id, categoria),
    partidosDelClub(temporada.id, "Senior", hoyLocal(), null),
  ]);
  const seleccion = competiciones.filter((c) => !competicionId || c.id === competicionId);
  const [estadisticas, ligas] = await conLecturaEstadisticas((tx) => Promise.all([
    leerEstadisticasJugadores(tx, { categoria, temporadaId: temporada.id, competicionId }),
    Promise.all(seleccion.map(async (competicion) => ({
      competicionId: competicion.id,
      liga: await pantallaLiga(competicion.id, { apodos: false }, tx),
    }))),
  ]));
  const disciplina = ligas.flatMap(({ competicionId, liga }) =>
    liga.disciplina.filter((d) => liga.propios.includes(d.equipoId)).map((d) => ({
      ...d,
      competicionId,
      ciclo: liga.ciclo,
      jugadorId: jugadorSeguro(d.persona, plantilla)?.id ?? null,
    })),
  );
  const cifras = new Map(estadisticas.filas.map((f) => [f.jugadorId, f]));
  const participaciones = estadisticas.filas.some((f) => f.convocados > 0);
  const filas = plantilla.map((jugador) => ({
    jugador,
    cifras: participaciones ? cifras.get(jugador.id) ?? null : null,
    disciplina: disciplina.filter((d) => d.jugadorId === jugador.id),
  }));
  return { temporada, filas, competiciones, proximo: partidos[0] ?? null, disciplina };
}
