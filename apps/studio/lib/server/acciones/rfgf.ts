"use server";

import { schema, type Db } from "@santiso/db";
import { CATEGORIAS, esValorDe } from "@santiso/domain";
import { aliasedTable, and, asc, eq, inArray, ne, or, sql } from "drizzle-orm";
import { capturar, fallo, type Resultado } from "@/lib/resultado";
import { grupoDeEnlace, urlActaPdf } from "@/lib/rfgf/enlace";
import { previaDeCalendario, olvidarPrevia } from "@/lib/server/rfgf/calendario";
import { conResultadoDeVinculo, ErrorDeVinculo, exigirGrupoLibre, mismoGrupo, type Vinculo } from "@/lib/server/rfgf/vinculo";
import { obtenerDb } from "@/lib/server/db";
import { avisoRfgfOcupada, conCandadoRfgf } from "@/lib/server/rfgf/candado";
import { crearDescargador } from "@/lib/server/rfgf/descargador";
import { sincronizarCompeticion, sincronizarTodo } from "@/lib/server/rfgf/sincronizar";
import {
  competicionesFederacion,
  detalleFederacion,
  estadoFederacion,
  type EstadoFederacion,
} from "@/lib/server/rfgf/estado";
import {
  actualizarClasificacion,
  traerActa,
  traerActaPorCodigo,
  traerCifrasDeJugador,
  traerCifrasDeJugadorSinCandado,
  traerCifrasJugadores,
  traerHorarios,
  traerJornada,
  type ResumenPeticionRfgf,
  type ResultadoClasificacionRfgf,
} from "@/lib/server/rfgf/demanda";
import {
  estadoHistorico,
  traerTemporadaHistorica,
  type ResumenHistoricoRfgf,
} from "@/lib/server/rfgf/historico";
import { contarEscudosPropuestos } from "@/lib/server/rfgf/escudos";
import { soloAdmin } from "@/lib/server/acceso/permisos";
import { codigosDeJugador } from "@/lib/server/rfgf/jugadores";
import { pedirPartidosHistoricos } from "@/lib/server/rfgf/historico-partidos";
import {
  elegirClubDeEquipo,
  equiposPorEnlazar,
  traerClubes,
  type EquipoPorEnlazar,
  type ResumenClubesRfgf,
} from "@/lib/server/rfgf/clubes";

export interface ActaPorRevisar {
  codActa: string;
  partidoId: string | null;
  competicionId: string;
  partido: string;
  motivo: string;
  /** `acta`: el acta del Santiso no se pudo guardar. `datos`: faltan goles y tarjetas. `red`: no llegó. */
  tipo: "acta" | "datos" | "red";
  /** El PDF del acta en la web de la federación, para verla. */
  enlace: string;
}

export interface CompeticionRfgf {
  competicionId: string;
  nombre: string;
  categoria: string;
  /** Vacío si la competición no está enlazada con la federación. */
  enlace: string;
  /** ISO de la última comprobación, o `null`. */
  comprobadoEn: string | null;
  /** Lo último que se trajo, en una frase. */
  resumen: string;
  revisar: ActaPorRevisar[];
}

function leerActasFederacion(db: Db, competiciones: string[], actualId?: string) {
  if (!competiciones.length) return Promise.resolve([]);
  const pendiente = or(
    and(
      eq(schema.rfgfActas.estado, "revisar"),
      // Deja de estar pendiente en cuanto el partido tiene su acta, venga de donde venga.
      sql`not exists (select 1 from ${schema.partidoParticipaciones} where ${schema.partidoParticipaciones.partidoId} = ${schema.rfgfActas.partidoId})`,
    ),
    eq(schema.rfgfActas.estado, "error"),
    ne(schema.rfgfActas.aviso, ""),
  );
  const local = aliasedTable(schema.equipos, "local");
  const visitante = aliasedTable(schema.equipos, "visitante");
  return db
    .select({
      codActa: schema.rfgfActas.codActa,
      competicionId: schema.rfgfActas.competicionId,
      detalle: schema.rfgfActas.detalle,
      partidoId: schema.rfgfActas.partidoId,
      pendiente: sql`(${pendiente})`.mapWith(Boolean),
      aviso: schema.rfgfActas.aviso,
      estado: schema.rfgfActas.estado,
      local: local.nombre,
      visitante: visitante.nombre,
    })
    .from(schema.rfgfActas)
    .leftJoin(schema.partidos, eq(schema.partidos.id, schema.rfgfActas.partidoId))
    .leftJoin(local, eq(local.id, schema.partidos.equipoLocalId))
    .leftJoin(visitante, eq(visitante.id, schema.partidos.equipoVisitanteId))
    .where(
      and(
        inArray(schema.rfgfActas.competicionId, competiciones),
        or(pendiente, actualId ? eq(schema.rfgfActas.competicionId, actualId) : undefined),
      ),
    )
    .orderBy(asc(schema.rfgfActas.actualizadoEn), asc(schema.rfgfActas.codActa));
}

