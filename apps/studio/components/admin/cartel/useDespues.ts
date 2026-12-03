"use client";

import { useEffect, useState } from "react";
import { aHex, COLOR_RIVAL_RESERVA } from "@/lib/cartel2/color";
import { peticionDeFormulario } from "@/lib/cartel2/formulario";
import { recursosDeCartel } from "@/lib/cartel2/recursos";
import type { FormatoCartel } from "@/lib/cartel2/modelo";
import type { Colocacion } from "@/lib/cartel2/tactica";
import { claveJugador as clave, onceDespues } from "@/lib/cartel2/despues";
import type { Player } from "@/lib/cartel/types";
import { sinConexion } from "@/lib/resultado";
import { cargarColocacion, guardarColocacion } from "@/lib/server/acciones/colocacion";
import type { SelectorMatch } from "./Common";
import type { JugadorTactico } from "./EditorTactico";
import { useColoresEscudos } from "./PilotoCartel";
import type { AssetUrls, FormState } from "./types";
import type { CartelTeam } from "./useCartelForm";

/** Cada jugador del formulario por su jugador de la base, o por su fila si se escribió a mano. */
const conNombre = (lista: Player[]) => lista.filter((j) => j.nome.trim());

/**
 * Lo que necesita la pantalla «Después del partido»: el once colocado en el campo (el guardado
 * después del partido; si no, el de antes, ajustado a los titulares del acta) y las dos
 * peticiones del carrusel, que se pinta en vivo (sin carteles guardados por partido).
 */
export function useDespues({
  form,
  plantilla,
  jugadoresPartidoId,
  formato,
  equipos,
  recursos,
  partido,
}: {
  /** En «Después del partido», el cruce elegido. Cambia al importar su acta. */
  partido: SelectorMatch | undefined;
  form: FormState;
  plantilla: Player[];
  jugadoresPartidoId: string | null;
  formato: FormatoCartel;
  equipos: CartelTeam[];
  recursos: AssetUrls;
}) {
  const partidoId = partido?.id ?? null;
  const [cargado, setCargado] = useState<{
    partidoId: string;
    final: Colocacion | null;
    previa: Colocacion | null;
  } | null>(null);
  const [elegida, setElegida] = useState<{ partidoId: string; colocacion: Colocacion } | null>(
    null,
  );

  useEffect(() => {
    if (!partido) return;
    const partidoId = partido.id;
    let vigente = true;
    void Promise.all([
      cargarColocacion(partidoId, "final").catch(sinConexion),
      cargarColocacion(partidoId, "previa").catch(sinConexion),
    ]).then(([final, previa]) => {
      if (!vigente) return;
      setCargado({
        partidoId,
        final: final.ok ? final.datos : null,
        previa: previa.ok ? previa.datos : null,
      });
    });
    return () => {
      vigente = false;
    };
  }, [partido]);

  const titularesActa = conNombre(form.titulares);
  const suplentesActa = conNombre(form.suplentes);
  const sinActa = titularesActa.length + suplentesActa.length === 0;
  const disponibles = sinActa ? plantilla : [...titularesActa, ...suplentesActa];
  const datos = cargado?.partidoId === partidoId ? cargado : null;
  const final = elegida?.partidoId === partidoId ? elegida.colocacion : (datos?.final ?? null);
  const { colocacion, titulares, suplentes } = onceDespues(
    titularesActa,
    sinActa ? plantilla : suplentesActa,
    final,
    datos?.previa ?? null,
  );
  // Sin acta no se conocen suplentes: la plantilla completa solo sirve para elegir el once.
  const idsActa = new Set(titularesActa.map(clave));
  const oncePrevisto =
    form.oncePrevisto ||
    titulares.length !== idsActa.size ||
    titulares.some((j) => !idsActa.has(clave(j)));
  const formulario = { ...form, oncePrevisto, titulares, suplentes: sinActa ? [] : suplentes };
  const jugadores: JugadorTactico[] = disponibles.map((j) => ({
    id: clave(j),
    nombre: j.nome.trim(),
    dorsal: j.dorsal.trim() ? Number.parseInt(j.dorsal, 10) || null : null,
    posicion: j.posicion ?? null,
  }));

  function cambiarColocacion(c: Colocacion) {
    if (partidoId) setElegida({ partidoId, colocacion: c });
  }

  const colores = useColoresEscudos(form);
  const opciones = {
    color: (url: string | null) => (url && colores[url]) || aHex(COLOR_RIVAL_RESERVA),
    formato,
    composicion: "diagonal" as const,
  };

  const r = recursosDeCartel(equipos, recursos);
  const peticiones = {
    resultado: peticionDeFormulario("cronoloxia", formulario, r, opciones),
    noso11: peticionDeFormulario("noso11", formulario, r, { ...opciones, colocacion }),
  };
  const listo =
    jugadoresPartidoId === partidoId &&
    datos !== null &&
    [form.rivalEscudoUrl, ...form.matches.map((m) => m.rivalEscudoUrl)]
      .filter(Boolean)
      .every((url) => url in colores);

  /** Guarda la colocación de O Noso 11 (solo los jugadores de la base: los escritos a mano no). */
  async function guardarFinal(): Promise<string | null> {
    if (!partidoId) return "Elige el partido.";
    if (form.categoria !== "Senior" || titulares.some((j) => !j.jugadorId)) return null;
    const deLaBase = new Set(titulares.flatMap((j) => (j.jugadorId ? [j.jugadorId] : [])));
    const r = await guardarColocacion(partidoId, "final", {
      sistema: colocacion.sistema,
      huecos: colocacion.huecos.map((id) => (id && deLaBase.has(id) ? id : null)),
    });
    return r.ok ? null : r.error;
  }

  return {
    partidoId,
    /** Colocaciones leídas: ya se puede enseñar el carrusel. */
    cargado: datos !== null,
    /** Todo leído (jugadores del acta y colores): la vista previa es la definitiva. */
    listo,
    peticiones,
    formulario,
    sinActa,
    colocacion,
    jugadores,
    cambiarColocacion,
    guardarFinal,
    faltan: Math.max(0, 11 - titulares.length),
    sinMarcador: partido?.goles_local == null || partido.goles_visitante == null,
  };
}
