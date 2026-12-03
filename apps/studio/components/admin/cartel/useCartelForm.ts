/**
 * components/admin/cartel/useCartelForm.ts
 * Hook to manage the poster generator form state and helpers.
 */

import type { Posicion } from "@santiso/domain";
import { prepararFotoSubida } from "@/lib/cartel2/subida";
import { useState, useRef, useEffect } from "react";
import { v4 as uuidv4 } from "uuid";
import {
  cargarResultadoDePartido,
  cargarPantallaActa,
  cargarPartidoParaActa,
} from "@/lib/server/acciones/actas";
import { cambiosDelDirecto } from "@/lib/cartel2/despues";
import { cargarDirecto } from "@/lib/server/acciones/directo";
import { sinConexion } from "@/lib/resultado";
import { cargarEquiposDeCategoria } from "@/lib/server/acciones/equipos";
import { cargarPlantillaCartel } from "@/lib/server/acciones/jugadores";
import { fichaxeDeJugador } from "@/lib/cartel2/fichaxe";
import { CAMPANA_LOTERIA, TEXTO_BAUL, type FormState, type FotoLoteria } from "./types";
import type { SelectorMatch } from "./Common";
import type { Player, CronEvent, NextMatch } from "@/lib/cartel/types";
import { fetchCompeticiones, type CompetenciaRow } from "@/lib/lecturas-cliente";
import { pickDefaultCompetitionId } from "@/lib/competition";
import { matchDateInput, matchTimeInput } from "./matchDateTime";
import { CATEGORIAS_PROXIMOS, huecoProximo } from "@/lib/jornada/proximos";
interface CartelPlayer {
  id: string;
  nombre: string;
  apodo?: string | null;
  dorsal?: number | null;
  categoria?: string | null;
  capitan?: boolean;
  posicion?: Posicion | null;
  /** Foto de su ficha (`/media/…`), para el cartel de fichaje. */
  foto_url?: string | null;
}

export interface CartelTeam {
  id: string;
  nombre: string;
  escudo_url: string;
  categoria: string;
  es_propio?: boolean;
  /** El escudo ya tiene volumen: el cartel no le añade relieve. */
  escudo_3d?: boolean;
  /** `#rrggbb` elegido en Equipos; sin él, el cartel lo saca del escudo. */
  color?: string | null;
  /** Segundo color elegido en Equipos, si lo tiene. */
  color_2?: string | null;
}

interface CartelField {
  id: string;
  nombre: string;
  poblacion: string;
}