function resumirCompeticiones(
  competiciones: Awaited<ReturnType<typeof competicionesFederacion>>,
  actas: Awaited<ReturnType<typeof leerActasFederacion>>,
): CompeticionRfgf[] {
  const pendientes = actas.filter((p) => p.pendiente);
  return competiciones.map((c) => ({
    competicionId: c.id,
    nombre: c.nombre,
    categoria: c.categoria,
    enlace: c.enlace ?? "",
    comprobadoEn: c.comprobadoEn ?? null,
    resumen: c.resumen ?? "",
    revisar: pendientes
      .filter((p) => p.competicionId === c.id)
      .map((p) => {
        const grupo = grupoDeEnlace(c.enlace ?? "");
        // En un fallo de red el cruce va delante del motivo: aún no se casó con un partido.
        const [cruce, ...resto] = p.estado === "error" ? p.detalle.split(": ") : [];
        return {
          codActa: p.codActa,
          partidoId: p.partidoId,
          competicionId: c.id,
          partido:
            p.local && p.visitante
              ? `${p.local} – ${p.visitante}`
              : cruce && resto.length
                ? cruce
                : "Partido sin identificar",
          motivo: p.estado === "error" ? resto.join(": ") || p.detalle : p.aviso || p.detalle,
          tipo:
            p.estado === "error"
              ? ("red" as const)
              : p.estado === "revisar"
                ? ("acta" as const)
                : ("datos" as const),
          enlace: grupo ? urlActaPdf(grupo, p.codActa) : "",
        };
      }),
  }));
}

export async function cargarEstadoRfgf(): Promise<Resultado<CompeticionRfgf[]>> {
  return capturar("No se pudo cargar el estado de la federación.", async () => {
    const { db } = await obtenerDb();
    const competiciones = await competicionesFederacion(db, eq(schema.temporadas.activa, true));
    return resumirCompeticiones(
      competiciones,
      await leerActasFederacion(
        db,
        competiciones.map((c) => c.id),
      ),
    );
  });
}

export async function cargarPantallaFederacion(categoria: string, competicionId: string | null) {
  if (!esValorDe(CATEGORIAS, categoria)) return fallo("Categoría no válida.");
  return capturar("No se pudo cargar el estado de la federación.", async () => {
    const { db } = await obtenerDb();
    const [competiciones, sinPermiso] = await Promise.all([
      competicionesFederacion(
        db,
        and(eq(schema.temporadas.activa, true), eq(schema.competiciones.categoria, categoria))!,
      ),
      soloAdmin(),
    ]);
    const actual =
      competiciones.find((c) => c.id === competicionId) ??
      competiciones.find((c) => c.enlace) ??
      competiciones[0];
    const [actas, porDecidir] = await Promise.all([
      leerActasFederacion(
        db,
        competiciones.map((c) => c.id),
        actual?.id,
      ),
      sinPermiso ? null : contarEscudosPropuestos(db),
    ]);
    const detalle = actual
      ? await detalleFederacion(
          db,
          actual,
          actas.filter((a) => a.competicionId === actual.id),
        )
      : null;
    return {
      competiciones: resumirCompeticiones(competiciones, actas),
      actualId: actual?.id ?? null,
      estado: detalle?.estado ?? null,
      previa: !sinPermiso && actual?.enlace && detalle?.estado.jornadas.every((j) => !j.partidos) ? previaDeCalendario(actual.id, actual.enlace) : null,
      jugadores: sinPermiso ? [] : (detalle?.jugadores ?? []),
      porDecidir,
    };
  });
}

