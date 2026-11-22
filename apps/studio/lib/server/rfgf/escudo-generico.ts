import { claveNombre } from "@santiso/domain";
import sharp from "sharp";
import { coloresDeTexto } from "@/lib/rfgf/colores";

const GRAFITO = "#20242b";
const AMARILLO = "#f4c300";
const SIGLAS = /\b(?:[csua]\s*\.?\s*d|[cf]\s*\.?\s*f|f\s*\.?\s*c)\b\.?/giu;
const ARTICULOS = new Set([
  "a",
  "o",
  "os",
  "as",
  "el",
  "la",
  "los",
  "las",
  "de",
  "del",
  "da",
  "do",
  "das",
  "dos",
  "y",
  "e",
]);

export const quitarSiglasClub = (nombre: string) => nombre.replace(SIGLAS, " ");

export function inicialesEscudo(nombre: string): string {
  const palabras = claveNombre(quitarSiglasClub(nombre)).match(/[a-z0-9]+/g) ?? [];
  const significativas = palabras.filter((palabra) => !ARTICULOS.has(palabra));
  if (!significativas.length) return palabras[0]?.[0]?.toUpperCase() ?? "?";
  return significativas
    .slice(0, 3)
    .map((palabra) => palabra[0])
    .join("")
    .toUpperCase();
}

const hexValido = (color: string | null) =>
  /^#[0-9a-f]{6}$/i.test(color ?? "") ? color?.toLowerCase() : undefined;

export function coloresEscudo(datos: {
  color: string | null;
  color2: string | null;
  camiseta: string | null;
}) {
  const camiseta = coloresDeTexto(datos.camiseta).map(({ hex }) => hex);
  const principal = hexValido(datos.color) ?? camiseta[0] ?? GRAFITO;
  const segundo = [hexValido(datos.color2), ...camiseta, AMARILLO, GRAFITO].find(
    (color): color is string => Boolean(color && color !== principal),
  )!;
  return [principal, segundo] as const;
}

export async function dibujarEscudoGenerico(
  datos: Parameters<typeof coloresEscudo>[0] & { nombre: string },
) {
  const [principal, segundo] = coloresEscudo(datos);
  const iniciales = inicialesEscudo(datos.nombre);
  const silueta = "M18 19 Q60 5 102 19 V57 Q102 91 60 112 Q18 91 18 57 Z";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1440" height="1440" viewBox="0 0 120 120">
    <defs><clipPath id="escudo"><path d="${silueta}"/></clipPath></defs>
    <g clip-path="url(#escudo)">
      <path fill="${principal}" d="M0 0H120V120H0Z"/>
      <path fill="${segundo}" d="M0 75H120V120H0Z"/>
    </g>
    <path d="${silueta}" fill="none" stroke="${GRAFITO}" stroke-width="4"/>
    <rect x="24" y="41" width="72" height="35" rx="6" fill="${GRAFITO}"/>
    <text x="60" y="67" text-anchor="middle" fill="white" font-family="sans-serif" font-weight="bold" font-size="26">${iniciales}</text>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}
