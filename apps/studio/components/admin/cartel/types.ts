/**
 * components/admin/cartel/types.ts
 * UI-specific types for the poster generator.
 */

import type { CronEvent, DatosClasificacion, NextMatch, Player } from "@/lib/cartel/types";

export const TEMPLATES = [
  { id: "cronoloxia", label: "Cronoloxía", emoji: "📋" },
  { id: "proximos", label: "Próximos partidos", emoji: "📅" },
  { id: "noso11", label: "O Noso 11", emoji: "👕" },
  { id: "despues", label: "Resultado e O Noso 11", emoji: "📸" },
  { id: "multiusos", label: "Celebración", emoji: "🎉" },
  { id: "clasificacion", label: "Clasificación", emoji: "📈" },
  { id: "fichaxe", label: "Fichaje", emoji: "✍️" },
  { id: "comunicado", label: "Comunicado", emoji: "📢" },
  { id: "loteria", label: "Lotaría", emoji: "🍀" },
] as const;

export type TemplateId = (typeof TEMPLATES)[number]["id"];

/**
 * Plantilla que abre `?plantilla=`. Resultado, Cronoloxía y O Noso 11 sueltos se retiraron el
 * 18/11/2026 (eran restos sin menú): un enlace guardado abre «Resultado e O Noso 11», que los
 * hace. El cartel de partido suelto se retiró el 02/12/2026: lo cubre el carrusel de Próximos,
 * que lleva una lámina por partido. Cronoloxía y O Noso 11 siguen en `TEMPLATES` porque el
 * carrusel de después los usa por dentro para dibujar.
 */
export const PLANTILLAS_RETIRADAS: Readonly<Record<string, TemplateId>> = {
  resumo: "despues",
  cronoloxia: "despues",
  noso11: "despues",
  partido: "proximos",
};

/**
 * Temas del anuncio que repetían otro cartel (03/12/2026): el anuncio queda solo para
 * celebraciones. Un enlace antiguo (`?plantilla=multiusos&tema=…`) abre su equivalente.
 */
export const TEMAS_RETIRADOS: Readonly<
  Record<string, { plantilla: TemplateId; tema: TipoComunicado | null }>
> = {
  medico: { plantilla: "comunicado", tema: "medico" },
  despedida: { plantilla: "comunicado", tema: "oficial" },
  formal: { plantilla: "comunicado", tema: "oficial" },
  fichaje: { plantilla: "fichaxe", tema: null },
};

/** Adónde lleva una dirección con plantilla (y tema) retirados; `null` si no hay que corregirla. */
export function destinoRetirado(
  plantilla: string | null,
  tema: string | null,
): { plantilla: TemplateId; tema: string | null } | null {
  if (plantilla === "multiusos" && tema && Object.hasOwn(TEMAS_RETIRADOS, tema))
    return TEMAS_RETIRADOS[tema]!;
  if (plantilla && Object.hasOwn(PLANTILLAS_RETIRADAS, plantilla))
    return { plantilla: PLANTILLAS_RETIRADAS[plantilla]!, tema: null };
  return null;
}

export function plantillaDeDireccion(valor: string | null, tema: string | null = null) {
  const id = destinoRetirado(valor, tema)?.plantilla ?? valor;
  return TEMPLATES.find((t) => t.id === id) ?? null;
}

export type TipoComunicado = "oficial" | "medico" | "loito";
export const TIPOS_COMUNICADO: readonly TipoComunicado[] = ["oficial", "medico", "loito"];

export interface FormState {
  actaPendiente?: boolean;
  oncePrevisto?: boolean;
  // Shared
  categoria: string;
  jugadorXOffset: number;
  jugadorYOffset: number;
  jugadorZoom: number;
  showCarouselIndicator: boolean;
  // Partido / Resumo / Cronoloxia
  /** Partido cargado desde la liga (vacío si se rellenó a mano): su galería de fotos. */
  partido_id: string;
  competicion_id: string;
  /** Nombre visible (sincronizado con catálogo o partido cargado). */
  competicion: string;
  jornada: string;
  rivalNombre: string;
  rivalEscudoUrl: string;
  fecha: string;
  hora: string;
  lugar: string;
  localidad?: string;
  santisoSide: "left" | "right";
  // Resumo / Cronoloxia
  golesLocal: string;
  golesRival: string;
  // Cronoloxia extra
  estadio: string;
  localSponsor: string;
  rivalSponsor: string;
  events: CronEvent[];
  // Próximos
  categoriasText: string;
  matches: NextMatch[];
  // O Noso 11
  jugadorFotoUrl: string;
  titulares: Player[];
  suplentes: Player[];
  // Celebración (el antiguo «anuncio multiusos»)
  multiusosTitulo: string;
  multiusosTexto: string;
  multiusosImg1Url: string;
  multiusosImg2Url: string;

