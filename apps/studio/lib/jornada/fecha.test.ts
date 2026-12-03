import { describe, expect, it } from "vitest";
import { diaCorto } from "./fecha";

describe("diaCorto", () => {
  it("da el día en castellano y con mayúscula inicial: «Martes 8 dic»", () => {
    expect(diaCorto("2026-12-08")).toBe("Martes 8 dic");
    expect(diaCorto("2026-11-29T17:00")).toBe("Domingo 29 nov");
  });
  it("sin fecha válida, cadena vacía", () => {
    expect(diaCorto("")).toBe("");
    expect(diaCorto(null)).toBe("");
    expect(diaCorto("sin fecha")).toBe("");
  });
});