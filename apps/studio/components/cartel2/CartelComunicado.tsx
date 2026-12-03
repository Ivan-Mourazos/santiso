import type { CSSProperties } from "react";
import { TIPOS_COMUNICADO, type DatosComunicado } from "@/lib/cartel2/modelo";
import { Base } from "./Base";
import b from "./Base.module.css";
import s from "./CartelComunicado.module.css";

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

/** «2026-10-17» → «17 de outubro de 2026»; vacío si no hay fecha. */
export function fechaLarga(fecha: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fecha);
  return m ? `${Number(m[3])} de ${MESES[Number(m[2]) - 1]} de ${m[1]}` : "";
}

/**
 * Comunicado oficial, parte médico o loito: sobrio, como los de un club profesional. La
 * cabecera común (el tipo en su color y el club) con el escudo en la esquina; debajo, título,
 * texto en párrafos y, al pie, fecha y firma. Sin patrocinadores, eco ni trama.
 */
export function CartelComunicado({
  datos,
  historia = false,
}: {
  datos: DatosComunicado;
  historia?: boolean;
}) {
  const tipo = TIPOS_COMUNICADO[datos.tipo];
  const largo = datos.texto.length;
  // En 9:16 la columna es más alta: el texto puede ir un punto más grande.
  const extra = historia ? 4 : 0;
  const cuerpoTexto = (largo <= 320 ? 38 : largo <= 600 ? 33 : largo <= 900 ? 29 : 26) + extra;
  const cuerpoTitulo = datos.titulo.length <= 30 ? 84 : datos.titulo.length <= 60 ? 68 : 56;
  const fecha = fechaLarga(datos.fecha);

  return (
    <Base
      compacto
      variante="sobrio"
      historia={historia}
      className={historia ? s.historia : undefined}
      cabecera={{ titulo: tipo.etiqueta, subtitulo: "Unión Deportiva Santiso", acento: tipo.acento }}
      escudoEsquina={datos.escudoClub}
      escudoGris={datos.tipo === "loito"}
      institucionales={[]}
      patrocinadores={[]}
    >
      <div className={s.contenido} style={{ "--acento": tipo.acento } as CSSProperties}>
        {datos.titulo && (
          <h2
            className={`${b.display} ${s.titulo}`}
            style={{ fontSize: cuerpoTitulo }}
            data-lectura-bloque
            data-lectura-columna
          >
            {datos.titulo.toUpperCase()}
          </h2>
        )}
        <div
          className={s.texto}
          style={{ fontSize: cuerpoTexto }}
          data-lectura-bloque
          data-lectura-columna
        >
          {datos.texto
            .split(/\n\s*\n/)
            .filter((p) => p.trim())
            .map((parrafo, i) => (
              <p key={i}>{parrafo.trim()}</p>
            ))}
        </div>
        {(fecha || datos.firma) && (
          <footer className={s.pie} data-lectura-bloque>
            {fecha && <span>Santiso, {fecha}</span>}
            {datos.firma && <strong>{datos.firma}</strong>}
          </footer>
        )}
      </div>
    </Base>
  );
}
