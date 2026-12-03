import sharp from "sharp";
import { describe, expect, it } from "vitest";
import type { FormState } from "@/components/admin/cartel/types";
import { aHex, colorDominante, oscurecer } from "./color";
import { dataLonga, textoInstagram } from "@/lib/cartel/instagram";
import { leerPeticion } from "./esquema";
import { peticionDeFormulario } from "./formulario";
import {
  categoriaCartel,
  fechaCartel,
  goleadores,
  medidasDe,
  MEDIDAS,
  MEDIDAS_HISTORIA,
  nombreCompletoCorto,
  nombreDeCartel,
  PLANTILLAS,
  urlFoto,
} from "./modelo";
import { filasLinea, MAX_CENTRAL, medidasColumnas, medidasLinea } from "./cronoloxia";
import type { EventoCartel } from "./modelo";

/** Píxeles RGBA de una imagen hecha con franjas de colores, como un escudo simplificado. */
async function pixeles(franjas: { color: string; alto: number }[], ancho = 40) {
  const alto = franjas.reduce((s, f) => s + f.alto, 0);
  let y = 0;
  const capas = [];
  for (const f of franjas) {
    capas.push({
      input: await sharp({
        create: { width: ancho, height: f.alto, channels: 4, background: f.color },
      })
        .png()
        .toBuffer(),
      top: y,
      left: 0,
    });
    y += f.alto;
  }
  return sharp({
    create: { width: ancho, height: alto, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite(capas)
    .raw()
    .toBuffer();
}

/** Formulario del Estudio con valores de prueba; `cambios` sobrescribe lo que haga falta. */
function formulario(cambios: Partial<FormState> = {}): FormState {
  return {
    categoria: "Senior",
    jugadorXOffset: 0.5,
    jugadorYOffset: 0.4,
    jugadorZoom: 1.2,
    showCarouselIndicator: false,
    competicion_id: "c",
    competicion: "Tercera Futgal - Grupo 3",
    jornada: "2",
    rivalNombre: "C.D. Berres",
    rivalEscudoUrl: "/media/escudos/berres.webp",
    fecha: "2026-10-04",
    hora: "17:00",
    lugar: "Pardiñeiro",
    santisoSide: "right",
    golesLocal: "1",
    golesRival: "3",
    estadio: "",
    localSponsor: "",
    rivalSponsor: "",
    events: [
      { id: "1", minuto: "10", tipo: "gol", equipo: "rival", jugador: "Rival Uno" },
      { id: "2", minuto: "20", tipo: "gol", equipo: "local", jugador: "Bareto" },
      { id: "3", minuto: "30", tipo: "penalti", equipo: "local", jugador: "Bareto" },
      { id: "4", minuto: "40", tipo: "amarela", equipo: "local", jugador: "Moncho" },
      {
        id: "5",
        minuto: "60",
        tipo: "cambio",
        equipo: "local",
        jugador: "Pío",
        jugadorEntra: "Tato",
      },
      { id: "6", minuto: "", tipo: "amarela", equipo: "rival", jugador: "" },
    ],
    categoriasText: "",
    matches: [
      {
        rival: "Melide",
        rivalEscudoUrl: "/media/m.webp",
        fecha: "2026-10-03",
        categoria: "Veteranos",
        hora: "19:00",
        lugar: "",
        santisoSide: "left",
      },
      {
        rival: "",
        rivalEscudoUrl: "",
        fecha: "",
        categoria: "Senior",
        hora: "",
        santisoSide: "left",
      },
    ],
    jugadorFotoUrl: "",
    noso11Flip: false,
    titulares: [
      { id: "a", dorsal: "1", nome: "Miguel Pampín", eCapitan: false },
      { id: "b", dorsal: "4", nome: "Iago SR", eCapitan: true },
      { id: "c", dorsal: "", nome: "  ", eCapitan: false },
    ],
    suplentes: [],
    multiusosTema: "fichaje",
    multiusosTitulo: "Benvido, Hugo",
    multiusosTexto: "Chega do Arzúa.",
    multiusosImg1Url: "/media/a.webp",
    multiusosImg2Url: "",
    clasificacionTipo: "liga",
    clasificacionNombre: "",
    clasificacionData: [
      { posicion: 1, nombre: "S.D. Cruces", pj: 1, pg: 1, pe: 0, pp: 0, gf: 6, gc: 1, pts: 3 },
      {
        posicion: 2,
        nombre: "U.D. Santiso F.C.",
        pj: 1,
        pg: 0,
        pe: 0,
        pp: 1,
        gf: 1,
        gc: 3,
        pts: 0,
      },
    ],
    fichaxeTipo: "fichaxe",
    fichaxeNombre: "",
    fichaxeApellido: "",
    fichaxeDetalle: "",
    fichaxeFrase: "",
    fichaxeConEscudo: true,
    comunicadoTipo: "oficial",
    comunicadoTitulo: "",
    comunicadoTexto: "",
    comunicadoFecha: "",
    comunicadoFirma: "A Directiva",
    loteriaSorteo: "nadal",
    loteriaAnio: 2026,
    loteriaNumeros: "",
    loteriaTitulo: "",
    loteriaSubtitulo: "",
    loteriaPrezo: "",
    loteriaXoga: "",
    loteriaPuntos: "",
    loteriaNota: "",
    loteriaDecimoFoto: "",
    loteriaBaul: false,
    loteriaBaulFoto: "",
    loteriaBaulX: 0.5,
    loteriaBaulY: 0.5,
    loteriaBaulZoom: 1,
    loteriaBaulTexto: "",
    showAssets: true,
    ...cambios,
  } as FormState;
}

const recursos = {
  escudosClub: { Senior: "/media/santiso-senior.webp" } as Record<string, string>,
  patrocinadores: ["/media/p.webp"],
  institucionales: ["/media/rfgf.webp"],
  escudosEn3d: [] as string[],
  coloresEquipo: {} as Record<string, string>,
};
const opciones = {
  color: (url: string | null) => (url ? "#d32f2f" : "#64748b"),
  composicion: "diagonal" as const,
};

describe("colorDominante", () => {
  it("se queda con el color del club, no con el blanco del fondo ni el negro del contorno", async () => {
    const rgba = await pixeles([
      { color: "#ffffff", alto: 40 },
      { color: "#000000", alto: 10 },
      { color: "#1e88e5", alto: 20 },
      { color: "#d32f2f", alto: 8 },
    ]);
    const color = colorDominante(rgba);
    expect(color && aHex(color)).toBe("#1e88e5");
  });

  it("ignora lo transparente y los grises; sin color, null", async () => {
    const rgba = await pixeles([
      { color: "#00000000", alto: 30 },
      { color: "#808080", alto: 30 },
      { color: "#ffffff", alto: 10 },
    ]);
    expect(colorDominante(rgba)).toBeNull();
  });

  it("oscurecer mezcla con negro", () => {
    expect(oscurecer({ r: 200, g: 100, b: 50 }, 0.5)).toEqual({ r: 100, g: 50, b: 25 });
  });
});

describe("modelo", () => {
  it("fecha y categoría en gallego, sin depender de la zona horaria", () => {
    expect(fechaCartel("2026-09-27")).toEqual({ dia: "DOMINGO", numero: "27", mes: "SET" });
    expect(fechaCartel("2026-10-03")).toEqual({ dia: "SÁBADO", numero: "3", mes: "OUT" });
    expect(fechaCartel("")).toBeNull();
    expect(categoriaCartel("Veteranos")).toBe("VETERANOS");
  });

  it("agrupa los goles por jugador, sin minutos y con la propia marcada", () => {
    expect(
      goleadores(
        [
          { minuto: "59", jugador: "Bareto", lado: "local", tipo: "gol" },
          { minuto: "66", jugador: "Bareto", lado: "local", tipo: "penalti" },
          { minuto: "80", jugador: "Rival", lado: "local", tipo: "propia" },
          { minuto: "5", jugador: "Otro", lado: "visitante", tipo: "gol" },
        ],
        "local",
      ),
    ).toEqual([
      { nombre: "Bareto", goles: 2 },
      { nombre: "Rival (p.p.)", goles: 1 },
    ]);
  });

  it("acorta los nombres completos del acta sin coma", () => {
    expect(nombreCompletoCorto("Brahiam Daniel Gonzalez Benitez")).toBe("Brahiam Gonzalez");
    expect(nombreCompletoCorto("Xoel Amboage Rial")).toBe("Xoel Amboage");
    expect(nombreCompletoCorto("Oscar de La Iglesia Bascoy")).toBe("Oscar Iglesia");
    expect(nombreCompletoCorto("Juan de Dios")).toBe("Juan Dios");
    expect(nombreCompletoCorto(" Iago  M. ")).toBe("Iago M.");
  });

  it("acorta los nombres del acta a nombre y primer apellido", () => {
    expect(nombreDeCartel("MENDEZ CASTRO, FRANCISCO")).toBe("FRANCISCO MENDEZ");
    expect(nombreDeCartel("VIEITES PENA, CESAR")).toBe("CESAR VIEITES");
    expect(nombreDeCartel("RODRIGUEZ MELLA, JOSE MANUEL")).toBe("JOSE RODRIGUEZ");
    expect(nombreDeCartel(" Bareto ")).toBe("Bareto");
    expect(
      goleadores(
        [{ minuto: "36", jugador: "VIEITES PENA, CESAR", lado: "local", tipo: "gol" }],
        "local",
      ),
    ).toEqual([{ nombre: "CESAR VIEITES", goles: 1 }]);
  });

  it("resultado: con pocas incidencias la letra crece sin partir nombres; con muchas, encoge", () => {
    const tarjeta = (jugador: string, lado: "local" | "visitante" = "local") =>
      ({ minuto: "10", tipo: "amarilla", lado, jugador, entra: "" }) as const;
    const pocas = medidasLinea([tarjeta("MENDEZ CASTRO, FRANCISCO")], false);
    expect(pocas.cuerpo).toBeGreaterThanOrEqual(40);
    const muchas = medidasLinea(
      Array.from({ length: 13 }, () => tarjeta("Iago Castro")),
      false,
    );
    expect(muchas.cuerpo).toBeLessThan(pocas.cuerpo);
    expect(muchas.cuerpo).toBeGreaterThanOrEqual(30);
    expect(pocas.denso).toBe(false);
    // Con muchos cambios (dos líneas cada uno), el marcador encoge para que quepa la lista.
    const cambio = {
      minuto: "10",
      tipo: "cambio",
      lado: "local",
      jugador: "Ramos",
      entra: "Xoel",
    } as const;
    expect(
      medidasLinea(
        Array.from({ length: 13 }, () => cambio),
        false,
      ).denso,
    ).toBe(true);
  });

  it("resultado: hasta 13 incidencias todas en la línea; con más, las amarillas van abajo", () => {
    const e = (minuto: number, tipo: EventoCartel["tipo"], lado: "local" | "visitante") =>
      ({ minuto: String(minuto), tipo, lado, jugador: `Xogador ${minuto}`, entra: "" }) as const;
    const siete = [
      e(5, "gol", "local"),
      e(10, "amarilla", "visitante"),
      e(20, "roja", "local"),
      e(30, "amarilla", "local"),
      e(40, "gol", "visitante"),
      e(50, "amarilla", "local"),
      e(60, "gol", "local"),
    ];
    expect(filasLinea(siete)).toEqual({
      enLinea: siete,
      amarillasLocal: [],
      amarillasVisitante: [],
    });
    const dieciocho = Array.from({ length: 18 }, (_, i) =>
      e(
        i * 5 + 1,
        i % 2 ? "amarilla" : i % 4 ? "gol" : "doble_amarilla",
        i % 3 ? "local" : "visitante",
      ),
    );
    const r = filasLinea(dieciocho);
    expect(r.enLinea.every((x) => x.tipo !== "amarilla")).toBe(true);
    expect(r.enLinea).toHaveLength(9);
    expect([...r.amarillasLocal, ...r.amarillasVisitante]).toHaveLength(9);
    expect(r.amarillasLocal.every((x) => x.lado === "local")).toBe(true);
    expect(r.amarillasVisitante.every((x) => x.lado === "visitante")).toBe(true);
    expect(medidasLinea(r.enLinea, true).cuerpo).toBeGreaterThanOrEqual(30);
  });
});

describe("peticionDeFormulario", () => {
  it("partido: el Santiso de visitante con su amarillo; el rival con el color de su escudo", () => {
    const p = peticionDeFormulario("partido", formulario(), recursos, opciones);
    if (p.plantilla !== "partido") throw new Error("plantilla");
    expect(p.datos.local).toMatchObject({ nombre: "C.D. Berres", propio: false, color: "#d32f2f" });
    expect(p.datos.visitante).toMatchObject({
      nombre: "UD Santiso FC",
      propio: true,
      color: "#f5c518",
    });
  });

  it("resultado: goles con el lado del marcador y solo los goles", () => {
    const p = peticionDeFormulario("resumo", formulario(), recursos, opciones);
    if (p.plantilla !== "resultado") throw new Error("plantilla");
    expect([p.datos.golesLocal, p.datos.golesVisitante]).toEqual([1, 3]);
    // El Santiso juega fuera: sus goles («local» en el formulario) son del visitante.
    expect(p.datos.goles).toEqual([
      { minuto: "10", jugador: "Rival Uno", lado: "local", tipo: "gol" },
      { minuto: "20", jugador: "Bareto", lado: "visitante", tipo: "gol" },
      { minuto: "30", jugador: "Bareto", lado: "visitante", tipo: "penalti" },
    ]);
  });

  it("cronoloxía: todos los hechos con nombre, con los tipos traducidos", () => {
    const p = peticionDeFormulario("cronoloxia", formulario(), recursos, opciones);
    if (p.plantilla !== "cronoloxia") throw new Error("plantilla");
    expect(p.datos.eventos.map((e) => e.tipo)).toEqual([
      "gol",
      "gol",
      "penalti",
      "amarilla",
      "cambio",
    ]);
    expect(p.datos.eventos[4]).toMatchObject({ jugador: "Pío", entra: "Tato", lado: "visitante" });
  });

  it("resultado del acta: descuento intacto, doble amarilla sin roja y Santiso visitante", () => {
    const f = formulario({
      events: [
        { id: "a", minuto: "45+2", tipo: "gol", equipo: "local", jugador: "Bareto" },
        { id: "b", minuto: "81", tipo: "doble_amarela", equipo: "rival", jugador: "Rival Dous" },
      ],
    });
    const p = peticionDeFormulario("despues", f, recursos, { ...opciones, formato: "historia" });
    if (p.plantilla !== "cronoloxia") throw new Error("plantilla");
    expect(p.formato).toBe("historia");
    expect(p.datos.visitante.nombre).toContain("Santiso");
    expect(p.datos.eventos).toEqual([
      expect.objectContaining({ minuto: "45+2", tipo: "gol", lado: "visitante" }),
      expect.objectContaining({ minuto: "81", tipo: "doble_amarilla", lado: "local" }),
    ]);
    expect(leerPeticion(p)).toMatchObject({ formato: "historia" });
  });

  it("resultado con solo marcador: acta pendiente y sin incidencias inventadas", () => {
    const p = peticionDeFormulario(
      "despues",
      formulario({ actaPendiente: true, events: [] }),
      recursos,
      opciones,
    );
    if (p.plantilla !== "cronoloxia") throw new Error("plantilla");
    expect(p.datos).toMatchObject({ actaPendiente: true, eventos: [], golesLocal: 1 });
  });

  it("próximos: solo los partidos con rival, con el Santiso de su categoría", () => {
    const p = peticionDeFormulario("proximos", formulario(), recursos, opciones);
    if (p.plantilla !== "proximos") throw new Error("plantilla");
    expect(p.datos.partidos).toHaveLength(1);
    expect(p.datos.partidos[0]!.local.nombre).toBe("UD Santiso FC Solaina");
  });

  it("O Noso 11: el campo en publicación, sin jugadores vacíos, con marcador y portero", () => {
    const p = peticionDeFormulario("noso11", formulario(), recursos, opciones);
    if (p.plantilla !== "campo") throw new Error("plantilla");
    expect(p.formato).toBe("publicacion");
    expect(p.datos.momento).toBe("final");
    expect(p.datos.huecos.filter(Boolean)).toHaveLength(2);
    expect(p.datos.huecos[0]).toEqual({
      dorsal: "1",
      nombre: "Miguel Pampín",
      capitan: false,
      portero: true,
    });
    // El Santiso va de visitante: sus goles son los del visitante (3), los del rival los de casa (1).
    expect([p.datos.golesClub, p.datos.golesRival]).toEqual([3, 1]);
    expect(p.datos.local).toBe(false);
    expect(leerPeticion(JSON.parse(JSON.stringify(p)))).not.toBeNull();
  });

  it("O Noso 11: no vuelve a colocar a un titular retirado de un hueco explícito", () => {
    const f = formulario({
      titulares: [
        { id: "fila-1", jugadorId: "j1", dorsal: "1", nome: "Porteiro", eCapitan: false },
        { id: "fila-2", jugadorId: "j9", dorsal: "9", nome: "Dianteiro", eCapitan: false },
      ],
    });
    const p = peticionDeFormulario("noso11", f, recursos, {
      ...opciones,
      colocacion: { sistema: "4-4-2", huecos: [null, "j9", ...Array<null>(9).fill(null)] },
    });
    if (p.plantilla !== "campo") throw new Error("plantilla");
    expect(p.datos.huecos[0]).toBeNull();
    expect(p.datos.huecos.filter(Boolean)).toHaveLength(1);
    expect(p.datos.huecos[1]?.nombre).toBe("Dianteiro");
  });

  it("O Noso 11: respeta la colocación elegida, por jugador de la base", () => {
    const f = formulario({
      titulares: [
        {
          id: "fila-1",
          jugadorId: "j1",
          dorsal: "1",
          nome: "Porteiro",
          eCapitan: false,
          posicion: "POR",
        },
        {
          id: "fila-2",
          jugadorId: "j9",
          dorsal: "9",
          nome: "Dianteiro",
          eCapitan: false,
          posicion: "DC",
        },
      ],
    });
    const huecos = [null, null, null, null, null, null, null, null, null, "j9", "j1"];
    const p = peticionDeFormulario("noso11", f, recursos, {
      ...opciones,
      colocacion: { sistema: "4-3-3", huecos },
    });
    if (p.plantilla !== "campo") throw new Error("plantilla");
    expect(p.datos.sistema).toBe("4-3-3");
    expect(p.datos.huecos[9]).toMatchObject({ nombre: "Dianteiro", portero: false });
    expect(p.datos.huecos[10]).toMatchObject({ nombre: "Porteiro" });
  });

  it("O Noso 11 sin marcador no inventa el resultado", () => {
    const p = peticionDeFormulario(
      "noso11",
      formulario({ golesLocal: "", golesRival: "" }),
      recursos,
      opciones,
    );
    if (p.plantilla !== "campo") throw new Error("plantilla");
    expect([p.datos.golesClub, p.datos.golesRival]).toEqual([null, null]);
  });

  it("anuncio: tema e imágenes que hay", () => {
    const p = peticionDeFormulario("multiusos", formulario(), recursos, opciones);
    if (p.plantilla !== "anuncio") throw new Error("plantilla");
    expect(p.datos).toMatchObject({ tema: "fichaje", imagenes: ["/media/a.webp"] });
  });

  it("anuncio: fichajes y comunicados sin logos; celebraciones con ellos", () => {
    for (const tema of ["fichaje", "formal", "medico"] as const) {
      const p = peticionDeFormulario(
        "multiusos",
        formulario({ multiusosTema: tema }),
        recursos,
        opciones,
      );
      if (p.plantilla !== "anuncio") throw new Error("plantilla");
      expect(p.datos.institucionales, tema).toEqual([]);
      expect(p.datos.patrocinadores, tema).toEqual([]);
    }
    const fiesta = peticionDeFormulario(
      "multiusos",
      formulario({ multiusosTema: "celebracion" }),
      recursos,
      opciones,
    );
    if (fiesta.plantilla !== "anuncio") throw new Error("plantilla");
    expect(fiesta.datos.institucionales).toEqual(recursos.institucionales);
  });

  it("fichaje y comunicado: sin logos; la foto, la subida con su encuadre", () => {
    const f = peticionDeFormulario(
      "fichaxe",
      formulario({
        fichaxeNombre: " Hugo ",
        fichaxeApellido: "Cea",
        jugadorFotoUrl: "data:image/png;base64,AAAA",
        jugadorZoom: 0.6,
      }),
      recursos,
      opciones,
    );
    if (f.plantilla !== "fichaxe") throw new Error("plantilla");
    expect(f.datos).toMatchObject({ nombre: "Hugo", apellido: "Cea" });
    // El zoom de O Noso 11 puede bajar de 1; a pantalla completa no deja huecos.
    expect(f.datos.foto?.zoom).toBe(1);
    expect(f.datos).not.toHaveProperty("patrocinadores");
    const c = peticionDeFormulario(
      "comunicado",
      formulario({ comunicadoTipo: "medico", comunicadoTitulo: " Baixas " }),
      recursos,
      opciones,
    );
    if (c.plantilla !== "comunicado") throw new Error("plantilla");
    expect(c.datos).toMatchObject({ tipo: "medico", titulo: "Baixas" });
    expect(c.datos).not.toHaveProperty("institucionales");
  });

  it("lotaría: números de cinco cifras, importes limpios, sin patrocinadores ni logos", () => {
    const p = peticionDeFormulario(
      "loteria",
      formulario({
        loteriaNumeros: "12.345, 678, 67890, 11111",
        loteriaPrezo: "5 €",
        loteriaXoga: "2.5",
        loteriaPuntos: "Bar do campo\nXogadores",
      }),
      recursos,
      opciones,
    );
    if (p.plantilla !== "loteria") throw new Error("plantilla");
    expect(p.datos).toMatchObject({ numeros: ["12345", "67890"], prezo: "5", xoga: "2,50" });
    expect(p.datos).not.toHaveProperty("patrocinadores");
    expect(p.datos).not.toHaveProperty("institucionales");
    expect(p.datos.baul).toBeNull();
    expect(leerPeticion(JSON.parse(JSON.stringify(p)))).not.toBeNull();
    const texto = textoInstagram(
      "loteria",
      formulario({
        loteriaNumeros: "14712",
        loteriaPrezo: "22",
        loteriaXoga: "20",
        loteriaPuntos: "Casa Suárez",
      }),
    );
    expect(texto).toContain("LOTARÍA DE NADAL 2026");
    expect(texto).toContain("número 14712");
    expect(texto).toContain("20 € décimo + 2 € donativo");
    expect(texto).toContain("· Casa Suárez");
    expect(texto).not.toContain("BAÚL");
  });

  it("lotaría con Baúl: foto y cómo participar; sin Baúl no va nada", () => {
    const p = peticionDeFormulario(
      "loteria",
      formulario({
        loteriaNumeros: "14712",
        loteriaDecimoFoto: "data:image/png;base64,AAAA",
        loteriaBaul: true,
        loteriaBaulFoto: "/media/baul.webp",
        loteriaBaulX: 0.3,
        loteriaBaulY: 0.8,
        loteriaBaulZoom: 1.5,
        loteriaBaulTexto: " Rifas individuais:\nXogadores ",
      }),
      recursos,
      opciones,
    );
    if (p.plantilla !== "loteria") throw new Error("plantilla");
    expect(p.datos.decimoFoto).toBe("data:image/png;base64,AAAA");
    expect(p.datos.baul).toEqual({
      foto: "/media/baul.webp",
      encuadre: { x: 0.3, y: 0.8, zoom: 1.5 },
      participar: "Rifas individuais:\nXogadores",
    });
    expect(leerPeticion(JSON.parse(JSON.stringify(p)))).not.toBeNull();
    // Los carteles guardados antes del encuadre siguen leyéndose.
    const antiguo = { foto: "/media/baul.webp", participar: "Rifas individuais:" };
    expect(
      leerPeticion(JSON.parse(JSON.stringify({ ...p, datos: { ...p.datos, baul: antiguo } }))),
    ).not.toBeNull();
  });

  it("clasificación: marca la fila del Santiso", () => {
    const p = peticionDeFormulario("clasificacion", formulario(), recursos, opciones);
    if (p.plantilla !== "clasificacion" || p.datos.tipo !== "liga") throw new Error("plantilla");
    expect(p.datos.filas.map((f) => f.propio)).toEqual([false, true]);
    expect(p.datos.titulo).toBe("Tercera Futgal - Grupo 3");
  });
});

describe("escudos del club y relieve", () => {
  it("la localidad manual, incluso vacía, manda sobre la previa", () => {
    const previas = {
      p: {
        categoria: "Senior",
        rivalNombre: "C.D. Berres",
        localidad: "A Estrada",
        club: { posicion: null, racha: [] },
        rival: { posicion: null, racha: [] },
      },
    };
    for (const localidad of ["Santiso manual", ""]) {
      const f = formulario({
        partido_id: "p",
        rivalNombre: "C.D. Berres",
        categoria: "Senior",
        localidad,
      });
      f.matches = [
        { ...f.matches[0]!, partidoId: "p", rival: "C.D. Berres", categoria: "Senior", localidad },
      ];
      const partido = peticionDeFormulario("partido", f, recursos, { ...opciones, previas });
      expect(partido.datos).toMatchObject({ localidad });
      const axenda = peticionDeFormulario("proximos", f, recursos, { ...opciones, previas });
      if (axenda.plantilla !== "proximos") throw new Error("plantilla");
      expect(axenda.datos.partidos[0]).toMatchObject({ localidad });
    }
  });
  it("axenda conserva cuatro partidos y su contexto por identidad, aunque cambie el lado", () => {
    const f = formulario({ partido_id: "p" });
    f.matches = Array.from({ length: 4 }, () => ({
      ...f.matches[0]!,
      partidoId: "p",
      rival: "C.D. Berres",
      categoria: "Senior",
      santisoSide: "right",
    }));
    const p = peticionDeFormulario("proximos", f, recursos, {
      ...opciones,
      formato: "historia",
      previas: {
        p: {
          categoria: "Senior",
          rivalNombre: "C.D. Berres",
          localidad: "A Estrada",
          club: { posicion: 2, racha: ["V"] },
          rival: { posicion: 7, racha: ["D"] },
        },
      },
    });
    if (p.plantilla !== "proximos") throw new Error("plantilla");
    expect(p.datos.partidos).toHaveLength(4);
    expect(p.formato).toBe("historia");
    expect(p.datos.partidos[0]).toMatchObject({
      localidad: "A Estrada",
      contexto: { visitante: { posicion: 2 }, local: { posicion: 7 } },
    });
    const otro = peticionDeFormulario("partido", { ...f, rivalNombre: "Otro" }, recursos, {
      ...opciones,
      previas: {
        p: {
          categoria: "Senior",
          rivalNombre: "C.D. Berres",
          localidad: "A Estrada",
          club: { posicion: 2, racha: [] },
          rival: { posicion: 7, racha: [] },
        },
      },
    });
    expect(otro.datos).not.toHaveProperty("contexto");
  });
  it("el Santiso usa el escudo de su equipo de la categoría; si no hay, el del Senior", () => {
    const vet = peticionDeFormulario(
      "partido",
      formulario({ categoria: "Veteranos" }),
      { ...recursos, escudosClub: { Veteranos: "/media/vet.webp", Senior: "/media/sen.webp" } },
      opciones,
    );
    if (vet.plantilla !== "partido") throw new Error("plantilla");
    expect(vet.datos.visitante.escudo).toBe("/media/vet.webp");
    const vetSinEscudo = peticionDeFormulario(
      "partido",
      formulario({ categoria: "Veteranos" }),
      { ...recursos, escudosClub: { Senior: "/media/sen.webp" } },
      opciones,
    );
    if (vetSinEscudo.plantilla !== "partido") throw new Error("plantilla");
    expect(vetSinEscudo.datos.visitante.escudo).toBe("/media/sen.webp");
    const sinEquipo = peticionDeFormulario(
      "partido",
      formulario(),
      { ...recursos, escudosClub: {} },
      opciones,
    );
    if (sinEquipo.plantilla !== "partido") throw new Error("plantilla");
    expect(sinEquipo.datos.visitante.escudo).toBeNull();
  });

  it("el color elegido en Equipos manda sobre el del escudo", () => {
    const p = peticionDeFormulario(
      "partido",
      formulario(),
      { ...recursos, coloresEquipo: { "c d berres": "#1d4ed8" } },
      opciones,
    );
    if (p.plantilla !== "partido") throw new Error("plantilla");
    const rival = p.datos.local.propio ? p.datos.visitante : p.datos.local;
    expect(rival.color).toBe("#1d4ed8");
    expect(rival.color2).toBeUndefined();
  });

  it("el segundo color del equipo llega al cartel y pasa la validación", () => {
    const p = peticionDeFormulario(
      "partido",
      formulario(),
      {
        ...recursos,
        coloresEquipo: { "c d berres": "#b91c1c" },
        coloresEquipo2: { "c d berres": "#ffffff" },
      },
      opciones,
    );
    if (p.plantilla !== "partido") throw new Error("plantilla");
    const rival = p.datos.local.propio ? p.datos.visitante : p.datos.local;
    expect(rival).toMatchObject({ color: "#b91c1c", color2: "#ffffff" });
    // El Santiso no cambia: negro y amarillo.
    const club = p.datos.local.propio ? p.datos.local : p.datos.visitante;
    expect(club.color2).toBeUndefined();
    expect(leerPeticion(p)).not.toBeNull();
  });

  it("sin relieve los escudos marcados en 3D; con relieve el resto", () => {
    const p = peticionDeFormulario(
      "partido",
      formulario(),
      { ...recursos, escudosEn3d: ["/media/escudos/berres.webp"] },
      opciones,
    );
    if (p.plantilla !== "partido") throw new Error("plantilla");
    expect(p.datos.local.relieve).toBe(false);
    expect(p.datos.visitante.relieve).toBe(true);
  });
});

describe("cartel de alineación en el campo", () => {
  const equipo = {
    nombre: "Santiso",
    escudo: null,
    propio: true,
    color: "#f5c518",
    relieve: false,
  };
  const huecos = Array.from({ length: 11 }, (_, i) =>
    i === 3
      ? null
      : { dorsal: String(i + 1), nombre: `Xogador ${i + 1}`, capitan: i === 5, portero: i === 0 },
  );
  const campo = (formato: "publicacion" | "historia", cambios: Record<string, unknown> = {}) => ({
    plantilla: "campo",
    formato,
    datos: {
      institucionales: [],
      patrocinadores: [],
      categoria: "Senior",
      competicion: "Liga",
      jornada: "10",
      momento: formato === "historia" ? "previa" : "final",
      club: equipo,
      rival: { ...equipo, nombre: "Rival", propio: false },
      local: true,
      fecha: "2026-11-16",
      hora: "16:30",
      campo: "A Cañoteira",
      golesClub: formato === "historia" ? null : 2,
      golesRival: formato === "historia" ? null : 0,
      sistema: "4-4-2",
      huecos,
      suplentes: [{ dorsal: "2", nombre: "Tono", capitan: false }],
      ...cambios,
    },
  });

  it("admite publicación e historia, con huecos vacíos", () => {
    for (const formato of ["publicacion", "historia"] as const) {
      const leida = leerPeticion(campo(formato));
      expect(leida?.plantilla, formato).toBe("campo");
      expect(leida?.plantilla === "campo" && leida.datos.huecos[3]).toBeNull();
    }
  });

  it("rechaza menos de 11 huecos, sistema desconocido o sin formato", () => {
    expect(leerPeticion(campo("publicacion", { huecos: huecos.slice(0, 10) }))).toBeNull();
    expect(leerPeticion(campo("publicacion", { sistema: "2-3-5" }))).toBeNull();
    const { formato: _sin, ...sinFormato } = campo("publicacion");
    expect(leerPeticion(sinFormato)).toBeNull();
  });

  it("mide 4:5 en publicación y 9:16 en historia", () => {
    expect(medidasDe("campo", "publicacion")).toEqual(MEDIDAS);
    expect(medidasDe("campo", "historia")).toEqual(MEDIDAS_HISTORIA);
  });
});

describe("leerPeticion", () => {
  it("sin foto de fondo: la de un cartel antiguo se descarta al leerlo y no llega a dibujarse", () => {
    const base = peticionDeFormulario("partido", formulario(), recursos, opciones);
    if (base.plantilla !== "partido") throw new Error("plantilla");
    const foto = { url: "/media/campo.webp", x: 0.3, y: 0.8, estilo: "color", zoom: 1.2 };
    const alineacion = {
      plantilla: "alineacion",
      datos: {
        ...base.datos,
        club: base.datos.local,
        rival: base.datos.visitante,
        local: true,
        titulares: [],
        suplentes: [],
        foto,
      },
    };
    for (const antigua of [alineacion, { ...base, datos: { ...base.datos, foto } }]) {
      const leida = leerPeticion(antigua);
      expect(leida, antigua.plantilla).not.toBeNull();
      expect(leida!.datos, antigua.plantilla).not.toHaveProperty("foto");
    }
    const resultado = peticionDeFormulario("resumo", formulario(), recursos, opciones);
    expect(resultado.datos).not.toHaveProperty("foto");
  });
  it("acepta la petición de cada plantilla sacada del formulario", () => {
    const tipos = [
      "partido",
      "resumo",
      "cronoloxia",
      "proximos",
      "noso11",
      "multiusos",
      "clasificacion",
      "fichaxe",
      "comunicado",
      "loteria",
    ] as const;
    const plantillas = tipos.map((t) => {
      const p = peticionDeFormulario(t, formulario(), recursos, opciones);
      expect(leerPeticion(JSON.parse(JSON.stringify(p))), t).not.toBeNull();
      return p.plantilla;
    });
    // La alineación no sale del formulario del Estudio: tiene su pantalla (lib/alineacion).
    // «once» es la lista antigua de O Noso 11: solo para reabrir carteles viejos.
    expect(plantillas.sort()).toEqual(
      PLANTILLAS.filter((p) => !["alineacion", "convocatoria", "once"].includes(p)).sort(),
    );
  });

  it("solo admite imágenes de /media/ o data:, nunca otra máquina", () => {
    const p = peticionDeFormulario("resumo", formulario(), recursos, opciones);
    if (p.plantilla !== "resultado") throw new Error("plantilla");
    const conEscudo = (escudo: string) =>
      leerPeticion({ ...p, datos: { ...p.datos, local: { ...p.datos.local, escudo } } });
    for (const buena of [
      "",
      "/media/escudos/berres.webp",
      "/media/escudos/A%C3%B1o%20nuevo..webp",
      "data:image/png;base64,iVBORw0KGgo=",
      "data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%2F%3E",
    ]) {
      expect(conEscudo(buena), buena).not.toBeNull();
    }
    for (const mala of [
      "http://127.0.0.1:1/probe",
      "https://example.com/a.png",
      "//example.com/a.png",
      "/api/carteles/png",
      "/media/../api/x",
      "/media/%2e%2E/api/x",
      "/media//example.com/a.png",
      "/media/a.webp?x=1",
      "/media\\..\\api",
      "data:text/html;base64,PGgxPg==",
      "file:///C:/Windows/win.ini",
    ]) {
      expect(conEscudo(mala), mala).toBeNull();
    }
    const conLogo = { ...p, datos: { ...p.datos, patrocinadores: ["http://10.0.0.1/x.png"] } };
    expect(leerPeticion(conLogo)).toBeNull();
  });

  it("rechaza lo que no tiene forma de cartel", () => {
    expect(leerPeticion(null)).toBeNull();
    expect(leerPeticion({ plantilla: "otra", datos: {} })).toBeNull();
    const p = peticionDeFormulario("partido", formulario(), recursos, opciones);
    expect(leerPeticion({ ...p, datos: { ...p.datos, local: { nombre: "x" } } })).toBeNull();
  });
});

describe("urlFoto", () => {
  it("pide la media local al ancho del cartel exportado; lo demás, tal cual", () => {
    expect(urlFoto("/media/partidos/f.webp")).toBe("/media/partidos/f.webp?ancho=2160");
    expect(urlFoto("/media/partidos/f.webp?ancho=480")).toBe("/media/partidos/f.webp?ancho=480");
    expect(urlFoto("data:image/png;base64,AAA")).toBe("data:image/png;base64,AAA");
  });
});

describe("texto de Instagram", () => {
  it("fecha en gallego, legible", () => {
    expect(dataLonga("2026-10-04")).toBe("Domingo 4 de outubro");
    expect(dataLonga("")).toBe("");
  });

  it("previa: cruce en su orden, fecha, hora y campo", () => {
    const texto = textoInstagram("partido", formulario());
    expect(texto).toContain("SÉNIOR · Xornada 2 · Tercera Futgal - Grupo 3");
    expect(texto).toContain("🆚 C.D. Berres – UD Santiso FC");
    expect(texto).toContain("Domingo 4 de outubro · 17:00 h");
    expect(texto).toContain("📍 Pardiñeiro");
    expect(texto).toContain("#UDSantiso #Senior");
  });

  it("resultado visitante compacto, pendiente y sin marcador", () => {
    expect(textoInstagram("despues", formulario()).split("\n")).toEqual([
      "C.D. Berres 1–3 UD Santiso FC",
      "Xornada 2 · Tercera Futgal - Grupo 3",
      "#UDSantiso",
    ]);
    expect(textoInstagram("despues", formulario({ actaPendiente: true }))).toContain(
      "Acta pendente",
    );
    expect(textoInstagram("despues", formulario({ golesLocal: "" }))).toBe("");
  });

  it("próximos: solo partidos con rival, máximo dos", () => {
    const texto = textoInstagram("proximos", formulario());
    expect(texto).toContain("UD Santiso FC Solaina – Melide");
    expect(texto).toContain("Sábado 3 de outubro · 19:00 h");
    expect(texto).toContain("#Veteranos");
  });

  it("pie del once identifica la previsión", () => {
    expect(textoInstagram("noso11", formulario({ oncePrevisto: true })).split("\n")).toEqual([
      "O Noso 11 · Once proposto",
      "C.D. Berres – UD Santiso FC",
      "#UDSantiso",
    ]);
  });

  it("clasificación compacta: tabla, posto e puntos do Santiso", () => {
    const texto = textoInstagram(
      "clasificacion",
      formulario({
        clasificacionTipo: "liga",
        clasificacionNombre: "Tercera Futgal - Grupo 3",
        clasificacionJornada: "12",
        clasificacionData: [
          { nombre: "Rival", posicion: 1, pj: 2, pg: 2, pe: 0, pp: 0, gf: 4, gc: 1, pts: 6 },
          {
            nombre: "U.D. Santiso F.C.",
            posicion: 2,
            pj: 2,
            pg: 1,
            pe: 1,
            pp: 0,
            gf: 3,
            gc: 2,
            pts: 4,
          },
        ],
      }),
    );
    expect(texto.split("\n")).toEqual([
      "📊 Clasificación · Sénior · Xornada 12 · Tercera Futgal - Grupo 3",
      "Imos 2º con 4 puntos (1V 1E 0D).",
      "#UDSantiso",
    ]);
  });

  it("celebración y fichaje compactos, con #UDSantiso", () => {
    expect(
      textoInstagram(
        "multiusos",
        formulario({ multiusosTema: "celebracion", multiusosTitulo: "Campións!" }),
      ).split("\n"),
    ).toEqual(["🎉 CAMPIÓNS!", "Chega do Arzúa.", "#UDSantiso"]);
    expect(
      textoInstagram(
        "fichaxe",
        formulario({
          fichaxeNombre: "Hugo",
          fichaxeApellido: "Cea Amor",
          fichaxeDetalle: "Medio centro",
        }),
      ).split("\n"),
    ).toEqual(["✍️ NOVA INCORPORACIÓN: Hugo Cea Amor", "Medio centro", "#UDSantiso"]);
  });
});

describe("resultado con muchísimas incidencias", () => {
  it("con más de 16 filas en la línea, pasa a una columna por equipo y cabe", () => {
    const eventos = Array.from({ length: 26 }, (_, i) => ({
      minuto: String(i * 3),
      tipo: i % 7 === 0 ? ("cambio" as const) : ("gol" as const),
      lado: i % 2 ? ("local" as const) : ("visitante" as const),
      jugador: "Nicolás Carbajales",
      entra: "Xoel",
    }));
    const { enLinea } = filasLinea(eventos);
    expect(enLinea.length).toBeGreaterThan(MAX_CENTRAL);
    const columnas = [
      enLinea.filter((e) => e.lado === "local"),
      enLinea.filter((e) => e.lado === "visitante"),
    ];
    expect(medidasColumnas(columnas).cuerpo).toBeGreaterThanOrEqual(26);
  });
});
