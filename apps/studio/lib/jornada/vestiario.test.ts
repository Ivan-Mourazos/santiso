import { describe, expect, it } from "vitest";
import { accionInicioSenior, estadoVisiblePartido, partidoEnMesa, trasPartido } from "./vestiario";
import type { PartidoDeLaSemana } from "@/lib/server/consultas/jornada";

const partido = (cambios: Partial<PartidoDeLaSemana> = {}): PartidoDeLaSemana => ({
  motivoProvisional: null,
  id: "p",
  competicionId: "liga",
  competicion: "Liga",
  jornadaId: "j",
  jornadaNumero: 3,
  fecha: "2026-10-18T17:00",
  estado: "programado",
  santisoLocal: true,
  santiso: "Santiso",
  santisoEscudoUrl: null,
  rival: { nombre: "Rival", escudoUrl: null },
  golesSantiso: null,
  golesRival: null,
  campo: null,
  cobertura: "desconocida",
  directoEstado: null,
  federacion: false,
  cambioFederacion: null,
  clasificacion: null,
  clasificacionRival: null,
  preparacion: { convocatoria: null, titulares: 0, capitan: false },
  ...cambios,
});
const ahora = "2026-10-18T12:00";

describe("partido de la semana", () => {
  it("no exige resultado al arrancar: concede dos horas y excluye aplazados", () => {
    expect(trasPartido(partido(), "2026-10-18T17:01")).toBe(false);
    expect(trasPartido(partido(), "2026-10-18T19:00")).toBe(true);
    expect(trasPartido(partido({ estado: "aplazado" }), "2026-10-19T19:00")).toBe(false);
  });
  it("mantiene cierre del partido de hoy, sin ocultar siguiente ni último", () => {
    const ultimo = partido({ id: "ultimo", golesSantiso: 1, golesRival: 0 });
    const proximo = partido({ id: "proximo", fecha: "2026-10-25T17:00" });
    expect(partidoEnMesa(proximo, ultimo, "2026-10-18T20:00")?.id).toBe("ultimo");
    expect(partidoEnMesa(proximo, ultimo, "2026-10-19T12:00")?.id).toBe("proximo");
    expect(partidoEnMesa(null, ultimo, ahora)?.id).toBe("ultimo");
    expect(partidoEnMesa(null, null, ahora)).toBeNull();
  });
  it("en semana doble destaca el próximo tras un partido entre semana", () => {
    const ultimo = partido({
      id: "ultimo",
      fecha: "2026-10-14T17:00",
      golesSantiso: 1,
      golesRival: 0,
    });
    const proximo = partido({ id: "proximo" });
    expect(partidoEnMesa(proximo, ultimo, "2026-10-15T12:00")?.id).toBe("proximo");
    expect(partidoEnMesa(proximo, ultimo, ahora)?.id).toBe("proximo");
  });
  it("sin marcador muestra pendiente después de dos horas, aunque figure finalizado", () => {
    expect(estadoVisiblePartido(partido(), "2026-10-18T18:59")).toBe("Casa");
    expect(estadoVisiblePartido(partido(), "2026-10-18T19:00")).toBe("Pendiente de resultado");
    expect(estadoVisiblePartido(partido({ estado: "finalizado" }), ahora)).toBe(
      "Pendiente de resultado",
    );
    expect(
      estadoVisiblePartido(partido({ estado: "finalizado", cobertura: "revisar" }), ahora),
    ).toBe("Acta por revisar");
  });
  it("ofrece libreta hoy y conserva el directo durante el descanso", () => {
    expect(accionInicioSenior(partido(), "Senior", ahora)?.texto).toBe("Abrir libreta");
    expect(accionInicioSenior(partido({ directoEstado: "descanso" }), "Senior", ahora)?.texto).toBe(
      "Seguir directo",
    );
    expect(
      accionInicioSenior(partido({ directoEstado: "descanso" }), "Senior", "2026-10-25T18:00"),
    ).toBeNull();
    expect(accionInicioSenior(partido(), "Veteranos", ahora)).toBeNull();
  });
});
