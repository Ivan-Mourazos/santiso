import {
  CATEGORIA_MULTAS,
  NOMBRE_ESTADO_INFORME_MULTAS,
  euros,
  resumirBote,
  resumirMultas,
  type EstadoInformeMultas,
  type Multa,
  type PantallaMultas,
} from "./modelo";

export const MEDIDAS_INFORME_MULTAS = { anchoMm: 148, altoMm: 210, margenMm: 12 };

type DatosInforme = Pick<PantallaMultas, "temporada" | "multas" | "gastos"> & {
  personas?: Pick<PantallaMultas["personas"][number], "clave" | "nombre">[];
};
type Fila = Pick<Multa, "concepto" | "fecha" | "importeCentimos">;

export function crearInformeMultas(
  datos: DatosInforme,
  estado: EstadoInformeMultas,
  incluirBote: boolean,
  fecha: string,
) {
  const nombres = new Map(datos.personas?.map((persona) => [persona.clave, persona.nombre]));
  const multas = datos.multas.filter(
    (multa) => estado === "todas" || Boolean(multa.pagadaEn) === (estado === "pagadas"),
  );
  const filasPorPersona = new Map<string, (Fila & Pick<Multa, "pagadaEn">)[]>();
  for (const { personaClave, concepto, fecha, importeCentimos, pagadaEn } of multas) {
    const filas = filasPorPersona.get(personaClave) ?? [];
    filas.push({ concepto, fecha, importeCentimos, pagadaEn });
    filasPorPersona.set(personaClave, filas);
  }
  const resumen = resumirMultas(
    multas.map((multa) => ({
      ...multa,
      persona: nombres.get(multa.personaClave) ?? multa.persona,
    })),
  );

  let bote = null;
  if (incluirBote) {
    const { cobradoCentimos, gastadoCentimos, cajaCentimos, movimientos } = resumirBote(
      datos.multas,
      datos.gastos,
    );
    bote = {
      cobradoCentimos,
      gastadoCentimos,
      cajaCentimos,
      gastos: movimientos
        .filter((movimiento) => movimiento.tipo === "gasto")
        .map(({ concepto, fecha, importeCentimos }) => ({
          concepto,
          fecha,
          importeCentimos: -importeCentimos,
        })),
    };
  }

  return {
    temporada: datos.temporada?.nombre ?? null,
    estado,
    fecha,
    resumen: {
      personas: resumen.personas.length,
      multas: multas.length,
      totalCentimos: resumen.pendienteCentimos + resumen.boteCentimos,
      pendienteCentimos: resumen.pendienteCentimos,
      pagadoCentimos: resumen.boteCentimos,
    },
    grupos: resumen.personas.map((persona) => ({
      personaClave: persona.personaClave,
      persona: persona.persona,
      subtotalCentimos: persona.pendienteCentimos + persona.pagadoCentimos,
      pendienteCentimos: persona.pendienteCentimos,
      pagadoCentimos: persona.pagadoCentimos,
      filas: filasPorPersona.get(persona.personaClave) ?? [],
    })),
    bote,
  };
}

export function nombreInformeMultas(
  temporada: string | null,
  estado: EstadoInformeMultas,
  fecha: string,
): string {
  const saneada = temporada
    ?.normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `santiso-multas-${saneada || "sin-temporada"}-${estado}-${fecha}.pdf`;
}

