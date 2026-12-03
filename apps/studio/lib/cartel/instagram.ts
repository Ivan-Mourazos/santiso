/**
 * Texto para Instagram de cada cartel, en gallego. Sale del mismo formulario que el cartel y se
 * puede retocar en pantalla antes de copiarlo. Corto, con lo que no se ve en la imagen (goles con
 * minuto, tarjetas, campo) y pocos hashtags: los que de verdad usa el club.
 */
import type { FormState, TemplateId } from "@/components/admin/cartel/types";
import type { FilaCartelClasificacion } from "./types";
import { importeLoteria, numerosLoteria } from "@/lib/cartel2/formulario";

const DIAS = ["domingo", "luns", "martes", "mércores", "xoves", "venres", "sábado"];
const MESES = [
  "xaneiro",
  "febreiro",
  "marzo",
  "abril",
  "maio",
  "xuño",
  "xullo",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "decembro",
];

/** Límite de Instagram para el pie de una publicación. */
export const LIMITE_INSTAGRAM = 2200;

/** «2026-10-04» → «Domingo 4 de outubro»; vacío si no hay fecha válida. */
export function dataLonga(fecha: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(fecha);
  if (!m) return "";
  const [, a, mes, d] = m;
  // Mediodía UTC: el día de la semana no depende de la zona horaria.
  const dia = new Date(Date.UTC(Number(a), Number(mes) - 1, Number(d), 12)).getUTCDay();
  const texto = `${DIAS[dia]} ${Number(d)} de ${MESES[Number(mes) - 1]}`;
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

const nomeClub = (categoria: string) =>
  categoria === "Veteranos" ? "UD Santiso FC Solaina" : "UD Santiso FC";

const etiquetaCategoria = (categoria: string) =>
  categoria === "Veteranos" ? "Veteranos" : "Sénior";

/** Hashtags del club: fijos, categoría y, si es copa, #Copa. Sin repetidos. */
function hashtags(categoria: string, ...extra: string[]): string {
  const lista = [
    "#UDSantiso",
    categoria === "Veteranos" ? "#Veteranos" : "#Senior",
    ...extra,
    "#FutbolGalego",
    "#FamiliaAurinegra",
  ];
  return [...new Set(lista.filter(Boolean))].join(" ");
}

const esCopa = (competicion: string) => /copa/i.test(competicion);

/** «Xornada 2 · Tercera Futgal - Grupo 3» con lo que haya. */
function cabeceraCompeticion(jornada: string, competicion: string): string {
  const partes = [];
  if (jornada.trim() && !esCopa(competicion)) partes.push(`Xornada ${jornada.trim()}`);
  if (competicion.trim()) partes.push(competicion.trim());
  return partes.join(" · ");
}

/** Línea «Local – Visitante» según el lado del Santiso. */
function cruce(categoria: string, rival: string, santisoLocal: boolean, sep = " – "): string {
  const club = nomeClub(categoria);
  const otro = rival.trim() || "Rival";
  return santisoLocal ? `${club}${sep}${otro}` : `${otro}${sep}${club}`;
}

// ─── Por plantilla ──────────────────────────────────────────────────────────────────────

function textoPrevia(f: FormState): string {
  const santisoLocal = f.santisoSide === "left";
  const data = dataLonga(f.fecha);
  const linhas = [
    `📣 ${etiquetaCategoria(f.categoria).toUpperCase()} · ${cabeceraCompeticion(f.jornada, f.competicion)}`.replace(
      / · $/,
      "",
    ),
    "",
    `🆚 ${cruce(f.categoria, f.rivalNombre, santisoLocal)}`,
    `🗓️ ${data || "Data por confirmar"}${f.hora ? ` · ${f.hora} h` : ""}`,
  ];
  if (f.lugar.trim()) linhas.push(`📍 ${f.lugar.trim()}`);
  linhas.push(
    "",
    santisoLocal ? "Vémonos no campo. Todos a animar! 💛🖤" : "Toca saír fóra. Imos con todo! 💛🖤",
    "",
    hashtags(f.categoria, esCopa(f.competicion) ? "#Copa" : "#Previa"),
  );
  return linhas.join("\n");
}

function textoProximos(f: FormState): string {
  const partidos = f.matches.filter((m) => m.rival.trim()).slice(0, 4);
  if (partidos.length === 0) return "";
  const linhas = ["🗓️ AXENDA DA FIN DE SEMANA", ""];
  for (const m of partidos) {
    const santisoLocal = m.santisoSide === "left";
    linhas.push(`⚽ ${etiquetaCategoria(m.categoria).toUpperCase()}`);
    linhas.push(cruce(m.categoria, m.rival, santisoLocal));
    const data = dataLonga(m.fecha);
    linhas.push(`${data || "Data por confirmar"}${m.hora ? ` · ${m.hora} h` : ""}`);
    if (m.lugar?.trim()) linhas.push(`📍 ${m.lugar.trim()}`);
    linhas.push("");
  }
  linhas.push(
    "👉 Desliza para ver cada partido.",
    "Contamos contigo! 💛🖤",
    "",
    hashtags(
      partidos[0]!.categoria,
      ...(partidos.some((m) => m.categoria === "Veteranos") ? ["#Veteranos"] : []),
      ...(partidos.some((m) => m.categoria === "Senior") ? ["#Senior"] : []),
      "#Axenda",
    ),
  );
  return linhas.join("\n");
}

function textoResultado(f: FormState): string {
  if (!f.golesLocal.trim() || !f.golesRival.trim()) return "";
  const marcador = cruce(
    f.categoria,
    f.rivalNombre,
    f.santisoSide === "left",
    ` ${f.golesLocal}–${f.golesRival} `,
  );
  const contexto = f.actaPendiente
    ? "Acta pendente"
    : cabeceraCompeticion(f.jornada, f.competicion);
  return [marcador, contexto, "#UDSantiso"].filter(Boolean).join("\n");
}

function textoOnce(f: FormState): string {
  if (!f.titulares.some((j) => j.nome.trim())) return "";
  return [
    f.oncePrevisto ? "O Noso 11 · Once proposto" : "O Noso 11",
    cruce(f.categoria, f.rivalNombre, f.santisoSide === "left"),
    "#UDSantiso",
  ].join("\n");
}

const TEMAS: Record<string, { cabeza: string; tag: string }> = {
  celebracion: { cabeza: "🎉", tag: "#Celebracion" },
  medico: { cabeza: "🩹 PARTE MÉDICO", tag: "" },
  fichaje: { cabeza: "✍️ NOVA INCORPORACIÓN", tag: "#Fichaxe" },
  despedida: { cabeza: "💛🖤 COMUNICADO", tag: "" },
  formal: { cabeza: "📢 COMUNICADO OFICIAL", tag: "#Comunicado" },
};

/** Compacto: cabeza con el título, el texto tal cual se escribió y la etiqueta del club. */
function textoAnuncio(f: FormState): string {
  const tema = TEMAS[f.multiusosTema] ?? TEMAS.formal!;
  const titulo = f.multiusosTitulo.trim();
  return [
    titulo ? `${tema.cabeza} ${titulo.toUpperCase()}`.trim() : tema.cabeza,
    f.multiusosTexto.trim(),
    "#UDSantiso",
  ]
    .filter(Boolean)
    .join("\n");
}

/** Compacto: qué tabla es, dónde va el Santiso (los mismos puntos que el cartel) y la etiqueta. */
function textoClasificacion(f: FormState): string {
  const categoria = etiquetaCategoria(f.categoria);
  const nome = f.clasificacionNombre.trim();
  if (f.clasificacionTipo === "copa") {
    return [`🏆 ${nome || "Copa"} · ${categoria}`, "Así está o cadro.", "#UDSantiso"].join("\n");
  }
  const filas = (f.clasificacionData as FilaCartelClasificacion[]).filter((x) => "pts" in x);
  const indice = filas.findIndex((x) => /santiso/i.test(x.nombre));
  const cabeza = [
    "📊 Clasificación",
    categoria,
    f.clasificacionJornada ? `Xornada ${f.clasificacionJornada}` : "",
    nome,
  ]
    .filter(Boolean)
    .join(" · ");
  let posto = "Así queda a táboa.";
  if (indice >= 0) {
    const nosa = filas[indice]!;
    const puntos = nosa.pts === 1 ? "punto" : "puntos";
    posto = `Imos ${nosa.posicion ?? indice + 1}º con ${nosa.pts} ${puntos} (${nosa.pg}V ${nosa.pe}E ${nosa.pp}D).`;
  }
  return [cabeza, posto, "#UDSantiso"].join("\n");
}

function textoLoteria(f: FormState): string {
  const numeros = numerosLoteria(f.loteriaNumeros);
  if (numeros.length === 0) return "";
  const nadal = f.loteriaSorteo === "nadal";
  const prezo = importeLoteria(f.loteriaPrezo);
  const xoga = importeLoteria(f.loteriaXoga);
  const sorteo = nadal
    ? `LOTARÍA DE NADAL ${f.loteriaAnio}`
    : `SORTEO DO NENO ${f.loteriaAnio + 1}`;
  const linhas = [
    `🍀 ${sorteo}`,
    "",
    `Xa está dispoñible a lotaría ${nadal ? "de Nadal" : "do Neno"} do club: ${numeros.length === 2 ? "números" : "número"} ${numeros.join(" e ")}.`,
  ];
  if (prezo) {
    const resto = xoga ? Number(prezo.replace(",", ".")) - Number(xoga.replace(",", ".")) : 0;
    linhas.push(
      resto > 0
        ? `Prezo: ${xoga} € ${xoga === "20" ? "décimo" : "xogados"} + ${String(resto).replace(".", ",")} € donativo.`
        : `Prezo: ${prezo} €.`,
    );
  }
  const lineas = (t: string) =>
    t
      .split("\n")
      .map((p) => p.trim())
      .filter(Boolean);
  const puntos = lineas(f.loteriaPuntos);
  if (puntos.length) linhas.push("", "📍 Puntos de venda:", ...puntos.map((p) => `· ${p}`));
  if (f.loteriaNota.trim()) linhas.push(f.loteriaNota.trim());
  if (f.loteriaBaul) {
    linhas.push("", "🧺 SORTEO DO BAÚL");
    linhas.push(...lineas(f.loteriaBaulTexto).map((l) => (l.endsWith(":") ? `\n${l}` : l)));
  }
  linhas.push("", "Grazas polo voso apoio! 💛🖤", "", "#UDSantiso #Lotaria");
  return linhas.join("\n");
}

/** Texto para el pie de la publicación del cartel; vacío si aún no hay datos con qué hacerlo. */
export function textoInstagram(tipo: TemplateId, f: FormState): string {
  switch (tipo) {
    case "partido":
      return textoPrevia(f);
    case "proximos":
      return textoProximos(f);
    case "resumo":
      return textoResultado(f);
    case "despues":
      return textoResultado(f);
    case "cronoloxia":
      return textoResultado(f);
    case "noso11":
      return textoOnce(f);
    case "multiusos":
      return textoAnuncio(f);
    case "clasificacion":
      return textoClasificacion(f);
    case "fichaxe": {
      const etiqueta = {
        fichaxe: "NOVA INCORPORACIÓN",
        renovacion: "RENOVACIÓN",
        volta: "VOLVE A CASA",
      };
      const quen = [f.fichaxeNombre.trim(), f.fichaxeApellido.trim()].filter(Boolean).join(" ");
      // Compacto: quién, su demarcación o procedencia y su frase, si la hay.
      return [
        `✍️ ${etiqueta[f.fichaxeTipo]}${quen ? `: ${quen}` : ""}`,
        f.fichaxeDetalle.trim(),
        f.fichaxeFrase.trim() && `«${f.fichaxeFrase.trim()}»`,
        "#UDSantiso",
      ]
        .filter(Boolean)
        .join("\n");
    }
    case "loteria":
      return textoLoteria(f);
    case "comunicado":
      return [f.comunicadoTitulo.trim().toUpperCase(), f.comunicadoTexto.trim(), "#UDSantiso"]
        .filter(Boolean)
        .join("\n\n");
  }
}
