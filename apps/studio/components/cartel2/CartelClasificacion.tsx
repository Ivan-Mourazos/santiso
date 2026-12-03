/* eslint-disable @next/next/no-img-element -- el cartel se exporta como imagen: sin optimizador */
import type { CSSProperties } from "react";
import {
  categoriaCartel,
  cuerpo,
  type DatosClasificacion,
  rondasDelCuadro,
  type FilaTabla,
} from "@/lib/cartel2/modelo";
import { Base } from "./Base";
import b from "./Base.module.css";
import s from "./CartelClasificacion.module.css";

/**
 * Clasificación: tabla de liga con el Santiso resaltado en amarillo, o el cuadro de una copa
 * por rondas. Las filas se ajustan al número de equipos (hasta 20 en una lámina). Las zonas de
 * Liga (ascenso, descenso…) van como un filete de color junto al puesto, con su leyenda al pie.
 */
export function CartelClasificacion({
  datos,
  historia = false,
}: {
  datos: DatosClasificacion;
  historia?: boolean;
}) {
  return (
    <Base
      compacto
      variante="club"
      historia={historia}
      className={historia ? s.historia : undefined}
      izquierda={{ escudo: datos.escudoClub, propio: true, color: "#f5c518" }}
      cabecera={{
        titulo: "Clasificación",
        subtitulo: [
          categoriaCartel(datos.categoria),
          datos.tipo === "liga" && datos.jornada ? `Xornada ${datos.jornada}` : "",
          datos.titulo,
        ]
          .filter(Boolean)
          .join(" · "),
      }}
      institucionales={datos.institucionales}
      patrocinadores={datos.patrocinadores}
    >
      {datos.tipo === "liga" ? (
        <Tabla datos={datos} alto={historia ? ALTO_TABLA.historia : ALTO_TABLA.publicacion} />
      ) : (
        <Cuadro datos={datos} />
      )}
    </Base>
  );
}

/**
 * Alto útil de la tabla, con su cabecera y la leyenda de zonas: 225–1150 en 4:5 y 540–1520 en
 * 9:16, sin tocar a los patrocinadores. Ancho de la columna del equipo sin escudo ni márgenes.
 */
const ALTO_TABLA = { publicacion: 925, historia: 980 } as const;
const ANCHO_EQUIPO = 520 - 12 - 14;
/** Ancho medio de una letra del nombre (negrita cursiva en mayúsculas), en em. */
const EM_NOMBRE = 0.46;

/** Zonas que salen en la tabla, una vez cada una y en el orden de los puestos. */
function zonasDe(filas: FilaTabla[]) {
  const vistas = new Map<string, { nombre: string; color: string }>();
  for (const f of filas)
    if (f.zona && !vistas.has(f.zona.nombre)) vistas.set(f.zona.nombre, f.zona);
  return [...vistas.values()];
}

function Tabla({
  datos,
  alto: altoTabla,
}: {
  datos: Extract<DatosClasificacion, { tipo: "liga" }>;
  alto: number;
}) {
  const filas = datos.filas;
  const zonas = zonasDe(filas);
  // La cabecera de la tabla ocupa 0,7 filas y la leyenda de zonas, si la hay, 1,3 (su línea
  // y el aire de encima). Con 14 equipos cada fila mide 60 px; con 16 o 20 encoge lo justo.
  const huecos = filas.length + 0.7 + (zonas.length ? 1.3 : 0);
  const alto = Math.max(34, Math.min(64, Math.floor(altoTabla / huecos)));
  const letra = Math.round(alto * 0.56);
  // El nombre va siempre en una línea: el que no cabe baja de cuerpo, no parte la fila.
  const anchoNombre = ANCHO_EQUIPO - alto * 0.75;
  const estilo = { "--fila": `${alto}px` } as CSSProperties;
  return (
    <table className={s.tabla} style={estilo} data-lectura-bloque>
      <thead>
        <tr>
          <th className={s.pos} />
          <th className={s.equipo} />
          <th>PJ</th>
          <th>G</th>
          <th>E</th>
          <th>P</th>
          <th>DG</th>
          <th className={s.pts}>PTS</th>
        </tr>
      </thead>
      <tbody>
        {filas.map((f) => (
          <tr
            key={`${f.posicion}-${f.nombre}`}
            className={f.propio ? s.propio : undefined}
            data-lectura-fila
          >
            <td
              className={`${b.display} ${s.pos}`}
              style={f.zona ? ({ "--zona": f.zona.color } as CSSProperties) : undefined}
              data-zona={f.zona ? f.zona.nombre : undefined}
            >
              {f.posicion}
            </td>
            <td className={s.equipo}>
              <span className={s.celdaEquipo}>
                {f.escudo ? <img src={f.escudo} alt="" /> : <span className={s.sinEscudo} />}
                <span
                  className={s.nombre}
                  style={{
                    fontSize: cuerpo(f.nombre.toUpperCase(), anchoNombre, letra, 16, EM_NOMBRE),
                  }}
                  data-lectura-columna
                >
                  {f.nombre.toUpperCase()}
                </span>
              </span>
            </td>
            <td>{f.pj}</td>
            <td>{f.pg}</td>
            <td>{f.pe}</td>
            <td>{f.pp}</td>
            <td>{f.gf - f.gc > 0 ? `+${f.gf - f.gc}` : f.gf - f.gc}</td>
            <td className={`${b.display} ${s.pts}`}>{f.pts}</td>
          </tr>
        ))}
      </tbody>
      {zonas.length > 0 && (
        <caption className={s.leyenda} data-lectura-bloque>
          {zonas.map((z) => (
            <span key={z.nombre} style={{ "--zona": z.color } as CSSProperties}>
              {z.nombre.toUpperCase()}
            </span>
          ))}
        </caption>
      )}
    </table>
  );
}

function Cuadro({ datos }: { datos: Extract<DatosClasificacion, { tipo: "copa" }> }) {
  // Las últimas rondas con cruces, como mucho cuatro; de las grandes, solo el del Santiso.
  const rondas = rondasDelCuadro(datos.rondas);
  // Con pocos partidos (una final, unas semifinales) todo va en grande y en una columna.
  const pocos = rondas.reduce((n, r) => n + r.partidos.length, 0) <= 4;
  const esSantiso = (nombre: string) => nombre.toLowerCase().includes("santiso");
  return (
    <div className={`${s.cuadro} ${pocos ? s.cuadroGrande : ""}`} data-lectura-bloque>
      {rondas.map((r) => (
        <section key={r.nombre} className={s.ronda}>
          <h2 className={b.display}>{r.nombre.toUpperCase()}</h2>
          <ul>
            {r.partidos.map((p, i) => (
              <li
                data-lectura-fila
                key={`${p.local}-${p.visitante}-${i}`}
                className={
                  esSantiso(p.local) || esSantiso(p.visitante) ? s.partidoPropio : undefined
                }
              >
                <span className={s.equipoCopa} data-lectura-columna>
                  {p.local.toUpperCase()}
                </span>
                <span className={`${b.display} ${s.marcadorCopa}`}>
                  {p.golesLocal === null || p.golesVisitante === null
                    ? "–"
                    : `${p.golesLocal}-${p.golesVisitante}`}
                </span>
                <span className={`${s.equipoCopa} ${s.derecha}`} data-lectura-columna>
                  {p.visitante.toUpperCase()}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
