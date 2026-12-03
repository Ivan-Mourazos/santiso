/* eslint-disable @next/next/no-img-element -- el cartel se exporta como imagen: sin optimizador */
import type { CSSProperties, ReactNode } from "react";
import {
  cuerpo,
  MEDIDAS,
  MEDIDAS_HISTORIA,
  urlLogo,
  type EquipoCartel,
} from "@/lib/cartel2/modelo";
import { FiltroRelieve } from "./Escudo";
import { ContenidoLegible } from "./ContenidoLegible";
import { anton, barlow } from "./fuentes";
import b from "./Base.module.css";

/** Lo que el fondo necesita de un equipo: su escudo (para el eco) y su color. */
type Lado = Pick<EquipoCartel, "escudo" | "propio" | "color" | "color2">;

/**
 * Colores de un lado: `base` rellena su mitad y `luz` es el brillo detrás del escudo. El
 * Santiso juega de amarillo y negro: su lado es negro con luz amarilla.
 */
export function coloresDe(lado: Lado | null | undefined) {
  if (!lado || lado.propio) {
    const base = "#0b0b0c";
    return {
      base,
      base2: base,
      luz: "color-mix(in srgb, #f5c518 55%, transparent)",
      luz2: "transparent",
    };
  }
  // Con segundo color, el fondo del lado lleva un segundo brillo. Sin él, `base2` repite la
  // base y `luz2` no pinta nada.
  const base = `color-mix(in srgb, ${lado.color} 62%, #06080b)`;
  return {
    base,
    base2: lado.color2 ? `color-mix(in srgb, ${lado.color2} 52%, #06080b)` : base,
    luz: `color-mix(in srgb, ${lado.color} 72%, transparent)`,
    luz2: lado.color2 ? `color-mix(in srgb, ${lado.color2} 70%, transparent)` : "transparent",
  };
}

/** Eco del escudo de un lado: grande, desenfocado y en gris. El color lo ponen las luces. */
function Eco({ lado, clase }: { lado: Lado | null | undefined; clase: string }) {
  if (!lado?.escudo) return null;
  return (
    <div className={`${b.eco} ${clase}`}>
      <img src={lado.escudo} alt="" />
    </div>
  );
}

/** Cabecera común de toda la familia: título grande y, debajo, de qué va. */
export interface CabeceraCartel {
  titulo: string;
  /** Categoría, jornada y competición; en las piezas del club, el club. */
  subtitulo?: string;
  /** Color del título: el amarillo del club salvo en partes médicos y loitos. */
  acento?: string;
}

/** Ancho de la cabecera: en 4:5 deja sitio a los logos de la derecha; en 9:16 va centrada. */
const ANCHO_CABECERA = { publicacion: 600, historia: 952 } as const;

/**
 * Lienzo común de todos los carteles, 1080 × 1350 (o 1080 × 1920 en historia): fondo por capas
 * (luces radiales fundidas de cada lado, eco en gris de cada escudo, trama de puntos, viñeta y
 * grano), la cabecera común con los logos institucionales y los patrocinadores. Cada plantilla
 * pone su contenido como `children` y lo coloca con su propio CSS por debajo de la cabecera.
 *
 * Sin franjas ni diagonales (Iván, 03/12/2026): solo luces redondas que se funden.
 *
 * - `diagonal` y `centro`: dos equipos, cada uno con su luz en su lado.
 * - `club`: un solo eco, el del escudo del club (piezas del club, clasificación, once).
 * - `sobrio`: comunicados y loitos, sin eco ni trama.
 */
