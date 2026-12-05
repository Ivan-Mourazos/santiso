/**
 * Una unidad por vuelta, con prioridad para las peticiones del usuario entre reservas.
 * El plan persistente de competiciones y partidos está en cola.ts. El transporte descuenta
 * también reintentos y redirecciones de la cuota del día civil de Madrid.
 */
import "server-only";
import { comoSistema, obtenerDb } from "@/lib/server/db";
import { temporadaActiva } from "@/lib/server/temporada";
import { crearDescargador, PAUSA_FONDO_MS } from "./descargador";
import { traerClubesSiToca } from "./clubes";
import { avanzarRepasoActas } from "./repaso-actas";
import {
  codigoTemporadaEscudos,
  descargarEscudos,
  generarSiguienteEscudo,
  recuperarEscudosHuerfanos,
} from "./escudos";
import { generadorCodex } from "./generador-escudos";
import { comoFondo } from "./candado";
import { planCola, PRIORIDAD_REPASO, trabajarUnidad } from "./cola";
import { LIMITE_DIARIO, PausaFederacion, peticionesHoy } from "./cuota";

const REPOSO = 600_000;

declare global {
  var santisoProgramadorRfgf: ReturnType<typeof setTimeout> | undefined;
}

export function iniciarProgramadorRfgf() {
  if (
    process.env.STUDIO_RFGF_AUTO !== "1" ||
    process.env.STUDIO_RFGF_RED !== "1" ||
    globalThis.santisoProgramadorRfgf
  )
    return;
  const proximas = [0, 0, 0, 0];
  async function unidad() {
    const { db } = await obtenerDb();
    const ahora = new Date();
    if (
      (await peticionesHoy(db, ahora)) >= LIMITE_DIARIO ||
      (globalThis.santisoTransporteRfgf?.corteHasta ?? 0) > ahora.getTime()
    )
      return REPOSO;
    const [primera] = await planCola(db, ahora);
    if (primera && primera.prioridad < PRIORIDAD_REPASO) {
      await trabajarUnidad(db, primera, ahora);
      return PAUSA_FONDO_MS;
    }
    const red = crearDescargador(3, true);
    const tareas = [
      async () => {
        const repaso = await avanzarRepasoActas(red, ahora, 1);
        if (repaso.paginas && !repaso.errores.length)
          proximas[0] = ahora.getTime() + PAUSA_FONDO_MS;
        return repaso.paginas > 0;
      },
      async () => !!(await traerClubesSiToca(red, ahora)),
      async () => {
        const temporada = await temporadaActiva();
        const codigo = temporada && codigoTemporadaEscudos(temporada.nombre);
        if (!codigo) return false;
        const descargados = await descargarEscudos(db, red, codigo, undefined, 1);
        return typeof descargados === "number" && descargados > 0;
      },
      async () => {
        await recuperarEscudosHuerfanos(db);
        return Boolean(
          await generarSiguienteEscudo(
            db,
            process.env.STUDIO_ESCUDOS_IA === "1" ? generadorCodex : null,
          ),
        );
      },
    ];
    for (const [i, tarea] of tareas.entries()) {
      if (proximas[i]! > ahora.getTime()) continue;
      proximas[i] = ahora.getTime() + REPOSO;
      if (await tarea()) {
        // Un original o una generación por unidad mientras aún queden escudos.
        if (i === 2 || i === 3) proximas[i] = ahora.getTime() + PAUSA_FONDO_MS;
        return PAUSA_FONDO_MS;
      }
    }
    if (primera) {
      await trabajarUnidad(db, primera, ahora);
      return PAUSA_FONDO_MS;
    }
    return REPOSO;
  }
  async function pasar() {
    let espera = REPOSO;
    try {
      espera = await comoSistema(() => comoFondo(unidad));
    } catch (error) {
      if (!(error instanceof PausaFederacion))
        console.error("[rfgf] Falló una unidad de la cola.", error);
    } finally {
      globalThis.santisoProgramadorRfgf = setTimeout(() => void pasar(), espera);
    }
  }
  globalThis.santisoProgramadorRfgf = setTimeout(() => void pasar(), 60_000);
}
