"use server";

import { schema } from "@santiso/db";
import { eq } from "drizzle-orm";
import { fallo, type Resultado } from "@/lib/resultado";
import { grupoDeEnlace } from "@/lib/rfgf/enlace";
import { soloAdmin } from "@/lib/server/acceso/permisos";
import { obtenerDb } from "@/lib/server/db";
import {
  aplicarPlanCalendario,
  leerCalendarioFederacion,
  prepararPrevia,
  previaDeCalendario,
  recordarPrevia,
  type CalendarioLeido,
  type CalendarioAplicado,
} from "@/lib/server/rfgf/calendario";
import { conCandadoRfgf } from "@/lib/server/rfgf/candado";
import { crearDescargador } from "@/lib/server/rfgf/descargador";
import {
  conResultadoDeVinculo,
  conVinculo,
  ErrorDeVinculo,
  leerVinculo,
} from "@/lib/server/rfgf/vinculo";

export type { CalendarioLeido };

export async function traerCalendarioRfgf(
  competicionId: string,
): Promise<Resultado<CalendarioLeido>> {
  const sinPermiso = await soloAdmin();
  if (sinPermiso) return sinPermiso;
  return conCandadoRfgf(
    "traer calendario",
    competicionId,
    () =>
      conResultadoDeVinculo("No se pudo preparar el calendario.", async () => {
        const { db } = await obtenerDb();
        const vinculo = await leerVinculo(db, competicionId);
        const grupo = vinculo && grupoDeEnlace(vinculo.enlace);
        if (!vinculo || !grupo)
          throw new ErrorDeVinculo("Falta un enlace válido en la temporada activa.");
        const [partido] = await db
          .select({ id: schema.partidos.id })
          .from(schema.partidos)
          .innerJoin(schema.jornadas, eq(schema.jornadas.id, schema.partidos.jornadaId))
          .where(eq(schema.jornadas.competicionId, competicionId))
          .limit(1);
        if (partido) throw new ErrorDeVinculo("Esta competición ya tiene calendario.");
        const anterior = previaDeCalendario(competicionId, vinculo.enlace);
        if (anterior?.vinculo.temporadaId === vinculo.temporadaId) return anterior;
        const calendario = await conVinculo(db, vinculo, crearDescargador(), (red) =>
          leerCalendarioFederacion(grupo, red),
        ).catch((error: unknown) => {
          throw new ErrorDeVinculo(
            `No se pudo traer el calendario: ${error instanceof Error ? error.message : "motivo desconocido"}`,
          );
        });
        const previa = await prepararPrevia(db, calendario, vinculo);
        recordarPrevia(previa);
        return previa;
      }),
    fallo,
  );
}

export async function guardarCalendario(
  competicionId: string,
  enlace: string,
  idPrevia: string,
): Promise<Resultado<CalendarioAplicado>> {
  const sinPermiso = await soloAdmin();
  if (sinPermiso) return sinPermiso;
  const previa = previaDeCalendario(competicionId, enlace);
  if (!previa || previa.id !== idPrevia)
    return fallo("La previa ha caducado. Vuelve a traer el calendario.");
  return conResultadoDeVinculo("No se pudo guardar el calendario.", () =>
    aplicarPlanCalendario(previa),
  );
}
