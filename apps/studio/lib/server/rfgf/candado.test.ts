import { afterEach, expect, it, vi } from "vitest";
import { avisoRfgfOcupada, conCandadoRfgf, type OperacionRfgf } from "./candado";

afterEach(() => vi.useRealTimers());

it("identifica al titular y rechaza otra operación en cuanto llega", async () => {
  const fecha = "2026-12-01T10:00:00.000Z";
  vi.useFakeTimers();
  vi.setSystemTime(new Date(fecha));
  let liberar!: () => void;
  const espera = new Promise<void>((resolver) => {
    liberar = resolver;
  });
  const primera = conCandadoRfgf(
    "traer acta",
    "liga",
    () => espera,
    () => "ocupada",
  );
  try {
    expect(globalThis.santisoRedRfgfEnMarcha).toEqual({
      operacion: "traer acta",
      competicionId: "liga",
      iniciadaEn: fecha,
    });
    const tarea = vi.fn(async () => "ejecutada");
    const operaciones: OperacionRfgf[] = [
      "traer acta",
      "alta desde enlace",
      "traer calendario",
      "cambio de enlace",
      "traer escudos",
      "traer clubes",
    ];
    for (const operacion of operaciones) {
      expect(await conCandadoRfgf(operacion, null, tarea, (aviso) => aviso)).toBe(
        "Ocupada: traer acta desde las 11:00",
      );
    }
    expect(tarea).not.toHaveBeenCalled();
  } finally {
    liberar();
    await primera;
  }
  expect(avisoRfgfOcupada()).toBeNull();
});

it("libera la reserva si falla la tarea y permite adquirirla de nuevo", async () => {
  await expect(
    conCandadoRfgf(
      "traer clubes",
      null,
      async () => {
        throw new Error("descarga fallida");
      },
      () => null,
    ),
  ).rejects.toThrow("descarga fallida");
  expect(
    await conCandadoRfgf(
      "traer clubes",
      null,
      async () => 1,
      () => 0,
    ),
  ).toBe(1);
});
