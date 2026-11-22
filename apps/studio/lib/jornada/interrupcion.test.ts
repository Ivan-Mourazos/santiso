import { describe, expect, it } from "vitest";
import { rotuloInterrupcion } from "./interrupcion";

describe("rotuloInterrupcion", () => {
  it.each([
    ["cancelado", true, "Suspendido"],
    ["cancelado", false, "Cancelado"],
    ["aplazado", true, "Aplazado"],
    ["aplazado", false, "Aplazado"],
    ["programado", true, null],
    ["finalizado", true, null],
  ] as const)("rotula %s con federación=%s como %s", (estado, federacion, rotulo) => {
    expect(rotuloInterrupcion(estado, federacion)).toBe(rotulo);
  });
});