const ENTIDADES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
const escapar = (texto: string) => texto.replace(/[&<>"']/g, (caracter) => ENTIDADES[caracter]!);
const fechaCorta = (fecha: string) => `${fecha.slice(8, 10)}/${fecha.slice(5, 7)}`;
const importe = (centimos: number) => escapar(euros(centimos));

type InformeMultas = ReturnType<typeof crearInformeMultas>;

function htmlBote(bote: NonNullable<InformeMultas["bote"]>): string {
  const gastos = bote.gastos.map(
    (gasto) => `<tr>
      <td class="fecha">${escapar(fechaCorta(gasto.fecha))}</td>
      <td>${escapar(gasto.concepto)}</td>
      <td class="importe">${importe(gasto.importeCentimos)}</td>
    </tr>`,
  );
  return `<section class="bote">
    <h2>Bote de la temporada</h2>
    <dl>
      <div><dt>Cobrado</dt><dd>${importe(bote.cobradoCentimos)}</dd></div>
      <div><dt>Gastado</dt><dd>${importe(bote.gastadoCentimos)}</dd></div>
      <div><dt>Saldo</dt><dd>${importe(bote.cajaCentimos)}</dd></div>
    </dl>
    ${
      gastos.length
        ? `<table>
      <thead><tr><th>Fecha</th><th>Gasto</th><th class="importe">Importe</th></tr></thead>
      <tbody>${gastos.join("")}</tbody>
    </table>`
        : "<p>No hay gastos anotados.</p>"
    }
  </section>`;
}

export function htmlInformeMultas(
  informe: InformeMultas,
  fuentes: { marcador: string; manrope: string },
): string {
  const { temporada, estado, fecha, resumen, grupos, bote } = informe;
  const { anchoMm, altoMm, margenMm } = MEDIDAS_INFORME_MULTAS;
  const titulo = escapar(`Multas del ${CATEGORIA_MULTAS}`);
  const todas = estado === "todas";
  const total = todas ? resumen.pendienteCentimos : resumen.totalCentimos;
  const bloques = grupos.map((grupo) => {
    const nombre = escapar(grupo.persona);
    const saldo = todas
      ? grupo.pendienteCentimos > 0
        ? `Pendiente ${importe(grupo.pendienteCentimos)}`
        : "Al día"
      : importe(grupo.subtotalCentimos);
    const filas = grupo.filas.map(
      (fila) => `<li${fila.pagadaEn ? ' class="pagada"' : ""}>
        <span class="fecha">${escapar(fechaCorta(fila.fecha))}</span>
        <span>${escapar(fila.concepto)}${fila.pagadaEn ? `<small>Pagada el ${escapar(fechaCorta(fila.pagadaEn))}</small>` : ""}</span>
        <span class="importe">${importe(fila.importeCentimos)}</span>
      </li>`,
    );
    return `<section class="grupo">
      <div class="persona">
        <h2>${nombre}</h2>
        <div class="saldo"><strong>${saldo}</strong>${todas ? `<small>Cobrado ${importe(grupo.pagadoCentimos)}</small>` : ""}</div>
      </div>
      <ul>${filas.join("")}</ul>
      <template><p class="continuacion">${nombre} (sigue)</p></template>
    </section>`;
  });
  const vacio = estado === "todas" ? "No hay multas." : `No hay multas ${estado}.`;

  return `<!doctype html>
  <html lang="es">
  <head>
    <meta charset="utf-8">
    <title>${titulo}</title>
    <style>
      @font-face {
        font-family: Marcador;
        src: url("data:font/woff2;base64,${escapar(fuentes.marcador)}") format("woff2");
        font-weight: 100 900;
      }
      @font-face {
        font-family: Manrope;
        src: url("data:font/woff2;base64,${escapar(fuentes.manrope)}") format("woff2");
        font-weight: 200 800;
      }
      :root {
        --amarillo: #f5c518; /* --ui-accent del Studio */
        --secundario: #5a5a5a;
        --filete: #e3e3e3;
        print-color-adjust: exact;
      }
      @page { size: ${anchoMm}mm ${altoMm}mm; }
      * { box-sizing: border-box; }
      body { width: ${anchoMm - 2 * margenMm}mm; margin: 0; background: #ffffff; color: #000000; font: 10.5pt/1.4 Manrope, sans-serif; }
      h1, h2, p, ul, dl, dd { margin: 0; }
      header, .persona { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
      header, .resumen { break-inside: avoid; }
      header p { color: var(--secundario); overflow-wrap: anywhere; }
      h1 { font: 800 39pt/1 Marcador, sans-serif; margin-bottom: 5px; overflow-wrap: anywhere; }
      .total { background: var(--amarillo); padding: 8px 12px; font: 800 29pt/1 Marcador, sans-serif; }
      .resumen { margin: 14px 0 16px; padding: 8px 0; border-block: 1px solid var(--filete); }
      .desglose { display: flex; gap: 16px; margin-top: 4px; }
      .grupo { margin: 0 0 13px; border-left: 3px solid var(--amarillo); padding-left: 9px; }
      .persona { break-after: avoid; padding: 0 0 4px; }
      .persona h2 { font: 700 13pt/1.3 Manrope, sans-serif; overflow-wrap: anywhere; }
      .saldo { text-align: right; font-variant-numeric: tabular-nums; }
      .persona strong { font: 800 18pt/1 Marcador, sans-serif; }
      .pagina-nueva { break-before: page; }
      .continuacion { break-after: avoid; padding-bottom: 4px; color: var(--secundario); font-size: 9pt; overflow-wrap: anywhere; }
      ul { padding: 0; list-style: none; }
      li { display: grid; grid-template-columns: 3.5em minmax(0, 1fr) auto; gap: 6px; }
      li, tr { break-inside: avoid; }
      li, td, th { padding: 5px 0; border-top: 1px solid var(--filete); }
      li span, td { overflow-wrap: anywhere; }
      .fecha, .importe, .total, .persona strong, dd { font-variant-numeric: tabular-nums; white-space: nowrap; }
      .importe { text-align: right; }
      .pagada, .fecha, small, dt { color: var(--secundario); }
      small { display: block; }
      .bote { margin-top: 19px; break-inside: avoid; }
      .bote h2 { font: 800 24pt/1.12 Marcador, sans-serif; break-after: avoid; }
      dl { display: flex; gap: 22px; margin: 9px 0; break-inside: avoid; }
      dd { font-weight: 800; }
      table { border-collapse: collapse; width: 100%; }
      th { text-align: left; }
      td + td, th + th { padding-left: 8px; }
    </style>
  </head>
  <body>
    <header>
      <div>
        <h1>${titulo}</h1>
        <p>${escapar(temporada ?? "Sin temporada activa")}</p>
        <p class="fecha">${escapar(NOMBRE_ESTADO_INFORME_MULTAS[estado])} a ${escapar(fechaCorta(fecha))}/${escapar(fecha.slice(0, 4))}</p>
      </div>
      <strong class="total">${importe(total)}</strong>
    </header>
    <main>
      <div class="resumen">
        <p>${resumen.personas} ${resumen.personas === 1 ? "persona" : "personas"}, ${resumen.multas} ${resumen.multas === 1 ? "multa" : "multas"}</p>
        ${
          todas
            ? `<p class="desglose"><span>Pendiente <strong class="importe">${importe(resumen.pendienteCentimos)}</strong></span>
          <span>Cobrado <strong class="importe">${importe(resumen.pagadoCentimos)}</strong></span></p>`
            : ""
        }
      </div>
      ${bloques.length ? bloques.join("") : `<p>${escapar(vacio)}</p>`}
      ${bote ? htmlBote(bote) : ""}
    </main>
  </body>
  </html>`;
}
