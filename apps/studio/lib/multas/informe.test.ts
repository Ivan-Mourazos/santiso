import { describe, expect, it } from "vitest";
import { crearInformeMultas, htmlInformeMultas, nombreInformeMultas } from "./informe";
import type { Multa, PantallaMultas } from "./modelo";

const base: Multa = {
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
    const pendientes = crearInformeMultas(datos, "pendientes", false, fecha);
    expect(pendientes.resumen).toMatchObject({ multas: 2, totalCentimos: 775, pagadoCentimos: 0 });
    expect(pendientes.grupos.map((g) => [g.personaClave, g.persona, g.subtotalCentimos])).toEqual([
      ["staff:1", "Dani", 600],
      ["jugador:1", "Dani", 175],
    ]);
    const pagadas = crearInformeMultas(datos, "pagadas", false, fecha);
    expect(pagadas.resumen).toMatchObject({ multas: 1, totalCentimos: 205, pendienteCentimos: 0 });
    expect(pagadas.grupos[0]?.filas[0]).toMatchObject({
      concepto: "Importe manual",
      importeCentimos: 205,
      pagadaEn: "2026-11-29",
    });
    expect(crearInformeMultas(datos, "todas", false, fecha).resumen).toEqual({
      personas: 2,
      multas: 3,
      totalCentimos: 980,
      pendienteCentimos: 775,
      pagadoCentimos: 205,
    });
  });

  it("usa todos los cobros para el bote aunque filtre pendientes y omite las notas del modelo", () => {
    const informe = crearInformeMultas(datos, "pendientes", true, fecha);
    expect(informe.bote).toMatchObject({
      cobradoCentimos: 205,
      gastadoCentimos: 50,
      cajaCentimos: 155,
    });
    expect(JSON.stringify(informe)).not.toContain("nota privada");
    expect(crearInformeMultas(datos, "pendientes", false, fecha).bote).toBeNull();
  });

  it("escapa el texto dinámico y muestra el pago con su fecha", () => {
    const informe = crearInformeMultas(datos, "todas", true, fecha);
    const html = htmlInformeMultas(informe, { marcador: "", manrope: "" });
    expect(html).toContain("Motivo &lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("Petos &amp; material");
    expect(html).toContain("Pagada el 29/11");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("nota privada");
  });

  it("destaca la deuda en Todas y muestra el cobro aparte por persona", () => {
    const pagada = {
      ...base,
      id: "4",
      personaClave: "jugador:2",
      persona: "Ada",
      importeCentimos: 450,
      pagadaEn: fecha,
    };
    const entrada = { ...datos, multas: [...datos.multas, pagada] };
    const html = htmlInformeMultas(crearInformeMultas(entrada, "todas", false, fecha), {
      marcador: "",
      manrope: "",
    });
    expect(html).toContain("<h1>Multas del Senior</h1>");
    expect(html).toContain('<strong class="total">7,75 €</strong>');
    expect(html).toContain("<strong>Pendiente 1,75 €</strong>");
    expect(html).toContain("<small>Cobrado 2,05 €</small>");
    expect(html).toContain("<strong>Al día</strong>");
    expect(html).toContain("<small>Cobrado 4,50 €</small>");
  });

  it("emite un informe vacío si no hay temporada activa", () => {
    const informe = crearInformeMultas(
      { temporada: null, personas: [], multas: [], gastos: [] },
      "pendientes",
      true,
      fecha,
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
