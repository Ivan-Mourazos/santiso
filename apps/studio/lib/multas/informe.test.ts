import { describe, expect, it } from "vitest";
import { crearInformeMultas, htmlInformeMultas, nombreInformeMultas } from "./informe";
import { euros, type Multa, type PantallaMultas } from "./modelo";

const base: Multa = {
  actualizadoEn: "2026-10-01",
  entrenamientoId: null,
  id: "1",
  persona: "Nombre completo",
  personaClave: "jugador:1",
  fecha: "2026-11-28",
  concepto: "Motivo <script>alert(1)</script>",
  importeCentimos: 175,
  nota: "nota privada multa",
  pagadaEn: null,
};

const datos: Pick<PantallaMultas, "temporada" | "personas" | "multas" | "gastos"> = {
  temporada: { id: "1", nombre: "2026/27" },
  personas: [
    {
      clave: "jugador:1",
      tipo: "jugador",
      id: "1",
      nombre: "Dani",
      detalle: "",
      dorsal: null,
      posicion: null,
      fotoUrl: null,
      adestrador: false,
    },
  ],
  multas: [
    base,
    { ...base, id: "2", persona: "Dani", personaClave: "staff:1", importeCentimos: 600 },
    { ...base, id: "3", importeCentimos: 205, pagadaEn: "2026-11-29", concepto: "Importe manual" },
  ],
  gastos: [
    {
      id: "g",
      actualizadoEn: "2026-10-01",
      fecha: "2026-11-29",
      concepto: "Petos & material",
      importeCentimos: 50,
      nota: "nota privada gasto",
    },
  ],
};

const fecha = "2026-11-29";

