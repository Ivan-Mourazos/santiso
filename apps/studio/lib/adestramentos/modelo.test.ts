import { describe, expect, it } from "vitest";
import {
  conceptoDe,
  cambioDe,
  diferenciasConflicto,
  ordenarJugadoresLista,
  resumenBorrador,
  type Estado,
} from "./modelo";
describe("reglas de asistencia", () => {
  it.each(["presente", "tarde", "ausente"] as Estado[])("%s justificado no multa", (estado) => {
    expect(conceptoDe({ estado, justificado: true })).toBeNull();
  });
  it("elige ambos conceptos y presente", () => {
    expect(conceptoDe({ estado: "presente", justificado: false })).toBeNull();
    expect(conceptoDe({ estado: "tarde", justificado: false })).toBe(
      "Chegar tarde (inxustificado)",
    );
    expect(conceptoDe({ estado: "ausente", justificado: false })).toBe(
      "Non asistencia (inxustificada)",
    );
  });
  it("cambia pendientes, conserva pagadas y no repone borradas", () => {
    const tarde = { personaClave: "jugador:a", estado: "tarde" as const, justificado: false };
    expect(cambioDe(undefined, tarde, undefined)).toBe("crear");
    expect(cambioDe(tarde, tarde, undefined)).toBe("mantener");
    expect(cambioDe(tarde, { ...tarde, estado: "ausente" }, { pagadaEn: null })).toBe("crear");
    expect(cambioDe(tarde, { ...tarde, justificado: true }, { pagadaEn: null })).toBe("quitar");
    expect(cambioDe(tarde, { ...tarde, estado: "presente" }, { pagadaEn: "2026-11-01" })).toBe(
      "avisar",
    );
  });
  it("ordena jugadores por línea y dorsal, dejando sin puesto o sin dorsal al final", () => {
    const ordenados = ordenarJugadoresLista([
      { nombre: "Zeta", dorsal: 9, posicion: "DC" },
      { nombre: "Sin dorsal", dorsal: null, posicion: "DEF" as never },
      { nombre: "Central 4", dorsal: 4, posicion: "DFC" },
      { nombre: "Portero 13", dorsal: 13, posicion: "POR" },
      { nombre: "Portero 1", dorsal: 1, posicion: "POR" },
      { nombre: "Medio 8", dorsal: 8, posicion: "MC" },
      { nombre: "Sin puesto", dorsal: 2, posicion: null },
    ]);
    expect(ordenados.map((j) => j.nombre)).toEqual([
      "Portero 1",
      "Portero 13",
      "Central 4",
      "Medio 8",
      "Zeta",
      "Sin puesto",
      "Sin dorsal",
    ]);
  });
  it("calcula recuento y previa de multas nuevas, retiradas y cobradas a revisar", () => {
    const conceptos = [
      { id: "c-tarde", importeCentimos: 50, porUnidad: false, activo: true },
      { id: "c-falta", importeCentimos: 100, porUnidad: false, activo: true },
    ];
    const resumen = resumenBorrador({
      marcas: [
        { personaClave: "jugador:nuevo", estado: "tarde", justificado: false },
        { personaClave: "staff:mister", estado: "ausente", justificado: false },
        { personaClave: "jugador:retira", estado: "presente", justificado: false },
        { personaClave: "jugador:pagada", estado: "presente", justificado: false },
      ],
      fuera: ["jugador:fueraPendiente"],
      anteriores: [
        {
          personaClave: "jugador:retira",
          estado: "tarde",
          justificado: false,
          motivo: null,
          multaId: "m1",
          pagadaEn: null,
          multaNota: null,
        },
        {
          personaClave: "jugador:pagada",
          estado: "ausente",
          justificado: false,
          motivo: null,
          multaId: "m2",
          pagadaEn: "2026-11-02",
          multaNota: null,
        },
        {
          personaClave: "jugador:fueraPendiente",
          estado: "ausente",
          justificado: false,
          motivo: null,
          multaId: "m3",
          pagadaEn: null,
          multaNota: null,
        },
      ],
      conceptos,
      vinculos: { tardeId: "c-tarde", faltaId: "c-falta" },
    });
    expect(resumen).toMatchObject({
      presentes: 2,
      tardes: 1,
      faltas: 1,
      nuevas: 2,
      importeNuevasCentimos: 250,
      pendientesRetiran: 2,
      cobradasRevisar: 1,
      avisosPrevia: ["2 nuevas · 2,50 €", "2 pendientes se retiran", "1 cobrada a revisar"],
    });
  });
  it("resume las diferencias entre servidor y borrador local en conflicto", () => {
    const difs = diferenciasConflicto(
      {
        fecha: "2026-11-05",
        hora: "20:30",
        nota: "Físico",
        marcas: [{ personaClave: "jugador:a", estado: "tarde", justificado: false, motivo: "Bus" }],
      },
      {
        entrenamiento: { fecha: "2026-11-04", hora: "20:30", nota: null },
        marcas: [
          {
            jugadorId: "a",
            staffId: null,
            estado: "presente",
            justificado: false,
            motivo: null,
          },
          {
            jugadorId: "b",
            staffId: null,
            estado: "ausente",
            justificado: true,
            motivo: "Trabajo",
          },
        ],
      },
      new Map([
        ["jugador:a", "Ana"],
        ["jugador:b", "Brais"],
      ]),
    );
    expect(difs).toEqual([
      { clave: "fecha", etiqueta: "Fecha", servidor: "2026-11-04", local: "2026-11-05" },
      { clave: "nota", etiqueta: "Nota", servidor: "—", local: "Físico" },
      {
        clave: "jugador:a",
        etiqueta: "Ana",
        servidor: "Presente",
        local: "Tarde (sin justificar) · «Bus»",
      },
      {
        clave: "jugador:b",
        etiqueta: "Brais",
        servidor: "Falta (justificada) · «Trabajo»",
        local: "Fuera de lista",
      },
    ]);
  });
});
