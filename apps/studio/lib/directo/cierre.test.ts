import { expect, test } from "vitest";
import type { EventoDirecto } from "@/lib/directo/tipos";
import { agruparCierre, descripcion } from "../../components/admin/directo/modelo";

function evento(tipo: EventoDirecto["tipo"], parte: 1 | 2, minuto: number | null): EventoDirecto {
  return {
    id: `${tipo}-${parte}-${minuto}`,
    tipo,
    parte,
    minuto,
    lado: "propio",
    propia: false,
    jugadorId: null,
    jugadorSaleId: null,
    dorsal: null,
    dorsalSale: null,
    nota: "",
  };
}

test("agrupa el cierre por tipo y ordena por parte y minuto", () => {
  const roja = evento("tarjeta_roja", 2, 46);
  const amarillaTardia = evento("tarjeta_amarilla", 1, 47);
  const amarillaTemprana = evento("tarjeta_amarilla", 1, 12);
  const sinMinuto = evento("tarjeta_amarilla", 1, null);
  const gol = evento("gol", 2, 60);
  const cambio = evento("cambio", 1, 20);

  expect(agruparCierre([cambio, roja, sinMinuto, amarillaTardia, gol, amarillaTemprana])).toEqual([
    { titulo: "Goles", eventos: [gol] },
    { titulo: "Tarjetas", eventos: [amarillaTemprana, amarillaTardia, sinMinuto, roja] },
    { titulo: "Cambios", eventos: [cambio] },
  ]);
});

test("omite los bloques vacíos", () => {
  const cambio = evento("cambio", 1, 20);
  expect(agruparCierre([cambio])).toEqual([{ titulo: "Cambios", eventos: [cambio] }]);
  expect(agruparCierre([])).toEqual([]);
});

test("las notas van en su propio bloque, al final", () => {
  const nota = { ...evento("nota", 1, 30), nota: "Lesión del 4" };
  const gol = evento("gol", 2, 60);
  expect(agruparCierre([nota, gol])).toEqual([
    { titulo: "Goles", eventos: [gol] },
    { titulo: "Notas", eventos: [nota] },
  ]);
});

test("la descripción muestra la nota", () => {
  expect(descripcion({ ...evento("nota", 1, 30), nota: " Lesión del 4 " }, [])).toBe("Lesión del 4");
  expect(descripcion({ ...evento("gol", 1, 30), dorsal: 9, nota: "de cabeza" }, [])).toBe(
    "#9 · de cabeza",
  );
});
