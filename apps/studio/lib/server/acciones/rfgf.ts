"use server";

import { schema, type Db } from "@santiso/db";
import { CATEGORIAS, esValorDe } from "@santiso/domain";
import { aliasedTable, and, asc, eq, inArray, ne, or } from "drizzle-orm";
import { capturar, fallo, type Resultado } from "@/lib/resultado";
import { grupoDeEnlace, urlActaPdf } from "@/lib/rfgf/enlace";
import { previaDeCalendario, olvidarPrevia } from "@/lib/server/rfgf/calendario";
import {
  conResultadoDeVinculo,
  ErrorDeVinculo,
  exigirGrupoLibre,
  mismoGrupo,
  type Vinculo,
} from "@/lib/server/rfgf/vinculo";
import { obtenerDb } from "@/lib/server/db";
import { avisoRfgfOcupada, conCandadoRfgf } from "@/lib/server/rfgf/candado";
import { pendientesRepasoActas } from "../rfgf/repaso-actas";
import { leerSalud } from "../rfgf/salud";
import { crearDescargador } from "@/lib/server/rfgf/descargador";
import { sincronizarCompeticion } from "@/lib/server/rfgf/sincronizar";
import { competicionesFederacion } from "@/lib/server/rfgf/estado";
import {
  traerActa,
  traerActaPorCodigo,
  traerCifrasDeJugadorSinCandado,
  traerJornada,
  type ResumenPeticionRfgf,
} from "@/lib/server/rfgf/demanda";
import { contarEscudosPropuestos } from "@/lib/server/rfgf/escudos";
import { soloAdmin } from "@/lib/server/acceso/permisos";
import { codigosDeJugador } from "@/lib/server/rfgf/jugadores";
import {
  contarEquiposPorEnlazar,
  elegirClubDeEquipo,
  equiposPorEnlazar,
  type EquipoPorEnlazar,
} from "@/lib/server/rfgf/clubes";

export interface ActaPorRevisar {
  codActa: string;
  partidoId: string | null;
  competicionId: string;
  partido: string;
  jornada: number | null;
  fecha: string | null;
  competicion: string;
  categoria: string;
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
  partidos: number;
  diferencias: string[];
  revisar: ActaPorRevisar[];
}

function leerActasFederacion(db: Db, competiciones: string[]) {
  if (!competiciones.length) return Promise.resolve([]);
  const pendiente = or(
    eq(schema.rfgfActas.estado, "revisar"),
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
      jornada: schema.jornadas.numero,
      fecha: schema.partidos.fecha,
      aviso: schema.rfgfActas.aviso,
      estado: schema.rfgfActas.estado,
      local: local.nombre,
      visitante: visitante.nombre,
    })
    .from(schema.rfgfActas)
    .leftJoin(schema.partidos, eq(schema.partidos.id, schema.rfgfActas.partidoId))
    .leftJoin(schema.jornadas, eq(schema.jornadas.id, schema.partidos.jornadaId))
    .leftJoin(local, eq(local.id, schema.partidos.equipoLocalId))
    .leftJoin(visitante, eq(visitante.id, schema.partidos.equipoVisitanteId))
    .where(and(inArray(schema.rfgfActas.competicionId, competiciones), pendiente))
    .orderBy(asc(schema.rfgfActas.actualizadoEn), asc(schema.rfgfActas.codActa));
}