export function Base({
  variante,
  izquierda,
  derecha,
  lineas = false,
  historia = false,
  compacto = false,
  cabecera,
  escudoEsquina = null,
  escudoGris = false,
  institucionales,
  patrocinadores,
  className = "",
  children,
}: {
  variante: "diagonal" | "centro" | "club" | "sobrio";
  izquierda?: Lado | null;
  derecha?: Lado | null;
  lineas?: boolean;
  /** Lienzo 9:16 de historia; cabecera y logos se apartan de lo que tapa Instagram. */
  historia?: boolean;
  /** Comprueba que el contenido se lea (y avisa en la vista previa si no cabe). */
  compacto?: boolean;
  cabecera?: CabeceraCartel;
  /** Piezas del club sin logos institucionales: el escudo va donde irían ellos. */
  escudoEsquina?: string | null;
  /** El escudo de la esquina en gris (loitos). */
  escudoGris?: boolean;
  institucionales: string[];
  patrocinadores: string[];
  className?: string;
  children: ReactNode;
}) {
  const i = coloresDe(izquierda);
  const d = coloresDe(derecha);
  const estilo = {
    "--izquierda-base": i.base,
    "--izquierda-base2": i.base2,
    "--izquierda-luz": i.luz,
    "--izquierda-luz2": i.luz2,
    "--derecha-base": d.base,
    "--derecha-base2": d.base2,
    "--derecha-luz": d.luz,
    "--derecha-luz2": d.luz2,
    "--acento-fondo": cabecera?.acento ?? "#f5c518",
    width: MEDIDAS.ancho,
    height: historia ? MEDIDAS_HISTORIA.alto : MEDIDAS.alto,
  } as CSSProperties;
  const conLogos = institucionales.length > 0;
  const esquina = !conLogos && escudoEsquina;
  const ancho = ANCHO_CABECERA[historia ? "historia" : "publicacion"];
  const marca = compacto || undefined;

  return (
    <div
      className={`${b.cartel} ${b[variante]} ${historia ? b.historia : ""} ${anton.variable} ${barlow.variable} ${className}`}
      style={estilo}
      data-cartel
    >
      <FiltroRelieve />
      <div className={b.fondo} />
      {variante !== "sobrio" && (
        <>
          <Eco lado={izquierda} clase={b.ecoIzquierda!} />
          <Eco lado={derecha} clase={b.ecoDerecha!} />
          <div className={b.trama} />
        </>
      )}
      {lineas && (
        <svg className={b.lineasCampo} viewBox="0 0 1080 1350" aria-hidden>
          <line x1="0" y1="660" x2="1080" y2="660" />
          <circle cx="540" cy="660" r="250" />
          <circle cx="540" cy="660" r="9" />
        </svg>
      )}
      <div className={b.vineta} />
      {variante !== "sobrio" && <div className={b.grano} />}

      {conLogos && (
        <div className={b.institucionales} data-lectura-bloque={marca}>
          {institucionales.map((logo) => (
            <img key={logo} src={urlLogo(logo)} alt="" />
          ))}
        </div>
      )}
      {esquina && (
        <img
          className={`${b.escudoEsquina} ${escudoGris ? b.escudoGris : ""}`}
          src={esquina}
          alt=""
        />
      )}

      {cabecera && (
        <header
          className={`${b.cabecera} ${!conLogos && !esquina ? b.cabeceraAncha : ""}`}
          style={{ "--acento": cabecera.acento ?? "#f5c518" } as CSSProperties}
          data-lectura-bloque={marca}
        >
          {/* Sin rol de encabezado: en la vista previa el cartel va dentro de la página y no
              debe mezclarse con sus títulos. */}
          <div
            className={b.titulo}
            style={{ fontSize: cuerpo(cabecera.titulo, ancho, 84, 54, 0.46) }}
          >
            {cabecera.titulo.toUpperCase()}
          </div>
          {cabecera.subtitulo && (
            <div className={b.subtitulo}>{cabecera.subtitulo.toUpperCase()}</div>
          )}
        </header>
      )}

      {compacto ? <ContenidoLegible>{children}</ContenidoLegible> : children}

      {patrocinadores.length > 0 && (
        <footer className={b.patrocinadores} data-lectura-bloque={marca}>
          {patrocinadores.map((logo) => (
            <img key={logo} src={urlLogo(logo)} alt="" />
          ))}
        </footer>
      )}
    </div>
  );
}
