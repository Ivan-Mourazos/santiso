/**
 * Cola de fondo. Los turnos de Madrid (10:00 y 21:00) se reparten por último tramo atendido.
 * Después se releen las actas provisionales, propias primero y más recientes primero. Las
 * ausentes vuelven al día siguiente. El mantenimiento precede al repaso por fecha de vencimiento:
 * próximos siete días y dos últimas jornadas recientes cada día, calendario semanal, actas antiguas
 * cada cuatro semanas e histórico hasta acabar. Ajustes conserva fechas y pasos por enlace.
 * Cada unidad suelta la reserva. El transporte limita el fondo a una petición cada 20 segundos
 * y 1.500 por día de Madrid, incluidos reintentos y redirecciones.
 */
import "server-only";
import { schema, type Db } from "@santiso/db";
import { eq, like } from "drizzle-orm";
import { estaInterrumpido, tocaPasadaDiaria } from "@/lib/rfgf/plan";
import type { PartidoRfgf } from "@/lib/rfgf/jornada";
import { grupoDeEnlace } from "@/lib/rfgf/enlace";
import { aplicarPlanCalendario, leerCalendarioFederacion, prepararPrevia } from "./calendario";
import { conCandadoRfgf } from "./candado";
import { avanzarHistorico } from "./historico";
import { traerActa } from "./demanda";
import { crearDescargador, type DescargadorRfgf } from "./descargador";
import { conVinculo, leerVinculo } from "./vinculo";
import {
  horaLocal,
  partidosDeCompeticion,
  puedeHaberTerminado,
  sincronizarCompeticion,
  tratarJornada,
} from "./sincronizar";
import { PausaFederacion } from "./cuota";

const DIA = 86_400_000;
export const PRIORIDAD_REPASO = 4;
const prefijo = "rfgf:cola:";
const baseCompeticion = (id: string, enlace: string) => prefijo + id + ":" + enlace + ":";
type Marca = {
  ultima?: number;
  reintento?: number;
  turno?: number;
  pasos?: string[];
  paginas?: Record<number, { fecha: number; cruces: PartidoRfgf[] }>;
};
type Unidad = {
  tipo: "pasada" | "acta" | "jornada" | "calendario" | "historico";
  id: string;
  enlace: string;
  clave: string;
  numero: number;
  partido?: string;
  prioridad: number;
  vence: number;
  marca: Marca;
};

async function guardar(db: Db, id: string, valor: Marca) {
  await db
    .insert(schema.ajustes)
    .values({ id, valor })
    .onConflictDoUpdate({ target: schema.ajustes.id, set: { valor } });
}

