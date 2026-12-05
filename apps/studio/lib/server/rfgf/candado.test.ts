import { afterEach, expect, it, vi } from "vitest";
import { comoFondo, avisoRfgfOcupada, conCandadoRfgf, type OperacionRfgf } from "./candado";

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

it("el botón que llega durante una unidad entra al liberarse la reserva", async () => {
  let liberar!: () => void;
  const fondo = comoFondo(() => conCandadoRfgf("repaso de actas", null,
    () => new Promise<void>(fin => { liberar = fin; }), () => "ocupada"));
  const tarea = vi.fn(async () => "hecho");
  const boton = conCandadoRfgf("traer acta", null, tarea, () => "ocupada");
  expect(tarea).not.toHaveBeenCalled();
  liberar();
  await fondo;
  expect(await boton).toBe("hecho");
});

it("tras 90 segundos el botón informa de la unidad que sigue ocupada", async () => {
  vi.useFakeTimers();
  let liberar!: () => void;
  const fondo = comoFondo(() => conCandadoRfgf("repaso de actas", null,
    () => new Promise<void>(fin => { liberar = fin; }), () => "ocupada"));
  const tarea = vi.fn(async () => "hecho");
  const boton = conCandadoRfgf("traer acta", null, tarea, aviso => aviso);
  try {
    await vi.advanceTimersByTimeAsync(90_000);
    expect(await boton).toMatch(/^Ocupada: repaso de actas/);
    expect(tarea).not.toHaveBeenCalled();
  } finally {
    liberar();
    await fondo;
  }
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
