import {
  CATEGORIA_MULTAS,
  NOMBRE_ESTADO_INFORME_MULTAS,
  euros,
  resumirBote,
  resumirMultas,
  type EstadoInformeMultas,
  type PantallaMultas,
} from "./modelo";

export const MEDIDAS_INFORME_MULTAS = {
  anchoMm: 210,
  altoMm: 297,
  margenMm: 12,
  textoPt: 10.5,
  minimoPt: 9,
};

type DatosInforme = Pick<PantallaMultas, "temporada" | "multas" | "gastos"> & {
  personas?: Pick<PantallaMultas["personas"][number], "clave" | "nombre">[];
};
type Motivo = { concepto: string; cantidad: number; importeCentimos: number };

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
  const motivosPorPersona = new Map<string, Map<string, Motivo>>();
  for (const multa of multas) {
    const { personaClave, concepto, importeCentimos } = multa;
    const motivos = motivosPorPersona.get(personaClave) ?? new Map<string, Motivo>();
    const motivo = motivos.get(concepto) ?? { concepto, cantidad: 0, importeCentimos: 0 };
    motivo.cantidad++;
    motivo.importeCentimos += importeCentimos;
    motivos.set(concepto, motivo);
    motivosPorPersona.set(personaClave, motivos);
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
      pendienteCentimos: resumen.pendienteCentimos,
      pagadoCentimos: resumen.boteCentimos,
    },
    grupos: resumen.personas.map((persona) => ({
      ...persona,
      motivos: [...(motivosPorPersona.get(persona.personaClave)?.values() ?? [])],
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

/** Un motivo por línea: qué, cuántas veces y cuánto suma. */
function htmlMotivo({ concepto, cantidad, importeCentimos }: Motivo): string {
  return `<li><span class="concepto">${escapar(concepto)}</span><span class="veces">${cantidad} ${cantidad === 1 ? "vez" : "veces"}</span><span class="importe">${importe(importeCentimos)}</span></li>`;
}

function htmlBote(bote: NonNullable<InformeMultas["bote"]>): string {
  const gastos = bote.gastos.map(
    (gasto) => `<tr>
      <td class="fecha">${escapar(fechaCorta(gasto.fecha))}</td>
      <td>${escapar(gasto.concepto)}</td>
      <td class="importe">${importe(gasto.importeCentimos)}</td>
    </tr>`,
  );
  return `<section class="bote">
    <div class="cabecera-bote">
      <h2>Bote de la temporada</h2>
      <p>Cobrado <strong>${importe(bote.cobradoCentimos)}</strong> · Gastado <strong>${importe(bote.gastadoCentimos)}</strong> · Saldo <strong>${importe(bote.cajaCentimos)}</strong></p>
    </div>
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
  const { anchoMm, altoMm, margenMm, textoPt } = MEDIDAS_INFORME_MULTAS;
  const titulo = escapar(`Multas del ${CATEGORIA_MULTAS}`);
  const todas = estado === "todas";
  const pagadas = estado === "pagadas";
  const fichas = grupos.map((grupo) => {
    const saldo = pagadas ? grupo.pagadoCentimos : grupo.pendienteCentimos;
    return `<article class="persona">
      <header class="cabeza">
        <h2>${escapar(grupo.persona)}</h2>
        <p class="saldo"><strong>${todas && saldo === 0 ? "Al día" : importe(saldo)}</strong>${todas ? `<small>Cobrado ${importe(grupo.pagadoCentimos)}</small>` : ""}</p>
      </header>
      <ul class="motivos">${grupo.motivos.map(htmlMotivo).join("")}</ul>
    </article>`;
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
      body { width: ${anchoMm - 2 * margenMm}mm; margin: 0; background: #ffffff; color: #000000; font: ${textoPt}pt/1.17 Manrope, sans-serif; }
      .hoja { display: flow-root; zoom: var(--escala, 1); }
      h1, h2, p { margin: 0; }
      header, .cabecera-bote { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
      header, .resumen, thead, tr { break-inside: avoid; }
      header p, .fecha, small { color: var(--secundario); }
      h1 { font: 800 30pt/1 Marcador, sans-serif; margin-bottom: 3px; }
      .total { background: var(--amarillo); padding: 6px 10px; color: #000000; text-align: right; min-width: 6em; }
      .total span { display: block; font-weight: 700; }
      .total strong { font: 800 24pt/1 Marcador, sans-serif; }
      .resumen { margin: 6px 0 4px; padding: 5px 0; border-block: 1px solid var(--filete); }
      table { border-collapse: collapse; width: 100%; }
      thead { display: table-header-group; }
      th, td { padding: 2px 6px; text-align: left; overflow-wrap: anywhere; }
      thead th { border-bottom: 1px solid var(--filete); color: var(--secundario); }
      .personas { columns: 2; column-gap: 8mm; }
      .persona { break-inside: avoid; padding: 5px 0 6px; border-top: 1px solid var(--filete); }
      .cabeza { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
      .cabeza h2 { font: 700 11pt/1.2 Manrope, sans-serif; overflow-wrap: anywhere; }
      .motivos { list-style: none; margin: 3px 0 0; padding: 0; }
      .motivos li { display: grid; grid-template-columns: 1fr auto 4.6em; gap: 0 8px; align-items: baseline; padding: 1px 0; }
      .concepto { overflow-wrap: anywhere; }
      .veces { color: var(--secundario); }
      .saldo, .importe { text-align: right; }
      .cabeza .saldo { flex: none; color: #000000; }
      .cabeza small { color: var(--secundario); }
      .saldo strong { display: block; font: 800 14pt/1 Marcador, sans-serif; }
      small { display: block; font-size: 0.9em; line-height: 1.1; }
      .fecha, .importe, .total, .saldo, .veces, .resumen, .cabecera-bote { font-variant-numeric: tabular-nums; }
      .fecha, .importe, .total, .saldo, .veces, thead th { white-space: nowrap; }
      .bote { margin-top: 7px; }
      .cabecera-bote { break-after: avoid; margin-bottom: 3px; }
      .bote h2 { font: 800 16pt/1 Marcador, sans-serif; }
      .bote td { border-top: 1px solid var(--filete); }
    </style>
  </head>
  <body>
  <div class="hoja">
    <header>
      <div>
        <h1>${titulo}</h1>
        <p>${escapar(temporada ?? "Sin temporada activa")} · ${escapar(NOMBRE_ESTADO_INFORME_MULTAS[estado])}</p>
        <p class="fecha">Recuento a ${escapar(fechaCorta(fecha))}/${escapar(fecha.slice(0, 4))}</p>
      </div>
      <p class="total"><span>Pendiente</span><strong>${importe(resumen.pendienteCentimos)}</strong></p>
    </header>
    <main>
      <p class="resumen">${resumen.personas} ${resumen.personas === 1 ? "persona" : "personas"}, ${resumen.multas} ${resumen.multas === 1 ? "multa" : "multas"} · Pendiente <strong>${importe(resumen.pendienteCentimos)}</strong>${estado === "pendientes" ? "" : ` · Cobrado <strong>${importe(resumen.pagadoCentimos)}</strong>`}</p>
      ${
        fichas.length
          ? `<div class="personas">${fichas.join("")}</div>`
          : `<p>${escapar(vacio)}</p>`
      }
      ${bote ? htmlBote(bote) : ""}
    </main>
  </div>
  </body>
  </html>`;
}