export async function planCola(db: Db, ahora: Date): Promise<Unidad[]> {
  const competiciones = await db
    .select({
      id: schema.competiciones.id,
      enlace: schema.rfgfCompeticiones.enlace,
      comprobado: schema.rfgfCompeticiones.comprobadoEn,
    })
    .from(schema.rfgfCompeticiones)
    .innerJoin(
      schema.competiciones,
      eq(schema.competiciones.id, schema.rfgfCompeticiones.competicionId),
    )
    .innerJoin(schema.temporadas, eq(schema.temporadas.id, schema.competiciones.temporadaId))
    .where(eq(schema.temporadas.activa, true));
  const filas = await db
    .select()
    .from(schema.ajustes)
    .where(like(schema.ajustes.id, prefijo + "%"));
  const marcas = new Map(filas.map((f) => [f.id, f.valor as Marca]));
  const unidades: Unidad[] = [];
  const t = ahora.getTime();
  const hoy = horaLocal(ahora);
  const semana = horaLocal(new Date(t + 7 * DIA));
  const desde = horaLocal(new Date(t - 7 * DIA));
  for (const { id, enlace, comprobado } of competiciones) {
    const base = baseCompeticion(id, enlace);
    function agregar(
      tipo: Unidad["tipo"],
      numero: number,
      partido: string | undefined,
      prioridad: number,
      intervalo: number,
      orden?: number,
    ) {
      const clave = base + tipo + ":" + (partido ?? numero);
      let marca = marcas.get(clave) ?? {};
      // Una comprobación manual pudo completar la pasada entre dos unidades del trabajador.
      if (tipo === "pasada" && marca.turno && comprobado && Date.parse(comprobado) >= marca.turno)
        marca = {};
      const vence = (marca.ultima ?? 0) + intervalo;
      if ((marca.reintento ?? 0) > t || vence > t) return;
      unidades.push({
        tipo,
        id,
        enlace,
        clave,
        marca,
        numero,
        partido,
        prioridad,
        vence: orden ?? vence,
      });
    }
    if (tocaPasadaDiaria(ahora, comprobado ? new Date(comprobado) : null)) {
      agregar("pasada", 0, undefined, 0, 0);
    }
    const partidos = await partidosDeCompeticion(id, db);
    agregar("calendario", 0, undefined, PRIORIDAD_REPASO, 7 * DIA);
    const recientes = [
      ...new Set(
        partidos.filter((p) => p.conMarcador && p.fecha && p.fecha <= hoy).map((p) => p.jornada),
      ),
    ]
      .sort((a, b) => b - a)
      .slice(0, 2);
    const jornadas = new Map<number, typeof partidos>();
    for (const partido of partidos) {
      const jornada = jornadas.get(partido.jornada);
      if (jornada) jornada.push(partido);
      else jornadas.set(partido.jornada, [partido]);
    }
    for (const [numero, jornada] of jornadas) {
      const proxima = jornada.some(
        (p) => p.fecha && p.fecha.slice(0, 10) >= hoy.slice(0, 10) && p.fecha <= semana,
      );
      const reciente =
        recientes.includes(numero) &&
        jornada.some((p) => p.conMarcador && p.fecha && p.fecha >= desde && p.fecha <= hoy);
      agregar("jornada", numero, undefined, PRIORIDAD_REPASO, (proxima || reciente ? 1 : 7) * DIA);
      for (const p of jornada) {
        const finalizado = p.estado === "finalizado" || p.conMarcador;
        if (!finalizado || estaInterrumpido(p) || !puedeHaberTerminado(p.fecha, ahora)) continue;
        if (!p.conEventos) {
          agregar("acta", numero, p.id, p.propio ? 1 : 2, 0, -(Date.parse(p.fecha ?? "") || 0));
        } else {
          agregar("acta", numero, p.id, PRIORIDAD_REPASO, (reciente ? 1 : 28) * DIA);
        }
      }
    }
  }
  if (
    competiciones.length ||
    (
      await db
        .select({ id: schema.rfgfGruposHistoricos.codGrupo })
        .from(schema.rfgfGruposHistoricos)
        .limit(1)
    ).length
  ) {
    const clave = prefijo + "historico";
    const marca = marcas.get(clave) ?? {};
    const vence = marca.reintento ?? 0;
    if (vence <= t)
      unidades.push({
        tipo: "historico",
        id: "",
        enlace: "",
        clave,
        numero: 0,
        prioridad: PRIORIDAD_REPASO,
        vence,
        marca,
      });
  }
  return unidades.sort(
    (a, b) => a.prioridad - b.prioridad || a.vence - b.vence || a.clave.localeCompare(b.clave),
  );
}

