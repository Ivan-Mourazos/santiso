import { describe, it, expect } from "vitest";
import { activa, etiqueta, precarga, solapadas, resumenTemporadas, type Baja } from "./modelo";
import { convocatoriaPropuesta } from "../convocatoria/modelo";
const b: Baja = {
  tipo: "lesion",
  zona: "rodilla",
  estado: "baja",
  desde: "2026-06-30",
  hasta: "2026-07-01",
  altaEn: null,
};
describe("bajas", () => {
  it("mantiene la lesión hasta el alta, excluido ese día", () => {
    expect(activa(b, "2026-06-29")).toBe(false);
    expect(activa(b, "2026-07-02")).toBe(true);
    expect(activa({ ...b, altaEn: "2026-07-02" }, "2026-07-02")).toBe(false);
    expect(etiqueta(b)).toBe("Lesión · Rodilla");
  });
  it("incluye el último día de una baja por trabajo", () => {
    const trabajo: Baja = { ...b, tipo: "trabajo", zona: null };
    expect(activa(trabajo, b.hasta!)).toBe(true);
    expect(activa(trabajo, "2026-07-02")).toBe(false);
    expect(etiqueta(trabajo)).toBe("Baja · Trabajo");
    expect(solapadas(trabajo, { ...b, desde: "2026-07-02" })).toBe(false);
    expect(solapadas(b, { ...b, desde: "2026-07-02" })).toBe(true);
  });
  it("precarga solo las ausencias y conserva las dudas en la propuesta", () => {
    expect(precarga(b)).toEqual({
      estado: "ausente",
      justificado: true,
      motivo: "Lesión · Rodilla",
    });
    const duda: Baja = { ...b, estado: "recuperacion" };
    expect(etiqueta(duda)).toBe("Recuperación · Rodilla");
    expect(precarga(duda)).toEqual(precarga(undefined));
    expect(
      convocatoriaPropuesta(["1", "2", "3"], [], null, {
        "1": { duda: false },
        "2": { duda: true },
      }).jugadores,
    ).toEqual(["2", "3"]);
  });
  it("reparte días y faltas al cruzar el inicio de temporada", () => {
    expect(resumenTemporadas([b], ["2026-07-02"], "2026-07-02")).toEqual([
      { inicio: 2026, dias: 2, faltas: 1 },
      { inicio: 2025, dias: 1, faltas: 0 },
    ]);
  });
});
