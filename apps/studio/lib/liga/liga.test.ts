import { parsearFicha, type MarcaFicha, type Ficha } from "@santiso/actas";
import j6 from "../../../../packages/actas/src/fixtures/senior-6.json";
import marcas from "../../../../packages/actas/src/fixtures/senior-6-marcas.json";
import { describe, expect, it } from "vitest";

import { eventosDeFicha, personaDeActa } from "./eventos";
import { contextoDisciplina, disciplina, goleadores, type EventoLiga } from "./tablas";

const ficha = (parte: Partial<Ficha>): Ficha => ({
  version: 2,
  competicion: "Liga",
  jornada: 1,
  temporada: "2026-2027",
  fecha: "2026-10-04",
  campo: "",
  poblacion: "",
  marcador: [0, 0],
  local: { nombre: "A", titulares: [], suplentes: [] },
  visitante: { nombre: "B", titulares: [], suplentes: [] },
  goles: [],
  tarjetas: [],
  sustituciones: "no_registradas",
  coberturaSustituciones: { local: "no_registradas", visitante: "no_registradas" },
  avisos: [],
  ...parte,
});

describe("eventos de un acta", () => {
  it("escribe a las personas como personas", () => {
    expect(personaDeActa("GARCIA REY, ALEJANDRO")).toBe("Alejandro Garcia Rey");
    expect(personaDeActa("Iago SR")).toBe("Iago SR");
  });

  it("apunta cada gol a su autor y deja aparte los goles en propia", () => {
    const eventos = eventosDeFicha(
      ficha({
        goles: [
          {
            autor: "GARCIA REY, ALEJANDRO",
            minuto: "16",
            beneficiario: "local",
            marcador: [1, 0],
            tipo: "desconocido",
            equipoAutor: "local",
          },
          {
            autor: "LOPEZ, XAN",
            minuto: "40",
            beneficiario: "local",
            marcador: [2, 0],
            tipo: "propia",
            equipoAutor: null,
          },
        ],
      }),
    );
    expect(eventos).toEqual([
      expect.objectContaining({ lado: "local", persona: "Alejandro Garcia Rey", tipo: "gol" }),
      // En propia: beneficia al local, así que lo marcó alguien del visitante.
      expect.objectContaining({ lado: "visitante", persona: "Xan Lopez", tipo: "gol_propia" }),
    ]);
    expect(eventos[0]?.personaClave).toBe("alejandro garcia rey");
  });

  it("las tarjetas llevan su color y si son a un técnico; las ilegibles no se inventan", () => {
    const eventos = eventosDeFicha(
      ficha({
        tarjetas: [
          {
            autor: "A, B",
            minuto: "10",
            equipo: "visitante",
            tipo: "amarilla",
            destinatario: "jugador",
          },
          { autor: "C, D", minuto: "70", equipo: "local", tipo: "roja", destinatario: "tecnico" },
          {
            autor: "E, F",
            minuto: "80",
            equipo: "local",
            tipo: "desconocido",
            destinatario: "jugador",
          },
        ],
      }),
    );
    expect(eventos).toEqual([
      expect.objectContaining({ lado: "visitante", tipo: "amarilla", tecnico: false }),
      expect.objectContaining({ lado: "local", tipo: "roja", tecnico: true }),
    ]);
  });
});

const evento = (
  persona: string,
  tipo: EventoLiga["tipo"],
  jornada: number,
  equipo = "A",
  tecnico = false,
): EventoLiga => ({
  partidoId: String(jornada),
  equipoId: equipo,
  equipo: `Equipo ${equipo}`,
  persona,
  personaClave: persona.toLowerCase(),
  tipo,
  tecnico,
  jornada,
});