export async function trabajarUnidad(
  db: Db,
  unidad: Unidad,
  ahora: Date,
  red: DescargadorRfgf = crearDescargador(3, true),
) {
  const { tipo, id, enlace, clave, marca } = unidad;
  if (tipo === "historico") {
    const paginas = await avanzarHistorico(red, ahora, 1);
    const ultima = ahora.getTime();
    await guardar(db, clave, { ultima, reintento: ultima + (paginas ? 20_000 : 600_000) });
    return;
  }
  const vinculo = await leerVinculo(db, id);
  const grupo = vinculo && grupoDeEnlace(vinculo.enlace);
  if (!vinculo || vinculo.enlace !== enlace || !grupo) return;
  const t = ahora.getTime();
  if (tipo === "pasada") {
    const inicio = marca.turno ?? t;
    const pasos = new Set(marca.pasos);
    const paginas = marca.paginas ?? {};
    const progreso = (reintento?: number) =>
      guardar(db, clave, { ultima: t, turno: inicio, pasos: [...pasos], paginas, reintento });
    const resumen = await sincronizarCompeticion(id, red, new Date(inicio), false, undefined, {
      vinculo,
      fechaUnidad: ahora,
      hecho: (clave) => pasos.has(clave),
      pagina: async (numero, leer) => {
        const previa = paginas[numero];
        if (previa && t - previa.fecha < 600_000) return previa.cruces;
        const cruces = await leer();
        paginas[numero] = { fecha: t, cruces };
        await progreso();
        return cruces;
      },
      sellar: async (paso) => {
        if (paso.startsWith("pdf:")) {
          await guardar(db, baseCompeticion(id, enlace) + "jornada:" + paso.slice(4), {
            ultima: t,
          });
        }
        pasos.add(paso);
        await progreso();
      },
    });
    if (!resumen) return;
    if (resumen.errores.length) await progreso(t + 600_000);
    else if (resumen.pendiente) await progreso();
    else await guardar(db, clave, { ultima: t });
    return;
  }
  try {
    if (tipo === "acta" && unidad.partido) {
      // Con redirecciones, el presupuesto puede terminar entre el HTML y el PDF.
      const paginas = marca.paginas ?? {};
      const resumen = await traerActa(id, unidad.partido, red, ahora, async (leer, enlaceActual) => {
        if (enlaceActual !== enlace) throw new Error("Ha cambiado el enlace de la competición.");
        const previa = paginas[unidad.numero];
        if (previa && t - previa.fecha < 600_000) return previa.cruces;
        const cruces = await leer();
        paginas[unidad.numero] = { fecha: t, cruces };
        return cruces;
      });
      if (resumen.avisos.some((a) => a.startsWith("Ocupada"))) return;
      if (resumen.pendiente) {
        await guardar(db, clave, { ...marca, paginas, reintento: t + 20_000 });
        return;
      }
      if (
        !resumen.actasTratadas ||
        resumen.errores.length ||
        resumen.avisos.length ||
        resumen.revisar.length
      ) {
        await guardar(db, clave, { ...marca, reintento: t + DIA });
        return;
      }
    } else {
      const hecha = await conCandadoRfgf(
        tipo === "calendario" ? "traer calendario" : "traer jornada",
        id,
        () =>
          conVinculo(db, vinculo, red, async (d) => {
            if (tipo === "calendario") {
              const previa = await prepararPrevia(
                db,
                await leerCalendarioFederacion(grupo, d),
                vinculo,
              );
              // La primera importación conserva la confirmación de equipos en Federación.
              const novedades = previa.plan.resumen.crucesNuevos || previa.plan.resumen.jornadasNuevas;
              if (novedades && (await partidosDeCompeticion(id)).length) await aplicarPlanCalendario(previa);
              return true;
            }
            const resumen = {
              competicionId: id,
              competicion: vinculo.nombre,
              resultados: 0,
              actas: 0,
              horarios: [],
              revisar: [],
              errores: [],
            };
            await tratarJornada(
              unidad.numero,
              grupo,
              await partidosDeCompeticion(id),
              d,
              resumen,
              true,
              ahora,
            );
            if (resumen.errores.length) throw new Error(resumen.errores.join(" · "));
            return true;
          }),
        () => false,
      );
      if (!hecha) return;
    }
    await guardar(db, clave, { ultima: t, ...(tipo === "acta" && { reintento: t + DIA }) });
  } catch (error) {
    if (error instanceof PausaFederacion) return;
    await guardar(db, clave, { ...marca, reintento: t + DIA });
    throw error;
  }
}