describe("informe de multas", () => {
  it("filtra y ordena como el resumen, con apodo y homónimos en grupos distintos", () => {
    const pendientes = crearInformeMultas(datos, "pendientes", false);
    expect(pendientes.resumen).toMatchObject({
      multas: 2,
      pendienteCentimos: 775,
      pagadoCentimos: 0,
    });
    expect(pendientes.grupos.map((g) => [g.personaClave, g.persona, g.pendienteCentimos])).toEqual([
      ["staff:1", "Dani", 600],
      ["jugador:1", "Dani", 175],
    ]);
    const pagadas = crearInformeMultas(datos, "pagadas", false);
    expect(pagadas.resumen).toMatchObject({ multas: 1, pagadoCentimos: 205, pendienteCentimos: 0 });
    expect(pagadas.grupos[0]?.pagadas[0]).toEqual({
      concepto: "Importe manual",
      cantidad: 1,
      importeCentimos: 205,
    });
    expect(crearInformeMultas(datos, "todas", false).resumen).toEqual({
      personas: 2,
      multas: 3,
      pendienteCentimos: 775,
      pagadoCentimos: 205,
    });
  });

  it("usa todos los cobros para el bote aunque filtre pendientes y omite las notas del modelo", () => {
    const informe = crearInformeMultas(datos, "pendientes", true);
    expect(informe.bote).toMatchObject({
      cobradoCentimos: 205,
      gastadoCentimos: 50,
      cajaCentimos: 155,
    });
    expect(JSON.stringify(informe)).not.toContain("nota privada");
    expect(crearInformeMultas(datos, "pendientes", false).bote).toBeNull();
  });

  it("escapa el texto dinámico y omite fechas de recuento, multas y gastos", () => {
    const informe = crearInformeMultas(datos, "todas", true);
    const html = htmlInformeMultas(informe, { marcador: "", manrope: "" });
    expect(html).toContain("Motivo &lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("Petos &amp; material");
    expect(html).not.toContain("Pagada el");
    expect(html).not.toContain("28/11");
    expect(html).not.toContain("29/11");
    expect(html).not.toContain("Recuento a");
    expect(html).not.toContain("<th>Fecha</th>");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("nota privada");
  });

  it("agrupa motivos de distintos meses: un motivo por línea con sus veces y su importe", () => {
    const motivo = "Chegar tarde (inxustificado)";
    const material = "Non traer material: Peto, Medias 1ª";
    const multas = [
      { ...base, concepto: motivo, fecha: "2026-11-01" },
      { ...base, concepto: motivo, fecha: "2026-11-25" },
      { ...base, concepto: motivo, fecha: "2026-10-31" },
      { ...base, concepto: "Non asistir (xustificado)", fecha: "2026-10-22" },
      { ...base, concepto: material, fecha: "2026-11-02" },
      { ...base, concepto: material, fecha: "2026-10-23" },
    ];
    const informe = crearInformeMultas({ ...datos, multas }, "pendientes", false);
    const importe = base.importeCentimos;
    expect(informe.grupos[0]?.pendientes).toEqual([
      { concepto: motivo, cantidad: 3, importeCentimos: 3 * importe },
      { concepto: "Non asistir (xustificado)", cantidad: 1, importeCentimos: importe },
      { concepto: material, cantidad: 2, importeCentimos: 2 * importe },
    ]);
    const html = htmlInformeMultas(informe, { marcador: "", manrope: "" });
    const linea = (texto: string, veces: string, centimos: number) =>
      `<li><span class="concepto">${texto}</span><span class="veces">${veces}</span><span class="importe">${euros(centimos)}</span></li>`;
    expect(html).toContain(
      linea(motivo, "3 veces", 3 * importe) +
        linea("Non asistir (xustificado)", "1 vez", importe) +
        linea(material, "2 veces", 2 * importe),
    );
    expect(html).not.toMatch(/[×+]\d|\d veces;/);
    expect(html).not.toContain("En negrita, multas de este mes");
    expect(html).not.toContain("Cobrado");
  });

  it("en Todas separa un mismo motivo entre Pendientes y Pagadas y concilia sus subtotales", () => {
    const pagada = {
      ...base,
      id: "4",
      personaClave: "jugador:2",
      persona: "Ada",
      importeCentimos: 450,
      pagadaEn: fecha,
    };
    const mismaPersona = { ...base, id: "5", importeCentimos: 325, pagadaEn: fecha };
    const entrada = { ...datos, multas: [...datos.multas, pagada, mismaPersona] };
    const informe = crearInformeMultas(entrada, "todas", false);
    const dani = informe.grupos.find((g) => g.personaClave === "jugador:1");
    expect(dani?.pendientes).toEqual([
      { concepto: base.concepto, cantidad: 1, importeCentimos: 175 },
    ]);
    expect(dani?.pagadas).toEqual([
      { concepto: "Importe manual", cantidad: 1, importeCentimos: 205 },
      { concepto: base.concepto, cantidad: 1, importeCentimos: 325 },
    ]);
    expect(dani).toMatchObject({ pendienteCentimos: 175, pagadoCentimos: 530 });
    const html = htmlInformeMultas(informe, {
      marcador: "",
      manrope: "",
    });
    expect(html).toContain("<h1>Multas del Senior</h1>");
    expect(html).toContain('<p class="total"><span>Pendiente</span><strong>7,75 €</strong></p>');
    expect(html).toContain("<h3>Pendientes <strong>1,75 €</strong></h3>");
    expect(html).toContain("<h3>Pagadas <strong>5,30 €</strong></h3>");
    expect(html).toContain("<strong>Al día</strong>");
    expect(html).toContain("<h3>Pagadas <strong>4,50 €</strong></h3>");
  });

  it("destaca lo cobrado en Pagadas y omite la deuda", () => {
    const html = htmlInformeMultas(crearInformeMultas(datos, "pagadas", false), {
      marcador: "",
      manrope: "",
    });
    expect(html).toContain('<p class="total"><span>Cobrado</span><strong>2,05 €</strong></p>');
    expect(html).not.toContain("Pendiente");
    expect(html).toContain("Pagadas");
    expect(html).toContain('<p class="saldo"><strong>2,05 €</strong></p>');
  });

  it("emite un informe vacío si no hay temporada activa", () => {
    const informe = crearInformeMultas(
      { temporada: null, personas: [], multas: [], gastos: [] },
      "pendientes",
      true,
    );
    expect(informe.grupos).toEqual([]);
    const html = htmlInformeMultas(informe, { marcador: "", manrope: "" });
    expect(html).toContain("Sin temporada activa");
    expect(html).toContain("No hay multas pendientes.");
  });

  it("sanea la temporada en el nombre del archivo", () => {
    expect(nombreInformeMultas(" 2026/27\r\n ", "pendientes", fecha)).toBe(
      "santiso-multas-2026-27-pendientes-2026-11-29.pdf",
    );
    expect(nombreInformeMultas(null, "todas", fecha)).toBe(
      "santiso-multas-sin-temporada-todas-2026-11-29.pdf",
    );
  });
});