/** Enlaza una competición con su calendario en la federación. Vacío = dejar de sincronizarla. */
export async function guardarEnlaceRfgf(
  competicionId: string,
  enlace: string,
): Promise<Resultado<null>> {
  const sinPermiso = await soloAdmin();
  if (sinPermiso) return sinPermiso;
  return conCandadoRfgf(
    "cambio de enlace",
    competicionId,
    async () => {
      const texto = enlace.trim();
      const { db } = await obtenerDb();
      if (!texto) {
        return capturar("No se pudo quitar el enlace.", async () => {
          await db
            .delete(schema.rfgfCompeticiones)
            .where(eq(schema.rfgfCompeticiones.competicionId, competicionId));
          olvidarPrevia(competicionId);
          return null;
        });
      }
      const grupo = grupoDeEnlace(texto);
      if (!grupo) {
        return fallo(
          "Ese enlace no vale. Pega el del calendario o el de una jornada de la competición en futgal.es.",
        );
      }
      return conResultadoDeVinculo("No se pudo guardar el enlace.", async () => {
        await db.transaction(async tx => {
          await exigirGrupoLibre(tx, grupo, competicionId);
          const [previo] = await tx.select({ enlace: schema.rfgfCompeticiones.enlace })
            .from(schema.rfgfCompeticiones).where(eq(schema.rfgfCompeticiones.competicionId, competicionId));
          const conservaGrupo = previo && mismoGrupo(grupoDeEnlace(previo.enlace), grupo);
          await tx.insert(schema.rfgfCompeticiones)
            .values({ competicionId, enlace: texto })
            .onConflictDoUpdate({
              target: schema.rfgfCompeticiones.competicionId,
              set: { enlace: texto, ...(conservaGrupo ? {} : { clasificacion: null }) },
            });
        });
        olvidarPrevia(competicionId);
        return null;
      });
    },
    fallo,
  );
}

/** Mira ahora mismo la federación, sin esperar a la siguiente comprobación periódica. */
export async function comprobarRfgfAhora(): Promise<Resultado<string>> {
  const sinPermiso = await soloAdmin();
  if (sinPermiso) return sinPermiso;
  const aviso = avisoRfgfOcupada();
  if (aviso) return fallo(aviso);
  return capturar("No se pudo consultar la federación.", async () => {
    // A mano se trae todo: resultados, horarios y dos jornadas atrasadas de goles y tarjetas.
    const resumenes = await sincronizarTodo(crearDescargador(), new Date(), false, true);
    if (resumenes.length === 0)
      return "No hay competiciones enlazadas.";
    const actas = resumenes.reduce((n, r) => n + r.actas, 0);
    const resultados = resumenes.reduce((n, r) => n + r.resultados, 0);
    const horarios = resumenes.reduce((n, r) => n + r.horarios.length, 0);
    const revisar = resumenes.reduce((n, r) => n + r.revisar.length, 0);
    const errores = resumenes.reduce((n, r) => n + r.errores.length, 0);
    if (!actas && !resultados && !horarios && !revisar && !errores) {
      return "Sin novedades en la federación.";
    }
    return [
      actas ? `${actas} acta${actas > 1 ? "s" : ""}` : "",
      resultados ? `${resultados} resultado${resultados > 1 ? "s" : ""}` : "",
      horarios ? `${horarios} horario${horarios > 1 ? "s" : ""} al día` : "",
      revisar ? `${revisar} por revisar` : "",
      errores ? `${errores} con error` : "",
    ]
      .filter(Boolean)
      .join(" · ");
  });
}

/**
 * Justo después de crear equipos y partidos: horarios, resultados y actas de lo más próximo.
 * El resto llega solo en las siguientes pasadas, para no saturar a la federación.
 */
