/* eslint-disable @next/next/no-img-element -- el cartel se exporta como imagen: sin optimizador */
import type { DatosAnuncio } from "@/lib/cartel2/modelo";
import { Base } from "./Base";
import b from "./Base.module.css";
import s from "./CartelAnuncio.module.css";

/**
 * Celebración: cabecera común, título enorme en hasta tres líneas, texto y una o dos imágenes.
 * Fondo del club con el eco del escudo en gris.
 */
export function CartelAnuncio({
  datos,
  historia = false,
}: {
  datos: DatosAnuncio;
  historia?: boolean;
}) {
  const titulo = datos.titulo || "CELEBRACIÓN";
  // Hasta tres líneas de 952 px con la display condensada.
  const cuerpoTitulo = Math.max(
    76,
    Math.min(datos.texto ? 112 : 156, Math.floor((3 * 952) / (titulo.length * 0.5))),
  );
  const imagenes = datos.imagenes.slice(0, 2);

  return (
    <Base
      compacto
      variante="club"
      historia={historia}
      className={historia ? s.historia : undefined}
      cabecera={{ titulo: "Celebración", subtitulo: "Unión Deportiva Santiso" }}
      izquierda={{ escudo: datos.escudoClub, propio: true, color: "#f5c518" }}
      institucionales={datos.institucionales}
      patrocinadores={datos.patrocinadores}
    >
      <div className={`${s.contenido} ${imagenes.length === 0 ? s.sinImagenes : ""}`}>
        <h2
          className={`${b.display} ${s.titulo}`}
          style={{ fontSize: cuerpoTitulo }}
          data-lectura-bloque
          data-lectura-columna
        >
          {titulo.toUpperCase()}
        </h2>
        {datos.texto && (
          <p className={s.texto} data-lectura-bloque data-lectura-columna>
            {datos.texto}
          </p>
        )}
        {imagenes.length > 0 && (
          <div
            className={`${s.imagenes} ${imagenes.length === 2 ? s.dos : ""}`}
            data-lectura-bloque
          >
            {imagenes.map((url) => (
              <img key={url} src={url} alt="" />
            ))}
          </div>
        )}
      </div>
    </Base>
  );
}