  // Fichaje, renovación o vuelta (la foto es la de O Noso 11: `jugadorFotoUrl` y encuadre)
  fichaxeTipo: "fichaxe" | "renovacion" | "volta";
  fichaxeNombre: string;
  fichaxeApellido: string;
  fichaxeDetalle: string;
  fichaxeFrase: string;
  fichaxeConEscudo: boolean;
  /** Jugador de la plantilla con el que se rellenó el fichaje; vacío si se escribió a mano. */
  fichaxeJugadorId: string;
  // Comunicado oficial, parte médico o loito
  comunicadoTipo: TipoComunicado;
  comunicadoTitulo: string;
  comunicadoTexto: string;
  comunicadoFecha: string;
  comunicadoFirma: string;
  // Lotaría do club
  loteriaSorteo: "nadal" | "neno";
  loteriaAnio: number;
  /** Uno o dos números de cinco cifras, separados por coma o espacio. */
  loteriaNumeros: string;
  loteriaTitulo: string;
  /** Línea bajo el título; vacía, «Lotaría de Nadal 2026 do club». */
  loteriaSubtitulo: string;
  loteriaPrezo: string;
  loteriaXoga: string;
  loteriaPuntos: string;
  /** Otras formas de comprarla, bajo los puntos de venda. */
  loteriaNota: string;
  /** Foto o escaneo del décimo de verdad: si la hay, va en vez del dibujado. */
  loteriaDecimoFoto: string;
  /** Sorteo do Baúl: no todos los años lo hay. */
  loteriaBaul: boolean;
  loteriaBaulFoto: string;
  /** Encuadre de la foto del Baúl en su caja cuadrada: foco (0–1) y zoom (1–4). */
  loteriaBaulX: number;
  loteriaBaulY: number;
  loteriaBaulZoom: number;
  loteriaBaulTexto: string;
  /**
   * Campaña (`sorteo-año`) para la que se revisaron número, precio y puntos de venda. Si no es
   * la elegida, el formulario avisa: son datos de otra campaña.
   */
  loteriaCampanaRevisada: string;

  // Clasificación
  clasificacionTipo: "liga" | "copa";
  clasificacionNombre: string;
  clasificacionData: DatosClasificacion;
  /** Jornada de la tabla oficial («12»); vacía si es calculada o escrita a mano. */
  clasificacionJornada: string;

  showAssets: boolean;
}

/** Hueco por cubrir en el texto del Baúl: mientras quede alguno, el formulario avisa. */
export const HUECO_BAUL = "___";

/**
 * Texto del Baúl ya hecho (Iván, 22/11/2026): rifas y firmas a 3 € y los sitios de firmas de
 * 2026. Si otro año cambian, se cambian en el formulario (o se deja «___» y avisa).
 */
export const TEXTO_BAUL = [
  "Rifas individuais (3 €):",
  "Á venda a través de tod@s @s xogadores/as do club.",
  "Asina o teu número (3 €):",
  "Cadros de firmas en Cafetaría Solaina, Casa Suárez, Mesón Visantoña e no bar do campo de fútbol.",
].join("\n");

/** Campos del formulario con una foto de la lotaría subida a mano. */
export type FotoLoteria = "loteriaDecimoFoto" | "loteriaBaulFoto";

export interface AssetUrls {
  xunta: string;
  rfgf: string;
  xuntaIsLeft: boolean;
  sponsors: string[];
}

/**
 * Campaña de la lotaría para la que valen el número, los precios y los puntos de venda que trae
 * el formulario (Iván, 22/10/2026). Otra campaña (otro año u otro sorteo) pide revisarlos.
 */
export const CAMPANA_LOTERIA = "nadal-2026";

/** `sorteo-año` de lo elegido en el formulario, para compararlo con lo revisado. */
export const campanaLoteria = (f: Pick<FormState, "loteriaSorteo" | "loteriaAnio">) =>
  `${f.loteriaSorteo}-${f.loteriaAnio}`;

/** «Nadal 2026» o «Neno 2027» (el do Neno se sortea el año siguiente). */
export function nombreCampanaLoteria(campana: string) {
  const [sorteo, anio] = campana.split("-");
  return sorteo === "neno" ? `Neno ${Number(anio) + 1}` : `Nadal ${anio}`;
}