export async function completarCompeticionRfgf(vinculo: Vinculo): Promise<Resultado<string>> {
  const sinPermiso = await soloAdmin();
  if (sinPermiso) return sinPermiso;
  const aviso = avisoRfgfOcupada();
  if (aviso) return fallo(aviso);
  return conResultadoDeVinculo("No se pudo completar la competición.", async () => {
    const r = await sincronizarCompeticion(
      vinculo.competicionId,
      crearDescargador(),
      new Date(),
      false,
      true,
      vinculo,
    );
    if (!r) throw new ErrorDeVinculo("No se pudo completar la competición con ese enlace.");
    if (r.errores.length) throw new ErrorDeVinculo(r.errores.join(" · "));
    const partes = [
      r.resultados ? `${r.resultados} resultado${r.resultados > 1 ? "s" : ""}` : "",
      r.actas ? `${r.actas} acta${r.actas > 1 ? "s" : ""}` : "",
      r.horarios.length ? `${r.horarios.length} horario${r.horarios.length > 1 ? "s" : ""}` : "",
    ].filter(Boolean);
    return partes.join(" · ") || "Lo demás llegará en las siguientes pasadas.";
  });
}

/** Reintenta el acta concreta; el apunte sigue visible mientras quede algo por resolver. */
export async function reintentarActaRfgf(codActa: string): Promise<Resultado<ResumenPeticionRfgf>> {
  const sinPermiso = await soloAdmin();
  if (sinPermiso) return sinPermiso;
  const { db } = await obtenerDb();
  const [acta] = await db
    .select({ competicionId: schema.rfgfActas.competicionId, partidoId: schema.rfgfActas.partidoId })
    .from(schema.rfgfActas)
    .where(
      and(
        eq(schema.rfgfActas.codActa, codActa),
        or(
          inArray(schema.rfgfActas.estado, ["revisar", "error"]),
          ne(schema.rfgfActas.aviso, ""),
        ),
      ),
    );
  if (!acta) return fallo("El acta ya no está pendiente de revisión.");
  return capturar("No se pudo reintentar el acta.", () =>
    acta.partidoId
      ? traerActa(acta.competicionId, acta.partidoId, crearDescargador())
      : traerActaPorCodigo(acta.competicionId, codActa, crearDescargador()),
  );
}

/** Lectura local: obtenerDb comprueba la sesión, sin exigir rol de administrador. */
export async function cargarEstadoFederacion(
  competicionId: string,
): Promise<Resultado<EstadoFederacion | null>> {
  return capturar("No se pudo cargar el estado de la federación.", () =>
    estadoFederacion(competicionId),
  );
}

export async function traerJornadaRfgf(
  competicionId: string,
  numero: number,
): Promise<Resultado<ResumenPeticionRfgf>> {
  const sinPermiso = await soloAdmin();
  if (sinPermiso) return sinPermiso;
  return capturar("No se pudo traer la jornada de la federación.", () =>
    traerJornada(competicionId, numero, crearDescargador()),
  );
}

export async function traerActaRfgf(
  competicionId: string,
  partidoId: string,
): Promise<Resultado<ResumenPeticionRfgf>> {
  const sinPermiso = await soloAdmin();
  if (sinPermiso) return sinPermiso;
  return capturar("No se pudo traer el acta de la federación.", () =>
    traerActa(competicionId, partidoId, crearDescargador()),
  );
}

export async function traerHorariosRfgf(
  competicionId: string,
): Promise<Resultado<ResumenPeticionRfgf>> {
  const sinPermiso = await soloAdmin();
  if (sinPermiso) return sinPermiso;
  return capturar("No se pudieron traer los horarios de la federación.", () =>
    traerHorarios(competicionId, crearDescargador()),
  );
}

export async function traerCifrasJugadoresRfgf(
  competicionId: string,
): Promise<Resultado<ResumenPeticionRfgf>> {
  const sinPermiso = await soloAdmin();
  if (sinPermiso) return sinPermiso;
  return capturar("No se pudieron traer las cifras de los jugadores.", () =>
    traerCifrasJugadores(competicionId, crearDescargador()),
  );
}

/** Las cifras oficiales de un jugador concreto, por su código en la federación. */
export async function traerCifrasDeJugadorRfgf(
  competicionId: string,
  codigo: string,
): Promise<Resultado<ResumenPeticionRfgf>> {
  const sinPermiso = await soloAdmin();
  if (sinPermiso) return sinPermiso;
  return capturar("No se pudieron traer las cifras de ese jugador.", () =>
    traerCifrasDeJugador(competicionId, codigo, crearDescargador()),
  );
}