function resumirCompeticiones(
  competiciones: Awaited<ReturnType<typeof competicionesFederacion>>,
  actas: Awaited<ReturnType<typeof leerActasFederacion>>,
): CompeticionRfgf[] {
  return competiciones.map((c) => ({
    competicionId: c.id,
    nombre: c.nombre,
    categoria: c.categoria,
    enlace: c.enlace ?? "",
    comprobadoEn: c.comprobadoEn ?? null,
    resumen: c.resumen ?? "",
    partidos: c.partidos,
    diferencias: c.enlace && c.formato === "liga" ? (c.clasificacion?.diferencias ?? []) : [],
    revisar: actas
      .filter((p) => p.competicionId === c.id)
      .map((p) => {
        const grupo = grupoDeEnlace(c.enlace ?? "");
        // En un fallo de red el cruce va delante del motivo: aún no se casó con un partido.
        const [cruce, ...resto] = p.estado === "error" ? p.detalle.split(": ") : [];
        return {
          codActa: p.codActa,
          partidoId: p.partidoId,
          jornada: p.jornada,
          fecha: p.fecha,
          competicion: c.nombre,
          categoria: c.categoria,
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

export async function cargarPantallaFederacion(categoria: string, competicionId: string | null) {
  const sinPermiso = await soloAdmin();
  if (sinPermiso) return sinPermiso;
  if (!esValorDe(CATEGORIAS, categoria)) return fallo("Categoría no válida.");
  return capturar("No se pudo cargar el estado de la federación.", async () => {
    const { db } = await obtenerDb();
    const competiciones = await competicionesFederacion(
      db,
      and(eq(schema.temporadas.activa, true), eq(schema.competiciones.categoria, categoria))!,
    );
    const actual =
      competiciones.find((c) => c.id === competicionId) ??
      competiciones.find((c) => c.enlace) ??
      competiciones[0];
    const [actas, porDecidir, salud, clubes, repaso] = await Promise.all([
      leerActasFederacion(
        db,
        competiciones.filter((c) => c.enlace).map((c) => c.id),
      ),
      contarEscudosPropuestos(db),
      leerSalud(db),
      contarEquiposPorEnlazar(categoria),
      pendientesRepasoActas(),
    ]);
    return {
      competiciones: resumirCompeticiones(competiciones, actas),
      actualId: actual?.id ?? null,
      previa:
        actual?.enlace && !actual.partidos ? previaDeCalendario(actual.id, actual.enlace) : null,
      salud,
      repaso,
      clubes,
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
        await db.transaction(async (tx) => {
          await exigirGrupoLibre(tx, grupo, competicionId);
          const [previo] = await tx
            .select({ enlace: schema.rfgfCompeticiones.enlace })
            .from(schema.rfgfCompeticiones)
            .where(eq(schema.rfgfCompeticiones.competicionId, competicionId));
          const conservaGrupo = previo && mismoGrupo(grupoDeEnlace(previo.enlace), grupo);
          await tx
            .insert(schema.rfgfCompeticiones)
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

/** Repasa únicamente la competición seleccionada, dentro de la reserva de Federación. */
export async function comprobarCompeticionRfgf(competicionId: string) {
  const denegado = await soloAdmin();
  if (denegado) return denegado;
  const aviso = avisoRfgfOcupada();
  if (aviso) return fallo(aviso);
  return conResultadoDeVinculo("No se pudo comprobar la competición.", async () => {
    const resumen = await sincronizarCompeticion(
      competicionId,
      crearDescargador(),
      new Date(),
      true,
    );
    if (!resumen)
      throw new ErrorDeVinculo(avisoRfgfOcupada(true) ?? "La competición no tiene un enlace vigente.");
    return resumen;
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
      true,
      vinculo,
    );
    if (!r) throw new ErrorDeVinculo(avisoRfgfOcupada(true) ?? "No se pudo completar la competición con ese enlace.");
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
    .select({
      competicionId: schema.rfgfActas.competicionId,
      partidoId: schema.rfgfActas.partidoId,
    })
    .from(schema.rfgfActas)
    .where(
      and(
        eq(schema.rfgfActas.codActa, codActa),
        or(inArray(schema.rfgfActas.estado, ["revisar", "error"]), ne(schema.rfgfActas.aviso, "")),
      ),
    );
  if (!acta) return fallo("El acta ya no está pendiente de revisión.");
  return capturar("No se pudo reintentar el acta.", () =>
    acta.partidoId
      ? traerActa(acta.competicionId, acta.partidoId, crearDescargador())
      : traerActaPorCodigo(acta.competicionId, codActa, crearDescargador()),
  );
}

/** Toda la jornada de una vez desde Liga, para ir viendo los partidos según acaban. */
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

/**
 * Las cifras oficiales de esta temporada de un jugador de la plantilla, desde su ficha: una
 * petición por competición en la que salga (normalmente una). Devuelve en cuántas se leyó.
 */
export async function traerCifrasDelJugadorRfgf(jugadorId: string): Promise<Resultado<number>> {
  const sinPermiso = await soloAdmin();
  if (sinPermiso) return sinPermiso;
  return conCandadoRfgf(
    "traer cifras",
    null,
    () =>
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
      }),
    fallo,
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
