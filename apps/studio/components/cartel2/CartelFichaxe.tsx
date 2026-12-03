/* eslint-disable @next/next/no-img-element -- el cartel se exporta como imagen: sin optimizador */
import { TIPOS_FICHAXE, urlFoto, type DatosFichaxe } from "@/lib/cartel2/modelo";
import { Base } from "./Base";
import b from "./Base.module.css";
import s from "./CartelFichaxe.module.css";

/**
 * Fichaje, renovación o vuelta al estilo de los clubs profesionales: la foto ocupa todo el
 * cartel y abajo va solo el texto. Cabecera común con el tipo; sin logos ni patrocinadores, el
 * escudo pequeño en la esquina es opcional. Sin foto, el fondo del club con el eco del escudo
 * en gris, como el resto de la familia (nunca teñido del color del escudo).
 */
export function CartelFichaxe({
  datos,
  historia = false,
}: {
  datos: DatosFichaxe;
  historia?: boolean;
}) {
  const grande = (datos.apellido || datos.nombre || "NOME").toUpperCase();
  const pequeno = datos.apellido ? datos.nombre.toUpperCase() : "";
  // Una línea de 952 px con la display condensada.
  const cuerpo = Math.max(110, Math.min(250, Math.floor(952 / (grande.length * 0.47))));
  const { foto } = datos;

  return (
    <Base
      compacto
      variante="club"
      historia={historia}
      className={historia ? s.historia : undefined}
      izquierda={foto ? null : { escudo: datos.escudoClub, propio: true, color: "#f5c518" }}
      cabecera={{ titulo: TIPOS_FICHAXE[datos.tipo], subtitulo: "Unión Deportiva Santiso" }}
      escudoEsquina={datos.conEscudo ? datos.escudoClub : null}
      institucionales={[]}
      patrocinadores={[]}
    >
      {foto && (
        <img
          className={s.foto}
          src={urlFoto(foto.url)}
          alt=""
          style={{
            objectPosition: `${foto.x * 100}% ${foto.y * 100}%`,
            transform: `scale(${Math.max(1, foto.zoom)})`,
            transformOrigin: `${foto.x * 100}% ${foto.y * 100}%`,
          }}
        />
      )}
      {foto && <div className={s.sombra} />}
      <div className={s.texto} data-lectura-bloque data-lectura-columna>
        {pequeno && <div className={s.nombre}>{pequeno}</div>}
        <h2 className={`${b.display} ${s.apellido}`} style={{ fontSize: cuerpo }}>
          {grande}
        </h2>
        {datos.detalle && <div className={s.detalle}>{datos.detalle.toUpperCase()}</div>}
        {datos.frase && <p className={s.frase}>«{datos.frase}»</p>}
      </div>
    </Base>
  );
}
