import { afterEach, expect, it, vi } from "vitest";

const controles = vi.hoisted(() => ({
  permiso: vi.fn(),
  descargador: vi.fn(),
}));
vi.mock("@/lib/server/acceso/permisos", () => ({ soloAdmin: controles.permiso }));
vi.mock("@/lib/server/rfgf/descargador", () => ({ crearDescargador: controles.descargador }));
afterEach(() => vi.resetAllMocks());

it("ninguna petición ni consulta histórica de administrador arranca sin permiso", async () => {
  controles.permiso.mockResolvedValue({
    ok: false,
    error: "Solo el administrador puede hacer eso.",
  });
  const acciones = await import("./rfgf");
  for (const pedir of [
    () => acciones.traerJornadaRfgf("competicion", 1),
    () => acciones.traerActaRfgf("competicion", "partido"),
    () => acciones.traerCifrasJugadoresRfgf("competicion"),
    () => acciones.actualizarClasificacionRfgf("competicion"),
    () => acciones.traerTemporadaHistoricaRfgf("grupo"),
    () => acciones.cargarEstadoHistoricoRfgf(),
    () => acciones.comprobarRfgfAhora(),
    () => acciones.reintentarActaRfgf("acta"),
  ])
    expect(await pedir()).toEqual({ ok: false, error: "Solo el administrador puede hacer eso." });
  expect(controles.descargador).not.toHaveBeenCalled();
});