function mkPlayer(): Player {
  return { id: uuidv4(), dorsal: "", nome: "", eCapitan: false };
}
function mkEvent(): CronEvent {
  return {
    id: uuidv4(),
    minuto: "",
    tipo: "cambio",
    equipo: "local",
    jugador: "",
  };
}
const DEFAULT_FORM: FormState = {
  categoria: "Senior",
  partido_id: "",
  competicion_id: "",
  competicion: "",
  jornada: "",
  rivalNombre: "",
  rivalEscudoUrl: "",
  fecha: "",
  hora: "",
  lugar: "",
  santisoSide: "right",
  golesLocal: "",
  golesRival: "",
  estadio: "",
  localSponsor: "",
  rivalSponsor: "",
  events: [],
  categoriasText: "SENIOR – VETERANOS",
  matches: CATEGORIAS_PROXIMOS.map(huecoProximo),
  jugadorFotoUrl: "",
  jugadorXOffset: 0.5,
  jugadorYOffset: 0.5,
  jugadorZoom: 1.0,
  showCarouselIndicator: true,
  noso11Flip: false,
  titulares: Array.from({ length: 11 }, mkPlayer),
  suplentes: Array.from({ length: 5 }, mkPlayer),
  multiusosTema: "celebracion",
  // Sin datos inventados: el ejemplo va de marcador de posición en el formulario.
  multiusosTitulo: "",
  multiusosTexto: "",
  multiusosImg1Url: "",
  multiusosImg2Url: "",
  fichaxeTipo: "fichaxe",
  fichaxeNombre: "",
  fichaxeApellido: "",
  fichaxeDetalle: "",
  fichaxeFrase: "",
  fichaxeConEscudo: true,
  fichaxeJugadorId: "",
  comunicadoTipo: "oficial",
  comunicadoTitulo: "",
  comunicadoTexto: "",
  comunicadoFecha: "",
  comunicadoFirma: "A Directiva",
  loteriaSorteo: "nadal",
  loteriaAnio: new Date().getFullYear(),
  loteriaNumeros: "14712",
  // Iván, 22/10/2026: el título anuncia que ya está a la venta.
  loteriaTitulo: "Xa está dispoñible",
  loteriaSubtitulo: "",
  // Precios y puntos de venda de la tempada 2026 (Iván, 22/10/2026): se cambian en el formulario.
  loteriaPrezo: "22",
  loteriaXoga: "20",
  loteriaPuntos: "Cafetaría Solaina\nParrillada Rúa\nCasa Suárez\nMesón Visantoña\nA Lareira",
  loteriaNota:
    "Tamén no campo os días de partido ou contactando con calquera xogador ou directivo do club.",
  loteriaDecimoFoto: "",
  loteriaBaul: false,
  loteriaBaulFoto: "",
  loteriaBaulX: 0.5,
  loteriaBaulY: 0.5,
  loteriaBaulZoom: 1,
  // Iván, 22/11/2026: el texto del Baúl viene hecho, con los sitios de firmas de 2026.
  loteriaBaulTexto: TEXTO_BAUL,
  loteriaCampanaRevisada: CAMPANA_LOTERIA,
  clasificacionTipo: "liga",
  clasificacionNombre: "",
  clasificacionData: [],
  clasificacionJornada: "",
  showAssets: true,
};

/**
 * @param partidoInicial Partido que cargar al abrir (enlace desde «Jornada»). Solo se usa al
 * montar: cambiarlo después no vuelve a cargar nada.
 * @param opciones `categoria`: con la que abre y a la que vuelve «Limpiar datos» (`?categoria=`).
 * `carga`: `"club"` para los carteles que no son de un partido (clasificación, fichaje,
 * comunicado, celebración, lotaría): no traen partidos, actas ni campos de la temporada; el
 * fichaje trae solo la plantilla (`"fichaje"`).
 */
