/**
 * components/admin/cartel/useCartelForm.ts
 * Hook to manage the poster generator form state and helpers.
 */

import type { Posicion } from "@santiso/domain";
import { prepararFotoSubida } from "@/lib/cartel2/subida";
import { useState, useRef, useEffect } from "react";
import { v4 as uuidv4 } from "uuid";
import {
  cargarEventosDePartido,
  cargarPantallaActa,
  cargarPartidoParaActa,
  cargarJugadoresDePartido,
} from "@/lib/server/acciones/actas";
import { cargarEquiposDeCategoria } from "@/lib/server/acciones/equipos";
import { TEXTO_BAUL, type FormState, type FotoLoteria } from "./types";
import type { SelectorMatch } from "./Common";
import type { Player, CronEvent, NextMatch } from "@/lib/cartel/types";
import { fetchCompeticiones, type CompetenciaRow } from "@/lib/lecturas-cliente";
import { pickDefaultCompetitionId } from "@/lib/competition";
import { matchDateInput, matchTimeInput } from "./matchDateTime";
import { CATEGORIAS_PROXIMOS, huecoProximo, proximoDeCategoria } from "@/lib/jornada/proximos";
interface CartelPlayer {
  id: string;
  nombre: string;
  apodo?: string | null;
  dorsal?: number | null;
  categoria?: string | null;
  capitan?: boolean;
  posicion?: Posicion | null;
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

function normalizePlayerRelation(player: CartelPlayer | CartelPlayer[] | null) {
  return Array.isArray(player) ? (player[0] ?? null) : player;
}

function getPlayerDisplayName(player: CartelPlayer | CartelPlayer[] | null) {
  const normalized = normalizePlayerRelation(player);
  if (!normalized) return "";
  if (normalized.apodo) return normalized.apodo;
  if (!normalized.nombre) return "";
  const parts = normalized.nombre.trim().split(/\s+/);
  return parts.length > 1 ? `${parts[0]} ${parts[1]}` : normalized.nombre;
}

/** Nombre corto para el cartel: el apodo si lo hay, si no nombre y primer apellido. */
function nombreVisible(nombre: string | null, apodo: string | null) {
  if (apodo?.trim()) return apodo.trim();
  if (!nombre) return "";
  const partes = nombre.trim().split(/\s+/);
  return partes.length > 1 ? `${partes[0]} ${partes[1]}` : nombre;
}

function mapDbEventType(tipo: string): CronEvent["tipo"] {
  if (tipo === "tarjeta_amarilla") return "amarela";
  if (tipo === "tarjeta_roja") return "vermella";
  if (tipo === "cambio") return "cambio";
  return "gol";
}

function mkPlayer(): Player {
  return { id: uuidv4(), dorsal: "", nome: "", eCapitan: false };
}
function mkEvent(): CronEvent {
  return {
    id: uuidv4(),
    minuto: "",
    tipo: "gol",
    equipo: "local",
    jugador: "",
  };
}
function toCartelPlayer(player: CartelPlayer): Player {
  return {
    id: uuidv4(),
    dorsal: player.dorsal?.toString() || "",
    nome: getPlayerDisplayName(player),
    eCapitan: Boolean(player.capitan),
    jugadorId: player.id,
    posicion: player.posicion ?? null,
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
  clasificacionTipo: "liga",
  clasificacionNombre: "",
  clasificacionData: [],
  showAssets: true,
};

/** Marca de `partidoInicialRef`: cargar el próximo partido de la categoría. */
const PROXIMO = Symbol("proximo");

/**
 * @param partidoInicial Partido que cargar al abrir (enlace desde «Jornada»). Solo se usa al
 * montar: cambiarlo después no vuelve a cargar nada.
 * @param opciones `categoria`: con la que abre y a la que vuelve «Limpiar datos» (`?categoria=`).
 * `proximo`: sin partido en el enlace, cargar el próximo de esa categoría (cartel de partido).
 */
export function useCartelForm(
  partidoInicial?: string | null,
  opciones: { categoria?: string | null; proximo?: boolean } = {},
) {
  const categoriaInicial = CATEGORIAS_PROXIMOS.find((c) => c === opciones.categoria) ?? "Senior";
  const categoriaInicialRef = useRef(categoriaInicial);
  const [form, setForm] = useState<FormState>(() => ({
    ...DEFAULT_FORM,
    categoria: categoriaInicial,
  }));
  const partidoInicialRef = useRef<string | typeof PROXIMO | null>(
    partidoInicial || (opciones.proximo ? PROXIMO : null),
  );
  const [equipos, setEquipos] = useState<CartelTeam[]>([]);
  const [jugadores, setJugadores] = useState<CartelPlayer[]>([]);
  const cargaPartido = useRef<{ id: string } | null>(null);
  const [eventosPartidoId, setEventosPartidoId] = useState<string | null>(null);
  const [jugadoresPartidoId, setJugadoresPartidoId] = useState<string | null>(null);
  const [dbMatches, setDbMatches] = useState<SelectorMatch[]>([]);
  const [errorDatos, setErrorDatos] = useState<string | null>(null);
  const [cargandoDatos, setCargandoDatos] = useState(true);
  const [intentoDatos, setIntentoDatos] = useState(0);
  const [campos, setCampos] = useState<CartelField[]>([]);
  const [competicionesCatalog, setCompeticionesCatalog] = useState<CompetenciaRow[]>([]);
  const catalogRef = useRef<CompetenciaRow[]>([]);
  const [jugFileName, setJugFileName] = useState("");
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

        // Una sola acción trae partidos, plantilla y campos de la temporada activa; sin
        // categoría, porque el generador trabaja con las tres.
        const { partidos, jugadores: plantilla, campos: sedes } = await cargarPantallaActa();
        if (plantilla.length > 0) setJugadores(plantilla as unknown as typeof jugadores);
        if (sedes.length > 0) setCampos(sedes as unknown as typeof campos);

        const equiposDeTodas = (
          await Promise.all(["Senior", "Veteranos"].map((c) => cargarEquiposDeCategoria(c)))
        ).flat();
        setEquipos(equiposDeTodas as unknown as typeof equipos);
        setDbMatches(partidos as unknown as SelectorMatch[]);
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
  }, [intentoDatos]);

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
      setJugFileName(file.name);
      return true;
    } catch {
      return false;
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
    setEventosPartidoId(null);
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

    // `propia` ya es una columna: no hay que deducirla del nombre mostrado como antes.
    cargarEventosDePartido(match.id).then((filas) => {
      if (carga !== cargaPartido.current) return;
      const events: CronEvent[] = filas.map((fila) => {
        let tipo = mapDbEventType(fila.tipo);
        if (tipo === "gol" && fila.propia) tipo = "propia";
        const esRival = fila.lado === "rival";
        const nombreJugador = nombreVisible(fila.jugadorNombre, fila.jugadorApodo);
        const nombreSale = nombreVisible(fila.saleNombre, fila.saleApodo);

        return {
          id: fila.id || uuidv4(),
          minuto: fila.minuto !== null ? String(fila.minuto) : "",
          tipo,
          equipo: esRival ? "rival" : "local",
          jugador: tipo === "cambio" ? nombreSale : nombreJugador || fila.nombreRival?.trim() || "",
          jugadorEntra: tipo === "cambio" ? nombreJugador : undefined,
        };
      });

      setForm((p) => (p.partido_id === match.id ? { ...p, events } : p));
      setEventosPartidoId(match.id);
    });

    // Los del acta y, mientras no llega, el once y la convocatoria guardados. Titulares primero.
    cargarJugadoresDePartido(match.id).then((filas) => {
      if (carga !== cargaPartido.current) return;

      const aJugador = (fila: (typeof filas)[number]) =>
        toCartelPlayer({
          id: fila.id,
          nombre: fila.nombre,
          apodo: fila.apodo,
          dorsal: fila.dorsal,
          categoria: fila.categoria,
          capitan: fila.capitan,
          posicion: fila.posicion,
        });

      const titulares = filas
        .filter((f) => f.titular)
        .map(aJugador)
        .slice(0, 11);
      const suplentes = filas.filter((f) => !f.titular).map(aJugador);

      while (titulares.length < 11) titulares.push(mkPlayer());
      while (suplentes.length < 5) suplentes.push(mkPlayer());

      setForm((p) => (p.partido_id === match.id ? { ...p, titulares, suplentes } : p));
      setJugadoresPartidoId(match.id);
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
  // cuanto llega la lista y una sola vez. Sin él, el cartel de partido carga el próximo.
  useEffect(() => {
    const id = partidoInicialRef.current;
    if (!id) return;
    const partido =
      id === PROXIMO
        ? proximoDeCategoria(dbMatches, categoriaInicialRef.current, new Date())
        : dbMatches.find((m) => m.id === id);
    if (!partido) return;
    // La ref se vacía al cargar, no antes: en desarrollo React ejecuta el efecto dos veces y
    // la primera pasada se cancela.
    const temporizador = window.setTimeout(() => {
      partidoInicialRef.current = null;
      loadMatchFromDb(partido);
    }, 0);
    return () => window.clearTimeout(temporizador);
  }, [dbMatches]);

  function handleMultiusosFile(num: 1 | 2, file: File | null) {
    const ref = num === 1 ? multiImg1Ref : multiImg2Ref;
    const key = num === 1 ? "multiusosImg1Url" : "multiusosImg2Url";

    if (ref.current) {
      URL.revokeObjectURL(ref.current);
      ref.current = "";
    }
    if (!file) {
      set(key, "");
      return;
    }
    const url = URL.createObjectURL(file);
    ref.current = url;
    set(key, url);
  }

  /** Foto del décimo o de la cesta del Baúl: en memoria (`blob:`) hasta exportar. */
  function handleLoteriaFile(campo: FotoLoteria, file: File | null) {
    const anterior = fotosLoteriaRef.current[campo];
    if (anterior) URL.revokeObjectURL(anterior);
    const url = file ? URL.createObjectURL(file) : "";
    fotosLoteriaRef.current[campo] = url;
    set(campo, url);
    // Foto nueva del Baúl: el encuadre de la anterior no le sirve.
    if (campo === "loteriaBaulFoto")
      setForm((p) => ({ ...p, loteriaBaulX: 0.5, loteriaBaulY: 0.5, loteriaBaulZoom: 1 }));
  }

  return {
    form,
    set,
    errorDatos,
    handleLoteriaFile,
    equipos,
    setEquipos,
    jugadores,
    jugFileName,
    handleRivalSelect,
    handleRivalFile,
    handleJugadorFile,
    handleMultiusosFile,
    updatePlayer,
    swapPlayers,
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
    jugadoresPartidoId: eventosPartidoId === jugadoresPartidoId ? jugadoresPartidoId : null,
    campos,
    loadMatchFromDb,
    refrescarPartido,
    resetForm,
    competicionesCatalog,
  };
}
