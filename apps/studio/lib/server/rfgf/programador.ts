import "server-only";

import { tocaPasadaDiaria } from "@/lib/rfgf/plan";
import { comoSistema, obtenerDb } from "@/lib/server/db";
import { temporadaActiva } from "@/lib/server/temporada";
import { crearDescargador } from "./descargador";
import { traerClubesSiToca } from "./clubes";
import { avanzarHistorico } from "./historico";
import { avanzarRepasoActas } from "./repaso-actas";
import { sincronizarTodo, ultimaComprobacion } from "./sincronizar";
import {
  codigoTemporadaEscudos,
  descargarEscudos,
  generarSiguienteEscudo,
  recuperarEscudosHuerfanos,
} from "./escudos";
import { generadorCodex } from "./generador-escudos";

/** Cada cuánto se mira el reloj para ver si ya toca la comprobación del día. */
const CADA_MS = 10 * 60_000;

declare global {
  var santisoProgramadorRfgf: ReturnType<typeof setInterval> | undefined;
}

/**
 * Comprobación diaria de la federación, a partir de las 21:00 (ver `tocaPasadaDiaria`). Lo
 * que la federación publica no cambia de una hora para otra, y cuantas menos descargas, mejor:
 * quien quiera los datos antes tiene «Comprobar ahora» en el panel de Jornada.
 *
 * En el mismo tic, dos páginas de repaso (lo que falta de las actas de esta temporada y, con
 * eso al día, las temporadas pasadas) y, una vez por semana, el listado de clubes.
 *
 * Solo se activa con `STUDIO_RFGF_AUTO=1`, que lleva la copia de uso diario: ni desarrollo ni
 * pruebas salen nunca a la red por su cuenta.
 */
export function iniciarProgramadorRfgf() {
  if (process.env.STUDIO_RFGF_AUTO !== "1" || globalThis.santisoProgramadorRfgf) return;
  let comprobando = false;
  const comprobar = async () => {
    const descargador = crearDescargador();
    try {
      // No viene de ninguna petición: se ejecuta como el propio servidor.
      const resumenes = await comoSistema(async () => {
        if (!tocaPasadaDiaria(new Date(), await ultimaComprobacion())) return [];
        return sincronizarTodo(descargador, new Date());
      });
      for (const r of resumenes) {
        if (r.actas || r.resultados || r.horarios.length || r.revisar.length || r.errores.length) {
          console.info(
            `[rfgf] ${r.competicion}: ${r.actas} actas, ${r.resultados} resultados, ${r.horarios.length} horarios, ${r.revisar.length} por revisar, ${r.errores.length} errores`,
          );
        }
      }
    } catch (error) {
      console.error("[rfgf] La comprobación falló.", error);
    }
    // Aparte, dos páginas por tic: primero lo que falta de las actas de esta temporada
    // (jugadores del club y alineaciones); cuando eso está al día, las temporadas pasadas.
    let repasadas = 0;
    try {
      const repaso = await comoSistema(() => avanzarRepasoActas(descargador, new Date()));
      repasadas = repaso.paginas;
      if (repaso.jugadores || repaso.alineaciones || repaso.errores.length) {
        console.info(
          `[rfgf] Repaso de actas: ${repaso.jugadores} con jugadores, ${repaso.alineaciones} con alineaciones, ${repaso.errores.length} errores`,
        );
      }
    } catch (error) {
      console.error("[rfgf] El repaso de actas falló.", error);
    }
    if (!repasadas) {
      try {
        await comoSistema(() => avanzarHistorico(descargador, new Date()));
      } catch (error) {
        console.error("[rfgf] El repaso de temporadas pasadas falló.", error);
      }
    }
    // Y una vez por semana, el listado de clubes (una sola petición): datos y colores de cada rival.
    try {
      const clubes = await comoSistema(() => traerClubesSiToca(descargador, new Date()));
      if (clubes?.clubes) {
        console.info(
          `[rfgf] Clubes: ${clubes.clubes} leídos, ${clubes.enlazados} equipos enlazados, ${clubes.colores} con colores, ${clubes.dudosos.length} por elegir`,
        );
      }
    } catch (error) {
      console.error("[rfgf] El listado de clubes falló.", error);
    }

    const { db } = await obtenerDb();
    await recuperarEscudosHuerfanos(db);
    const temporada = await temporadaActiva();
    const codigo = temporada && codigoTemporadaEscudos(temporada.nombre);
    if (codigo) await descargarEscudos(db, descargador, codigo);
    await generarSiguienteEscudo(db, process.env.STUDIO_ESCUDOS_IA === "1" ? generadorCodex : null);
  };
  const pasar = async () => {
    if (comprobando) return;
    comprobando = true;
    try {
      await comoSistema(comprobar);
    } catch (error) {
      console.error("[rfgf] Falló el repaso de escudos.", error);
    } finally {
      comprobando = false;
    }
  };
  globalThis.santisoProgramadorRfgf = setInterval(() => void pasar(), CADA_MS);
  // La primera, al minuto de arrancar: que el servidor esté ya atendiendo.
  setTimeout(() => void pasar(), 60_000);
}
