/**
 * Lectura de la página pública de una jornada: equipos, actas cerradas y estados que el PDF
 * omite, como una suspensión.
 *
 * Los marcadores NO se leen de aquí: la web los pinta de forma que no se puedan copiar por
 * programa. Salen del PDF de cada acta, que es la descarga que la propia web ofrece.
 */

export interface PartidoRfgf {
  local: string;
  visitante: string;
  escudoLocal: string | null;
  escudoVisitante: string | null;
  /** Código del acta. `null` mientras el partido no tiene acta cerrada. */
  codActa: string | null;
  estado?: "suspendido" | "aplazado";
}

const INTERRUPCION =
  /<(?:span\s+class=["']?icon_text["']?\s*>\s*(?:Partido\s+)?|b>\s*Partido\s+)(Suspendido|Aplazado)\s*</iu;

const ENLACE_EQUIPO = /NFG_VisEquipos\?[^"']*Codigo_Equipo=\d+["'][^>]*>([^<]+)</g;
const ORIGEN_RFGF = "https://www.futgal.es";

function esRutaEscudoRfgf(ruta: string) {
  return /^\/pnfg\/pimg\/Clubes\/[^/]+\.(jpe?g|png|webp|gif|avif)$/i.test(ruta);
}

export function esEscudoCdnRfgf(url: URL) {
  return (
    url.origin === "https://rfgf.filesnovanet.es" &&
    !url.username &&
    !url.password &&
    esRutaEscudoRfgf(url.pathname)
  );
}

export function direccionesEscudo(html: string): string[] {
  const direcciones = [];
  for (const [etiqueta] of html.matchAll(/<img\b[^>]*>/gi)) {
    const src = /\ssrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i.exec(etiqueta);
    const ruta = src?.[1] ?? src?.[2] ?? src?.[3];
    if (!ruta) continue;
    const url = URL.parse(texto(ruta), ORIGEN_RFGF);
    if (!url) continue;
    if (esEscudoCdnRfgf(url) || (url.origin === ORIGEN_RFGF && esRutaEscudoRfgf(url.pathname))) {
      direcciones.push(url.href);
    }
  }
  return direcciones;
}

function escudosPorEnlace(html: string) {
  const escudos = new Map<number, string>();
  for (const celda of html.matchAll(/<td\b[^>]*>(?:(?!<\/?td\b|<\/?tr\b)[\s\S])*?<\/td>/gi)) {
    const [equipo, otro] = [...celda[0].matchAll(ENLACE_EQUIPO)];
    if (!equipo || otro) continue;
    const [escudo, segundo] = direccionesEscudo(celda[0]);
    if (escudo && !segundo) escudos.set(celda.index + equipo.index, escudo);
  }
  return escudos;
}

const ENTIDADES: Record<string, string> = {
  amp: "&",
  quot: '"',
  apos: "'",
  nbsp: " ",
  aacute: "á",
  eacute: "é",
  iacute: "í",
  oacute: "ó",
  uacute: "ú",
  ntilde: "ñ",
  Aacute: "Á",
  Eacute: "É",
  Iacute: "Í",
  Oacute: "Ó",
  Uacute: "Ú",
  Ntilde: "Ñ",
  uuml: "ü",
  Uuml: "Ü",
};

function texto(html: string): string {
  return html
    .replace(/&#(\d+);/g, (_, codigo: string) => String.fromCodePoint(Number(codigo)))
    .replace(/&([a-zA-Z]+);/g, (entera, nombre: string) => ENTIDADES[nombre] ?? entera)
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Los partidos de la página, en su orden. Cada partido son dos enlaces de equipo (local y
 * visitante); si entre ellos hay un enlace «Acta del partido», el acta está cerrada.
 */
export function partidosDeJornada(html: string): PartidoRfgf[] {
  const marcas = [
    ...html.matchAll(
      new RegExp(ENLACE_EQUIPO.source + String.raw`|NFG_CmpPartido\?[^"'\s>]*CodActa=(\d+)`, "g"),
    ),
  ];
  const escudos = escudosPorEnlace(html);
  const partidos: PartidoRfgf[] = [];
  let local: string | null = null;
  let escudoLocal: string | null = null;
  let finDelLocal = 0;
  let codActa: string | null = null;
  for (const marca of marcas) {
    if (marca[2]) {
      // Un acta solo cuenta si ya se ha visto el equipo local de su partido.
      if (local !== null) codActa = marca[2];
      continue;
    }
    const equipo = texto(marca[1] ?? "");
    if (!equipo) continue;
    if (local === null) {
      local = equipo;
      escudoLocal = escudos.get(marca.index) ?? null;
      finDelLocal = marca.index + marca[0].length;
      continue;
    }
    const aviso = INTERRUPCION.exec(html.slice(finDelLocal, marca.index))?.[1];
    const estado = aviso
      ? aviso.toLowerCase() === "suspendido"
        ? "suspendido"
        : "aplazado"
      : null;
    partidos.push({
      local,
      visitante: equipo,
      escudoLocal,
      escudoVisitante: escudos.get(marca.index) ?? null,
      codActa: estado ? null : codActa,
      ...(estado && { estado }),
    });
    local = null;
    codActa = null;
  }
  return partidos;
}
