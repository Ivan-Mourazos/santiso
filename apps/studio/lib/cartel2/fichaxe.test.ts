import { describe, expect, it } from "vitest";
import { campanaLoteria, nombreCampanaLoteria } from "@/components/admin/cartel/types";
import { fichaxeDeJugador } from "./fichaxe";

describe("fichaje desde la plantilla", () => {
  it("con apodo: el apodo en grande y nombre con primer apellido en pequeño", () => {
    expect(
      fichaxeDeJugador({
        id: "1",
        nombre: "Iván Sánchez Vázquez",
        apodo: "Mou",
        posicion: "POR",
        foto_url: "/media/jugadores/mou.webp",
      }),
    ).toEqual({
      nombre: "Iván Sánchez",
      apellido: "Mou",
      detalle: "Porteiro",
      foto: "/media/jugadores/mou.webp",
    });
  });

  it("sin apodo ni foto: nombre de pila y apellidos; demarcación desconocida, vacía", () => {
    expect(
      fichaxeDeJugador({ id: "2", nombre: "Hugo  Cea Amor", apodo: " ", posicion: "XX" }),
    ).toEqual({ nombre: "Hugo", apellido: "Cea Amor", detalle: "", foto: "" });
  });

  it("si el apodo es el primer apellido, no se repite", () => {
    expect(
      fichaxeDeJugador({
        id: "4",
        nombre: "Álvaro Ramos Iglesias",
        apodo: "RAMOS",
        posicion: "ED",
      }),
    ).toMatchObject({ nombre: "Álvaro", apellido: "RAMOS", detalle: "Extremo dereito" });
  });

  it("nombre al estilo del acta, «APELLIDOS, NOMBRE»", () => {
    expect(
      fichaxeDeJugador({ id: "3", nombre: "Pérez Liste, Brais", posicion: "DC" }),
    ).toMatchObject({ nombre: "Brais", apellido: "Pérez Liste", detalle: "Dianteiro centro" });
  });
});

describe("campaña de la lotaría", () => {
  it("cambia con el año o el sorteo; el do Neno se nombra por el año en que se sortea", () => {
    expect(campanaLoteria({ loteriaSorteo: "nadal", loteriaAnio: 2026 })).toBe("nadal-2026");
    expect(campanaLoteria({ loteriaSorteo: "neno", loteriaAnio: 2026 })).toBe("neno-2026");
    expect(nombreCampanaLoteria("nadal-2027")).toBe("Nadal 2027");
    expect(nombreCampanaLoteria("neno-2026")).toBe("Neno 2027");
  });
});

describe("cuadro de copa", () => {
  const cruce = (local: string, visitante: string) => ({
    local,
    visitante,
    golesLocal: null,
    golesVisitante: null,
  });
  const muchos = (n: number) => Array.from({ length: n }, (_, i) => cruce(`L${i}`, `V${i}`));

  it("sin rondas vacías; de las grandes solo el cruce del Santiso", async () => {
    const { rondasDelCuadro } = await import("./modelo");
    const rondas = rondasDelCuadro([
      { nombre: "Fase previa", partidos: [...muchos(28), cruce("U.D. Santiso", "Rival")] },
      { nombre: "Dieciseisavos", partidos: [cruce("A", "B")] },
      { nombre: "Octavos", partidos: [] },
      { nombre: "Final", partidos: [] },
    ]);
    expect(rondas.map((r) => [r.nombre, r.partidos.length])).toEqual([
      ["Fase previa", 1],
      ["Dieciseisavos", 1],
    ]);
  });

  it("como mucho cuatro rondas y dieciséis cruces, contando desde la última", async () => {
    const { rondasDelCuadro } = await import("./modelo");
    const rondas = rondasDelCuadro([
      { nombre: "Dieciseisavos", partidos: muchos(16) },
      { nombre: "Octavos", partidos: muchos(8) },
      { nombre: "Cuartos", partidos: muchos(4) },
      { nombre: "Semifinales", partidos: muchos(2) },
      { nombre: "Final", partidos: muchos(1) },
    ]);
    expect(rondas.map((r) => r.nombre)).toEqual(["Octavos", "Cuartos", "Semifinales", "Final"]);
  });
});
