import { describe, expect, it } from "vitest";
import { aplicarLocal, claveCola, escribirCola, leerCola } from "./cola";
import type { EventoDirecto, OperacionDirecto } from "./tipos";

const ev = (id: string, minuto = 10): EventoDirecto => ({
  id,
  tipo: "gol",
  lado: "propio",
  propia: false,
  parte: 1,
  minuto,
  jugadorId: null,
  jugadorSaleId: null,
  dorsal: 9,
  dorsalSale: null,
  nota: "",
});

function almacen() {
  const datos = new Map<string, string>();
  return {
    datos,
    getItem: (k: string) => datos.get(k) ?? null,
    setItem: (k: string, v: string) => void datos.set(k, v),
    removeItem: (k: string) => void datos.delete(k),
  };
}

describe("cola de la libreta", () => {
  it("aplicarLocal: alta, edición y borrado, ordenado por parte y minuto", () => {
    const base = [ev("a", 30)];
    const ops: OperacionDirecto[] = [
      { op: "guardar", evento: ev("b", 5) },
      { op: "guardar", evento: ev("a", 31) },
      { op: "guardar", evento: ev("c", 40) },
      { op: "borrar", id: "c" },
    ];
    expect(aplicarLocal(base, ops)).toEqual([ev("b", 5), ev("a", 31)]);
  });

  it("reabrir conserva la base de edición y el borrado pendiente tras perder la respuesta", () => {
    const a = almacen();
    const original = ev("a");
    const editado = { ...original, nota: "Texto local" };
    const pendientes: OperacionDirecto[] = [
      { op: "guardar", base: null, evento: original },
      { op: "guardar", base: original, evento: editado },
      { op: "borrar", base: editado, id: original.id },
    ];
    escribirCola(a, "p", pendientes);
    expect(leerCola(a, "p")).toEqual(pendientes);
    expect(aplicarLocal([original], leerCola(a, "p"))).toEqual([]);
  });

  it("leer y escribir en el almacén; basura → cola vacía", () => {
    const a = almacen();
    const ops: OperacionDirecto[] = [{ op: "borrar", id: "x" }];
    escribirCola(a, "p1", ops);
    expect(leerCola(a, "p1")).toEqual(ops);
    expect(claveCola("p1")).toBe("santiso:directo:p1");
    escribirCola(a, "p1", []);
    expect(a.datos.has(claveCola("p1"))).toBe(false);
    a.setItem(claveCola("p2"), "{no es json");
    expect(leerCola(a, "p2")).toEqual([]);
    a.setItem(claveCola("p3"), '{"op":"borrar"}');
    expect(leerCola(a, "p3")).toEqual([]);
  });
});
