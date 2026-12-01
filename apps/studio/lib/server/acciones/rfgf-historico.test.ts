import { afterEach, expect, it, vi } from "vitest";

const simulacion = vi.hoisted(() => ({
  denegado: false,
  pedir: vi.fn(async () => undefined),
}));
vi.mock("@/lib/server/acceso/permisos", () => ({
  soloAdmin: async () =>
    simulacion.denegado ? { ok: false, error: "Solo administradores." } : null,
}));
vi.mock("@/lib/server/rfgf/historico-partidos", () => ({
  pedirPartidosHistoricos: simulacion.pedir,
}));

afterEach(() => {
  simulacion.denegado = false;
  vi.clearAllMocks();
});

it("solo el administrador puede pedir partidos de un grupo", async () => {
  const { pedirPartidosHistoricosRfgf } = await import("./rfgf");
  simulacion.denegado = true;
  expect(await pedirPartidosHistoricosRfgf("300")).toEqual({
    ok: false,
    error: "Solo administradores.",
  });
  expect(simulacion.pedir).not.toHaveBeenCalled();
});

it("encola solo el grupo pedido y captura errores", async () => {
  const { pedirPartidosHistoricosRfgf } = await import("./rfgf");
  expect(await pedirPartidosHistoricosRfgf("300")).toEqual({ ok: true, datos: null });
  expect(simulacion.pedir).toHaveBeenCalledWith("300");
  simulacion.pedir.mockRejectedValueOnce(new Error("Grupo inexistente"));
  expect(await pedirPartidosHistoricosRfgf("ausente")).toMatchObject({ ok: false });
});