/**
 * Las cifras oficiales de esta temporada de un jugador de la plantilla, desde su ficha: una
 * petición por competición en la que salga (normalmente una). Devuelve en cuántas se leyó.
 */
export async function traerCifrasDelJugadorRfgf(jugadorId: string): Promise<Resultado<number>> {
  const sinPermiso = await soloAdmin();
  if (sinPermiso) return sinPermiso;
  return conCandadoRfgf("traer cifras", null, () =>
    capturar("No se pudieron traer sus cifras de la federación.", async () => {
      const descargador = crearDescargador();
      let leidas = 0;
      for (const { competicionId, codigo } of await codigosDeJugador(jugadorId)) {
        const r = await traerCifrasDeJugadorSinCandado(competicionId, codigo, descargador);
        if (r.errores.length) throw new Error(r.errores[0]);
        if (r.avisos.length && !r.jugadores) throw new Error(r.avisos[0]);
        leidas += r.jugadores;
      }
      return leidas;
    }), fallo);
}

export async function actualizarClasificacionRfgf(
  competicionId: string,
): Promise<Resultado<ResultadoClasificacionRfgf>> {
  const sinPermiso = await soloAdmin();
  if (sinPermiso) return sinPermiso;
  const aviso = avisoRfgfOcupada();
  if (aviso) return fallo(aviso);
  return capturar("No se pudo actualizar la clasificación oficial.", () =>
    actualizarClasificacion(competicionId, crearDescargador()),
  );
}

export async function cargarEstadoHistoricoRfgf(): Promise<
  Resultado<Awaited<ReturnType<typeof estadoHistorico>>>
> {
  const sinPermiso = await soloAdmin();
  if (sinPermiso) return sinPermiso;
  return capturar("No se pudo cargar el estado de las temporadas pasadas.", () =>
    estadoHistorico(),
  );
}

export async function traerTemporadaHistoricaRfgf(
  codGrupo: string,
): Promise<Resultado<ResumenHistoricoRfgf>> {
  const sinPermiso = await soloAdmin();
  if (sinPermiso) return sinPermiso;
  return capturar("No se pudo avanzar en esa temporada pasada.", () =>
    traerTemporadaHistorica(codGrupo, crearDescargador()),
  );
}

export async function pedirPartidosHistoricosRfgf(codGrupo: string): Promise<Resultado<null>> {
  const sinPermiso = await soloAdmin();
  if (sinPermiso) return sinPermiso;
  return capturar("No se pudieron encolar los partidos de esa temporada.", async () => {
    await pedirPartidosHistoricos(codGrupo);
    return null;
  });
}

/** Baja el listado de clubes de la federación (una petición) y enlaza los equipos inequívocos. */
export async function traerClubesRfgf(): Promise<Resultado<ResumenClubesRfgf>> {
  const sinPermiso = await soloAdmin();
  if (sinPermiso) return sinPermiso;
  return capturar("No se pudo traer el listado de clubes de la federación.", () =>
    traerClubes(crearDescargador()),
  );
}

/** Los equipos sin club con candidatos para elegir. Solo lee, pero es cosa del administrador. */
export async function cargarEquiposPorEnlazarRfgf(): Promise<Resultado<EquipoPorEnlazar[]>> {
  const sinPermiso = await soloAdmin();
  if (sinPermiso) return sinPermiso;
  return capturar("No se pudieron cargar los equipos sin club.", () => equiposPorEnlazar());
}

/** Enlaza a mano un equipo con su club de la federación; `null` lo deja sin club para siempre. */
export async function enlazarEquipoConClubRfgf(
  equipoId: string,
  codigo: string | null,
): Promise<Resultado<null>> {
  const sinPermiso = await soloAdmin();
  if (sinPermiso) return sinPermiso;
  if (codigo !== null && !/^\d{1,12}$/u.test(codigo)) return fallo("Código de club no válido.");
  return capturar("No se pudo enlazar el equipo con su club.", async () => {
    await elegirClubDeEquipo(equipoId, codigo);
    return null;
  });
}