export function useCartelForm(
  partidoInicial?: string | null,
  opciones: { categoria?: string | null; carga?: "partidos" | "club" | "fichaje" } = {},
) {
  const carga = opciones.carga ?? "partidos";
  const categoriaInicial = CATEGORIAS_PROXIMOS.find((c) => c === opciones.categoria) ?? "Senior";
  const categoriaInicialRef = useRef(categoriaInicial);
  const [form, setForm] = useState<FormState>(() => ({
    ...DEFAULT_FORM,
    categoria: categoriaInicial,
  }));
  const partidoInicialRef = useRef<string | null>(partidoInicial || null);
  const [equipos, setEquipos] = useState<CartelTeam[]>([]);
  const [jugadores, setJugadores] = useState<CartelPlayer[]>([]);
  const cargaPartido = useRef<{ id: string } | null>(null);
  const [errorPartido, setErrorPartido] = useState<string | null>(null);
  const [jugadoresPartidoId, setJugadoresPartidoId] = useState<string | null>(null);
  const [dbMatches, setDbMatches] = useState<SelectorMatch[]>([]);
  const [errorDatos, setErrorDatos] = useState<string | null>(null);
  const [cargandoDatos, setCargandoDatos] = useState(true);
  const [intentoDatos, setIntentoDatos] = useState(0);
  const [campos, setCampos] = useState<CartelField[]>([]);
  const [competicionesCatalog, setCompeticionesCatalog] = useState<CompetenciaRow[]>([]);
  const catalogRef = useRef<CompetenciaRow[]>([]);
  const [jugFileName, setJugFileName] = useState("");
  /** Foto puesta desde la ficha de un jugador (fichaje): se cambia al elegir a otro. */
  const fotoDeFichaRef = useRef("");
  const fileUrlRef = useRef<string>("");
  const matchFileUrlsRef = useRef<Record<number, string>>({});
  const multiImg1Ref = useRef<string>("");
  const multiImg2Ref = useRef<string>("");
  /** Fotos de la lotaría (décimo y Baúl) en memoria, por campo, para liberarlas. */
  const fotosLoteriaRef = useRef<Partial<Record<FotoLoteria, string>>>({});

  useEffect(() => {
    catalogRef.current = competicionesCatalog;
  }, [competicionesCatalog]);

  useEffect(() => {
    async function loadData() {
      try {
        const comps = await fetchCompeticiones();
        setCompeticionesCatalog(comps);
        // Competición por defecto en cuanto se conoce el catálogo, si no hay una elegida ya.
        // Antes lo hacía un efecto aparte que cambiaba el estado al ejecutarse.
        if (comps.length > 0) {
          setForm((prev) => {
            if (prev.competicion_id) return prev;
            const id = pickDefaultCompetitionId(comps, prev.categoria);
            const row = comps.find((c) => c.id === id);
            return { ...prev, competicion_id: id, competicion: row?.nombre ?? "" };
          });
        }

        // Escudos del club (y de los rivales) de las dos categorías, a la vez que lo demás.
        const equiposDeTodas = Promise.all(
          ["Senior", "Veteranos"].map((c) => cargarEquiposDeCategoria(c)),
        );
        if (carga === "partidos") {
          // Una sola acción trae partidos, plantilla y campos de la temporada activa; sin
          // categoría, porque el generador trabaja con las tres.
          const { partidos, jugadores: plantilla, campos: sedes } = await cargarPantallaActa();
          if (plantilla.length > 0) setJugadores(plantilla as unknown as typeof jugadores);
          if (sedes.length > 0) setCampos(sedes as unknown as typeof campos);
          setDbMatches(partidos as unknown as SelectorMatch[]);
        } else if (carga === "fichaje") {
          setJugadores(await cargarPlantillaCartel());
        }
        setEquipos((await equiposDeTodas).flat() as unknown as typeof equipos);
        setErrorDatos(null);
      } catch (error) {
        // Sin respaldo inventado: antes se rellenaba con equipos y partidos escritos a mano,
        // cuyos identificadores no existen en la base de datos. El cartel salía con datos
        // falsos y sin avisar.
        console.error("cargarDatosDelCartel", error);
        setCompeticionesCatalog([]);
        setDbMatches([]);
        setEquipos([]);
        setErrorDatos("No se pudieron cargar los datos. Revisa la base de datos.");
      } finally {
        setCargandoDatos(false);
      }
    }
    loadData();
  }, [intentoDatos, carga]);

  useEffect(() => {
    // El registro de escudos por partido se modifica en el sitio, nunca se reasigna: capturarlo
    // aquí apunta al mismo objeto que habrá al desmontar.
    const escudosPartidos = matchFileUrlsRef.current;
    return () => {
      if (fileUrlRef.current) URL.revokeObjectURL(fileUrlRef.current);
      Object.values(escudosPartidos).forEach((url) => {
        if (url) URL.revokeObjectURL(url);
      });
      if (multiImg1Ref.current) URL.revokeObjectURL(multiImg1Ref.current);
      if (multiImg2Ref.current) URL.revokeObjectURL(multiImg2Ref.current);
      Object.values(fotosLoteriaRef.current).forEach((url) => url && URL.revokeObjectURL(url));
    };
  }, []);

  function set<K extends keyof FormState>(k: K, v: FormState[K]) {
    setForm((p) => {
      const next = { ...p, [k]: v };
      const cat = catalogRef.current;
      if (k === "categoria" && typeof v === "string") {
        const id = pickDefaultCompetitionId(cat, v);
        const row = cat.find((c) => c.id === id);
        next.competicion_id = id;
        next.competicion = row?.nombre ?? "";
      }
      if (k === "competicion_id" && typeof v === "string") {
        const row = cat.find((c) => c.id === v);
        next.competicion = row?.nombre ?? next.competicion;
      }
      return next;
    });
  }

  function resetForm() {
    // Limpiar gana a lo que siga cargando: ni el próximo partido automático ni una carga a
    // medias vuelven a rellenar el formulario después.
    partidoInicialRef.current = null;
    cargaPartido.current = null;
    const cat = catalogRef.current;
    const id = pickDefaultCompetitionId(cat, categoriaInicialRef.current);
    const row = cat.find((c) => c.id === id);
    setForm({
      ...DEFAULT_FORM,
      categoria: categoriaInicialRef.current,
      competicion_id: id,
      competicion: row?.nombre ?? "",
    });
    setJugFileName("");
    fotoDeFichaRef.current = "";
    if (fileUrlRef.current) {
      URL.revokeObjectURL(fileUrlRef.current);
      fileUrlRef.current = "";
    }
    if (multiImg1Ref.current) {
      URL.revokeObjectURL(multiImg1Ref.current);
      multiImg1Ref.current = "";
    }
    if (multiImg2Ref.current) {
      URL.revokeObjectURL(multiImg2Ref.current);
      multiImg2Ref.current = "";
    }
    Object.values(fotosLoteriaRef.current).forEach((url) => url && URL.revokeObjectURL(url));
    fotosLoteriaRef.current = {};
  }

  function handleRivalSelect(nombre: string) {
    const eq = equipos.find((e) => e.nombre === nombre);
    setForm((p) => ({
      ...p,
      rivalNombre: nombre,
      rivalEscudoUrl: eq?.escudo_url || "",
    }));
    if (fileUrlRef.current) {
      URL.revokeObjectURL(fileUrlRef.current);
      fileUrlRef.current = "";
    }
  }

  function handleRivalFile(file: File) {
    if (fileUrlRef.current) URL.revokeObjectURL(fileUrlRef.current);
    const url = URL.createObjectURL(file);
    fileUrlRef.current = url;
    setForm((p) => ({ ...p, rivalEscudoUrl: url }));
  }

  /** La foto se reduce al tamaño del cartel: una del móvil, por grande que sea, siempre entra. */
  async function handleJugadorFile(file: File) {
    try {
      const url = await prepararFotoSubida(file);
      setForm((p) => ({ ...p, jugadorFotoUrl: url }));
      fotoDeFichaRef.current = "";
      setJugFileName(file.name);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Fichaje desde la plantilla: rellena nombre, apodo, demarcación y la foto de su ficha. Lo
   * demás sigue escribiéndose a mano. La foto de otro jugador elegido antes no se queda; una
   * subida a mano, sí (si el elegido no tiene foto).
   */
  function elegirJugadorFichaxe(jugadorId: string) {
    const j = jugadores.find((x) => x.id === jugadorId);
    if (!j) {
      setForm((p) => ({ ...p, fichaxeJugadorId: "" }));
      return;
    }
    const datos = fichaxeDeJugador(j);
    const fotoAnteriorDeFicha = fotoDeFichaRef.current;
    setForm((p) => {
      const conservarFoto = !datos.foto && p.jugadorFotoUrl !== fotoAnteriorDeFicha;
      return {
        ...p,
        fichaxeJugadorId: j.id,
        fichaxeNombre: datos.nombre,
        fichaxeApellido: datos.apellido,
        fichaxeDetalle: datos.detalle,
        ...(conservarFoto
          ? {}
          : {
              jugadorFotoUrl: datos.foto,
              jugadorXOffset: 0.5,
              jugadorYOffset: 0.5,
              jugadorZoom: 1,
            }),
      };
    });
    if (datos.foto) {
      fotoDeFichaRef.current = datos.foto;
      setJugFileName("Foto de su ficha");
    } else if (fotoAnteriorDeFicha) {
      fotoDeFichaRef.current = "";
      setJugFileName("");
    }
  }

  function updatePlayer(list: "titulares" | "suplentes", i: number, patch: Partial<Player>) {
    setForm((p) => {
      const arr = [...p[list]];
      arr[i] = { ...arr[i], ...patch };
      return { ...p, [list]: arr };
    });
  }

  function swapPlayers(list: "titulares" | "suplentes", indexA: number, indexB: number) {
    setForm((p) => {
      const arr = [...p[list]];
      if (indexA < 0 || indexA >= arr.length || indexB < 0 || indexB >= arr.length) return p;
      const temp = arr[indexA];
      arr[indexA] = arr[indexB];
      arr[indexB] = temp;
      return { ...p, [list]: arr };
    });
  }

  /**
   * «Cargar apuntes del Directo»: copia los cambios propios de la libreta del delegado en el
   * borrador del cartel. Solo lee: nunca escribe en el acta ni en los datos de la federación.
   */
  async function cargarApuntes(): Promise<{ mensaje: string; error: boolean } | null> {
    const carga = cargaPartido.current;
    if (!carga) return null;
    const r = await cargarDirecto(carga.id).catch(sinConexion);
    if (carga !== cargaPartido.current) return null;
    if (!r.ok) return { mensaje: r.error, error: true };
    const cambios = cambiosDelDirecto(r.datos);
    if (!cambios.length) return { mensaje: "No hay cambios propios en el Directo.", error: false };
    setForm((p) => {
      const existentes = new Set(p.events.map((e) => e.id));
      return { ...p, events: [...p.events, ...cambios.filter((e) => !existentes.has(e.id))] };
    });
    return { mensaje: "Cambios del Directo cargados en el cartel", error: false };
  }

  function addEvent() {
    setForm((p) => ({ ...p, events: [...p.events, mkEvent()] }));
  }
  function updateEvent(i: number, patch: Partial<CronEvent>) {
    setForm((p) => {
      const evts = [...p.events];
      evts[i] = { ...evts[i], ...patch };
      return { ...p, events: evts };
    });
  }
  function removeEvent(id: string) {
    setForm((p) => ({ ...p, events: p.events.filter((e) => e.id !== id) }));
  }

  function updateMatch(i: number, patch: Partial<NextMatch>) {
    setForm((p) => {
      const ms = [...p.matches];
      ms[i] = { ...ms[i], ...patch };
      return { ...p, matches: ms };
    });
  }

  function handleMatchRivalFile(i: number, file: File | null) {
    if (matchFileUrlsRef.current[i]) {
      URL.revokeObjectURL(matchFileUrlsRef.current[i]);
      delete matchFileUrlsRef.current[i];
    }
    if (!file) {
      updateMatch(i, { rivalEscudoUrl: "" });
      return;
    }
    const url = URL.createObjectURL(file);
    matchFileUrlsRef.current[i] = url;
    updateMatch(i, { rivalEscudoUrl: url });
  }

  function loadMatchFromDb(match: SelectorMatch) {
    const carga = { id: match.id };
    cargaPartido.current = carga;
    setErrorPartido(null);
    setJugadoresPartidoId(null);
    const isSantisoLocal = match.equipo_local?.nombre?.toLowerCase().includes("santiso");
    const rival = isSantisoLocal ? match.equipo_visitante : match.equipo_local;
    const campoNombre = match.campo?.nombre || match.lugar || "";

    const compNombre = match.competiciones?.nombre ?? match.competicion ?? "";
    const compId = match.competicion_id ?? "";

    setForm((p) => ({
      ...p,
      categoria: match.categoria || p.categoria,
      partido_id: match.id,
      competicion_id: compId || p.competicion_id,
      competicion: compNombre || p.competicion,
      jornada: match.jornada?.numero?.toString() || "",
      rivalNombre: rival?.nombre || "",
      rivalEscudoUrl: rival?.escudo_url || "",
      fecha: matchDateInput(match.fecha),
      hora: matchTimeInput(match.fecha),
      lugar: campoNombre,
      localidad: undefined,
      estadio: campoNombre,
      santisoSide: isSantisoLocal ? "left" : "right",
      golesLocal: match.goles_local?.toString() ?? "",
      golesRival: match.goles_visitante?.toString() ?? "",
      events: [],
      titulares: [],
      suplentes: [],
    }));

    void cargarResultadoDePartido(match.id)
      .then(({ leida, deActa, eventos, jugadores, santisoLocal }) => {
        if (carga !== cargaPartido.current) return;
        setForm((p) => ({
          ...p,
          actaPendiente: !leida,
          oncePrevisto: !deActa,
          events: eventos,
          santisoSide: santisoLocal ? "left" : "right",
          titulares: jugadores.filter((j) => j.titular),
          suplentes: jugadores.filter((j) => !j.titular),
        }));
        setJugadoresPartidoId(match.id);
      })
      .catch(() => {
        if (carga === cargaPartido.current)
          setErrorPartido("No se pudo leer el acta. Vuelve a cargar el partido.");
      });
  }

  async function refrescarPartido(partidoId: string) {
    const carga = cargaPartido.current;
    const partido = await cargarPartidoParaActa(partidoId);
    if (!partido) throw new Error("No se encontró el partido del cartel.");
    setDbMatches((lista) => lista.map((m) => (m.id === partidoId ? partido : m)));
    if (carga?.id === partidoId && carga === cargaPartido.current) loadMatchFromDb(partido);
  }

  // Abierto desde «Jornada» con un partido: se carga como si se hubiera elegido a mano, en
  // cuanto llega la lista y una sola vez.
  useEffect(() => {
    const id = partidoInicialRef.current;
    if (!id) return;
    const partido = dbMatches.find((m) => m.id === id);
    if (!partido) return;
    // La ref se vacía al cargar, no antes: en desarrollo React ejecuta el efecto dos veces y
    // la primera pasada se cancela.
    const temporizador = window.setTimeout(() => {
      partidoInicialRef.current = null;
      loadMatchFromDb(partido);
    }, 0);
    return () => window.clearTimeout(temporizador);
  }, [dbMatches]);

  /**
   * Imágenes de la celebración. Se reducen al tamaño del cartel como la del fichaje: una foto del
   * móvil entera (10–20 MB) no cabría en la petición del PNG y no se podría compartir.
   */
  async function handleMultiusosFile(num: 1 | 2, file: File | null) {
    const ref = num === 1 ? multiImg1Ref : multiImg2Ref;
    const key = num === 1 ? "multiusosImg1Url" : "multiusosImg2Url";

    if (ref.current) {
      URL.revokeObjectURL(ref.current);
      ref.current = "";
    }
    if (!file) {
      set(key, "");
      return true;
    }
    try {
      set(key, await prepararFotoSubida(file));
      return true;
    } catch {
      return false;
    }
  }

  /** Foto del décimo o de la cesta del Baúl, reducida al tamaño del cartel. */
  async function handleLoteriaFile(campo: FotoLoteria, file: File | null) {
    const anterior = fotosLoteriaRef.current[campo];
    if (anterior) URL.revokeObjectURL(anterior);
    fotosLoteriaRef.current[campo] = "";
    let url = "";
    try {
      url = file ? await prepararFotoSubida(file) : "";
    } catch {
      return false;
    }
    set(campo, url);
    // Foto nueva del Baúl: el encuadre de la anterior no le sirve.
    if (campo === "loteriaBaulFoto")
      setForm((p) => ({ ...p, loteriaBaulX: 0.5, loteriaBaulY: 0.5, loteriaBaulZoom: 1 }));
    return true;
  }

  return {
    form,
    set,
    errorDatos,
    handleLoteriaFile,
    equipos,
    setEquipos,
    jugadores,
    elegirJugadorFichaxe,
    jugFileName,
    handleRivalSelect,
    handleRivalFile,
    handleJugadorFile,
    handleMultiusosFile,
    updatePlayer,
    swapPlayers,
    cargarApuntes,
    addEvent,
    updateEvent,
    removeEvent,
    updateMatch,
    handleMatchRivalFile,
    dbMatches,
    cargandoDatos,
    reintentarDatos: () => {
      setCargandoDatos(true);
      setIntentoDatos((n) => n + 1);
    },
    jugadoresPartidoId,
    errorPartido,
    campos,
    loadMatchFromDb,
    refrescarPartido,
    resetForm,
    competicionesCatalog,
  };
}