const partido = (jornada: number, dia = jornada, cobertura = "leida") => ({
  id: String(jornada),
  local: "A",
  visitante: "B",
  jornada,
  fecha: `2026-10-${String(dia).padStart(2, "0")}`,
  estado: "finalizado",
  cobertura,
});
const calendario = (...jornadas: number[]) => contextoDisciplina(jornadas.map((j) => partido(j)));
describe("tablas de la liga", () => {
  it("ordena los goleadores y los empatados comparten puesto", () => {
    const tabla = goleadores([
      evento("Ana", "gol", 1),
      evento("Ana", "gol", 2),
      evento("Bea", "gol", 1, "B"),
      evento("Bea", "gol", 2, "B"),
      evento("Cora", "gol", 1),
      evento("Cora", "gol_propia", 2),
      evento("Ana", "amarilla", 2),
    ]);
    expect(tabla.map((g) => [g.puesto, g.persona, g.goles])).toEqual([
      [1, "Ana", 2],
      [1, "Bea", 2],
      [3, "Cora", 1],
    ]);
  });

  it("dos personas con el mismo nombre en equipos distintos no se suman", () => {
    const tabla = goleadores([evento("Xan", "gol", 1, "A"), evento("Xan", "gol", 1, "B")]);
    expect(tabla).toHaveLength(2);
  });

  it("avisa de quien está a una amarilla de la sanción", () => {
    const eventos = [1, 2, 3, 4].map((j) => evento("Ana", "amarilla", j));
    expect(disciplina(eventos, 5, calendario(1, 2, 3, 4))[0]).toMatchObject({
      persona: "Ana",
      amarillas: 4,
      situacion: "apercibido",
    });
  });

  it("quien completa el ciclo en el último partido de su equipo se pierde el siguiente y luego vuelve a 0", () => {
    const eventos = [1, 2, 3, 4, 5].map((j) => evento("Ana", "amarilla", j));
    expect(disciplina(eventos, 5, calendario(1, 2, 3, 4, 5))[0]).toMatchObject({
      situacion: "sancionado",
      amarillas: 5,
      enCiclo: 5,
    });
    // Partido firme posterior sin eventos: sanción cumplida y ciclo a 0.
    expect(disciplina(eventos, 5, calendario(1, 2, 3, 4, 5, 6))[0]).toMatchObject({
      situacion: null,
      enCiclo: 0,
    });
    // Una amarilla posterior inicia un nuevo ciclo en 1/5.
    expect(
      disciplina([...eventos, evento("Ana", "amarilla", 7)], 5, calendario(1, 2, 3, 4, 5, 6, 7))[0],
    ).toMatchObject({
      situacion: null,
      amarillas: 6,
      enCiclo: 1,
    });
  });

  it("un expulsado en el último partido se pierde al menos el siguiente", () => {
    const tabla = disciplina(
      [evento("Ana", "roja", 3), evento("Bea", "doble_amarilla", 2), evento("Cora", "amarilla", 3)],
      5,
      calendario(2, 3),
    );
    expect(tabla[0]).toMatchObject({ persona: "Ana", situacion: "expulsado", expulsiones: 1 });
    expect(tabla.find((d) => d.persona === "Bea")).toMatchObject({ situacion: null });
  });

  it("las tarjetas a técnicos no cuentan para los ciclos de jugadores", () => {
    const eventos = [1, 2, 3, 4].map((j) => evento("Míster", "amarilla", j, "A", true));
    expect(disciplina(eventos, 5, calendario(1, 2, 3, 4))).toEqual([]);
  });

  it("una expulsión antigua no avisa si el equipo ya jugó después, aunque ese acta no dejara eventos", () => {
    const eventos = [evento("Ana", "roja", 1)];
    expect(disciplina(eventos, 5, calendario(1, 2))[0]).toMatchObject({ situacion: null });
    expect(disciplina(eventos, 5, calendario(1))[0]).toMatchObject({
      situacion: "expulsado",
    });
  });

  it("J4 disputada tras J8 manda por fecha e ID para expulsión y quinta amarilla", () => {
    const partidos = [
      partido(1, 1),
      partido(2, 2),
      partido(3, 3),
      { ...partido(4, 4), id: "ida" },
      partido(8, 8),
      partido(4, 12),
    ];
    const eventos = [
      evento("Ana", "roja", 4),
      { ...evento("Bea", "roja", 4), partidoId: "ida" },
      ...[1, 2, 3, 8, 4].map((j) => evento("Cora", "amarilla", j)),
      ...[1, 2, 3, 8].map((j) => evento("Dora", "amarilla", j)),
      { ...evento("Dora", "amarilla", 4), partidoId: "ida" },
    ];
    const tabla = disciplina(eventos, 5, contextoDisciplina(partidos));
    expect(tabla.map((f) => [f.persona, f.situacion, f.enCiclo])).toEqual([
      ["Ana", "expulsado", 0],
      ["Cora", "sancionado", 5],
      ["Bea", null, 0],
      ["Dora", null, 0],
    ]);
  });

  it("un marcador provisional no retira sanciones previas ni aporta tarjetas sin confirmar", () => {
    const partidos = [1, 2, 3, 4, 5].map((j) => partido(j));
    for (const provisional of [
      partido(6, 6, "solo_marcador"),
      { ...partido(6, 6, "desconocida"), estado: "en_juego" },
    ]) {
      const contexto = contextoDisciplina([...partidos, provisional]);
      const eventos = [
        ...[1, 2, 3, 4, 5].map((j) => evento("Ana", "amarilla", j)),
        evento("Bea", "roja", 5),
        evento("Cora", "roja", 6),
      ];
      expect(contexto.pendientes.has("A")).toBe(true);
      const tabla = disciplina(eventos, 5, contexto);
      expect(tabla.find((f) => f.persona === "Ana")).toMatchObject({
        enCiclo: 5,
        expulsiones: 0,
        situacion: "sancionado",
      });
      expect(tabla.find((f) => f.persona === "Bea")).toMatchObject({
        expulsiones: 1,
        situacion: "expulsado",
      });
      expect(tabla.find((f) => f.persona === "Cora")).toBeUndefined();
    }
  });

  it("una fecha ausente junto a partidos fechados marca el equipo como pendiente de confirmar", () => {
    const contexto = contextoDisciplina([partido(1, 1), { ...partido(2, 2), fecha: null }]);
    expect(contexto.pendientes.has("A")).toBe(true);
  });

  it("la doble de J6 conserva las tres anteriores y la cronología íntegra sin cruzar jugadores", () => {
    const acta = eventosDeFicha(parsearFicha(j6, marcas as MarcaFicha[]));
    const doblesActa = acta.filter((e) => e.tipo === "doble_amarilla");
    expect(doblesActa).toHaveLength(2);
    const doble = doblesActa[0]!;
    const eventos = acta.map((e) => ({
      ...e,
      equipoId: e.lado === "local" ? "A" : "B",
      equipo: e.lado,
      partidoId: "6",
      jornada: 6,
    }));
    const expulsado = eventos.find((e) => e.personaClave === doble.personaClave)!;
    const previas = [1, 2, 3].map((j) => ({
      ...expulsado,
      tipo: "amarilla" as const,
      partidoId: String(j),
      jornada: j,
    }));
    // Otro jugador o el mismo nombre en el equipo contrario conserva su amarilla simple.
    const homonimoRival: EventoLiga = {
      ...expulsado,
      equipoId: expulsado.equipoId === "A" ? "B" : "A",
      equipo: "contrario",
      tipo: "amarilla",
    };
    expect(
      eventos
        .filter((e) => e.personaClave === doble.personaClave && e.lado === doble.lado)
        .map((e) => e.tipo),
    ).toEqual(["amarilla", "doble_amarilla"]);
    const enJ6 = disciplina(
      [...previas, ...eventos, homonimoRival],
      5,
      calendario(1, 2, 3, 6),
    );
    expect(
      enJ6.find((f) => f.personaClave === doble.personaClave && f.equipoId === expulsado.equipoId),
    ).toMatchObject({ enCiclo: 3, expulsiones: 1, situacion: "expulsado" });
    expect(
      enJ6.find((f) => f.personaClave === doble.personaClave && f.equipoId === homonimoRival.equipoId),
    ).toMatchObject({ enCiclo: 1, expulsiones: 0, situacion: null });
    // Cumplido el partido de sanción en J7, sigue con 3 amarillas acumuladas.
    expect(
      disciplina([...previas, ...eventos], 5, calendario(1, 2, 3, 6, 7)).find(
        (f) => f.personaClave === doble.personaClave,
      ),
    ).toMatchObject({ enCiclo: 3, expulsiones: 1, situacion: null });
  });

  it("la roja directa sola no toca el ciclo, y la amarilla previa seguida de roja directa suma 1", () => {
    const tres = [1, 2, 3].map((j) => evento("Ana", "amarilla", j));
    const roja = evento("Ana", "roja", 4);
    expect(disciplina([roja], 5, calendario(4))[0]).toMatchObject({
      amarillas: 0,
      enCiclo: 0,
      expulsiones: 1,
      situacion: "expulsado",
    });
    expect(disciplina([...tres, roja], 5, calendario(1, 2, 3, 4))[0]).toMatchObject({
      enCiclo: 3,
      expulsiones: 1,
      situacion: "expulsado",
    });
    const amarillaYRoja = [...tres, evento("Ana", "amarilla", 4), roja];
    expect(disciplina(amarillaYRoja, 5, calendario(1, 2, 3, 4))[0]).toMatchObject({
      enCiclo: 4,
      expulsiones: 1,
      situacion: "expulsado",
    });
    // Tras cumplir en J5, conserva las 4 amarillas y queda apercibida.
    expect(disciplina(amarillaYRoja, 5, calendario(1, 2, 3, 4, 5))[0]).toMatchObject({
      enCiclo: 4,
      expulsiones: 1,
      situacion: "apercibido",
    });
    const quintaYRoja = [...amarillaYRoja, evento("Ana", "amarilla", 5), evento("Ana", "roja", 5)];
    expect(disciplina(quintaYRoja, 5, calendario(1, 2, 3, 4, 5))[0]).toMatchObject({
      enCiclo: 5,
      situacion: "expulsado",
      motivo: expect.stringContaining("completa el ciclo"),
    });
  });

  it("conserva identidades diferentes aunque compartan apodo y equipo", () => {
    const homonimos = ["alex perez", "alex rey"].map((personaClave) => ({
      ...evento("Álex", "gol", 1),
      personaClave,
    }));
    expect(goleadores(homonimos).map((f) => f.personaClave)).toEqual(["alex perez", "alex rey"]);
    expect(
      disciplina(
        homonimos.map((e) => ({ ...e, tipo: "amarilla" })),
        5,
        calendario(1),
      ),
    ).toHaveLength(2);
  });
});
