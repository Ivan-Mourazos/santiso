import { describe, expect, it } from "vitest";
import type { Player } from "@/lib/cartel/types";
import type { EventoDirecto } from "@/lib/directo/tipos";
import { cambiosDelDirecto, archivosActuales, estadoCarrusel, onceDespues } from "./despues";
import type { Colocacion } from "./tactica";

const jugador = (id: string): Player => ({
  id,
  jugadorId: id,
  nome: id,
  dorsal: "1",
  eCapitan: false,
});
const titulares = Array.from({ length: 11 }, (_, i) => jugador(`t${i}`));
const suplente = jugador("suplente");

describe("once de después del partido", () => {
  it("al reabrir conserva un suplente que entró y reconstruye el banco", () => {
    const final: Colocacion = {
      sistema: "4-3-3",
      huecos: ["suplente", ...titulares.slice(1).map((j) => j.id)],
    };
    const r = onceDespues(titulares, [suplente], final, null);
    expect(r.colocacion).toEqual(final);
    expect(r.titulares.map((j) => j.id)).toContain("suplente");
    expect(r.suplentes.map((j) => j.id)).toEqual(["t0"]);
  });

  it("no rellena un hueco quitado; depura ausentes y duplicados", () => {
    const final: Colocacion = {
      sistema: "4-4-2",
      huecos: [null, "suplente", "ausente", "suplente", ...Array<null>(7).fill(null)],
    };
    const r = onceDespues(titulares, [suplente], final, null);
    expect(r.colocacion.huecos).toEqual([null, "suplente", ...Array<null>(9).fill(null)]);
    expect(r.suplentes).toEqual(titulares);
  });

  it("solo completa la propuesta inicial desde los titulares y la previa", () => {
    const previa: Colocacion = {
      sistema: "4-3-3",
      huecos: ["ausente", "t2", ...Array<null>(9).fill(null)],
    };
    const r = onceDespues(titulares, [suplente], null, previa);
    expect(r.colocacion.sistema).toBe("4-3-3");
    expect(r.colocacion.huecos[1]).toBe("t2");
    expect(new Set(r.colocacion.huecos)).toEqual(new Set(titulares.map((j) => j.id)));
    expect(r.suplentes).toEqual([suplente]);
  });

  it("Veteranos sin acta elige desde la plantilla y conserva elección al reabrir", () => {
    const plantilla = [...titulares, suplente];
    const inicial = onceDespues([], plantilla, null, null);
    expect(inicial.colocacion.huecos).toEqual(Array(11).fill(null));
    const final: Colocacion = {
      sistema: "4-4-2",
      huecos: ["suplente", ...Array<null>(10).fill(null)],
    };
    expect(onceDespues([], plantilla, final, null).titulares).toEqual([suplente]);
  });
});

it("carrusel requiere que todas las láminas estén al día", () => {
  expect(estadoCarrusel(["hecho"])).toBe("hecho");
  expect(estadoCarrusel(["hecho", "hecho"])).toBe("hecho");
  expect(estadoCarrusel(["pendiente", "hecho"])).toBe("pendiente");
  expect(estadoCarrusel(["hecho", "desactualizado"])).toBe("desactualizado");
});

it("no comparte los PNG anteriores mientras se descargan las URLs nuevas", () => {
  const anteriores = { clave: "url1|url2", archivos: ["png1", "png2"] };
  expect(archivosActuales(anteriores, "url3|url4")).toBeNull();
  expect(archivosActuales(anteriores, anteriores.clave)).toEqual(anteriores.archivos);
  expect(archivosActuales(null, anteriores.clave)).toBeNull();
});

it("solo importa cambios propios del Directo con identidad estable", () => {
  const cambio: EventoDirecto = {
    id: "c1",
    tipo: "cambio",
    lado: "propio",
    propia: false,
    parte: 2,
    minuto: 70,
    jugadorId: "x",
    jugadorSaleId: null,
    dorsal: 7,
    dorsalSale: 8,
    nota: "interna",
  };
  expect(
    cambiosDelDirecto({
      jugadores: [{ id: "x", nombre: "Xan", dorsal: 7 }],
      eventos: [
        cambio,
        { ...cambio, tipo: "gol" },
        { ...cambio, lado: "rival" },
        { ...cambio, tipo: "nota" },
      ],
    }),
  ).toEqual([
    {
      id: "directo-c1",
      tipo: "cambio",
      equipo: "local",
      minuto: "70",
      jugador: "#8",
      jugadorEntra: "Xan",
    },
  ]);
});
