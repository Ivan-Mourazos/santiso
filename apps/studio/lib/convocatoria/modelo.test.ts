import { describe, expect, it } from "vitest";
import {
  convocatoriaInicial,
  convocatoriaPropuesta,
  errorDeConvocatoria,
  peticionDeConvocatoria,
  textoInstagramConvocatoria,
  textoWhatsApp,
} from "./modelo";
import { leerPeticion } from "@/lib/cartel2/esquema";
import { medidasDe } from "@/lib/cartel2/modelo";
import type { JugadorAlineacion, PartidoAlineacion } from "@/lib/alineacion/modelo";

describe("convocatoria", () => {
  it("marca todos por defecto y exige al menos uno, con quedada opcional", () => {
    const c = convocatoriaInicial(["a", "b"]);
    expect(c.jugadores).toEqual(["a", "b"]);
    expect(errorDeConvocatoria(c)).toBeNull();
    expect(errorDeConvocatoria({ ...c, jugadores: [] })).toContain("al menos");
    expect(errorDeConvocatoria({ ...c, jugadores: ["a", "a"] })).toContain("repetido");
    expect(errorDeConvocatoria({ ...c, horaQuedada: "25:00" })).toContain("hora");
  });

  it("propone sin sancionados ni expulsados y hereda la quedada de la anterior", () => {
    const ids = Array.from({ length: 18 }, (_, i) => String(i));
    const anterior = {
      jugadores: ["0"],
      horaQuedada: "16:00",
      lugarQuedada: "Campo de Santiso",
      equipacion: "Amarela",
      nota: "Traer DNI",
    };
    const c = convocatoriaPropuesta(
      ids,
      [
        { jugadorId: "0", situacion: "sancionado" },
        { jugadorId: "1", situacion: "expulsado" },
        { jugadorId: "2", situacion: "apercibido" },
        { jugadorId: null, situacion: "sancionado" },
      ],
      anterior,
    );
    expect(c.jugadores).toEqual(ids.slice(2, 18));
    expect(c).toMatchObject({
      horaQuedada: "16:00",
      lugarQuedada: "Campo de Santiso",
      equipacion: "Amarela",
      nota: "",
    });
    expect(convocatoriaPropuesta(["a"], [], null)).toEqual(convocatoriaInicial(["a"]));
  });

  const partido: PartidoAlineacion = {
    id: "p",
    competicion: "Liga",
    jornada: 5,
    fecha: "2026-10-18T17:00",
    campo: "Campo Santiso",
    santisoLocal: false,
    finalizado: false,
    santiso: { nombre: "Santiso", escudoUrl: "/media/club.webp", escudo3d: true },
    rival: { nombre: "Rival", escudoUrl: "/media/rival.webp", escudo3d: false, color: null },
  };
  const jugadores: JugadorAlineacion[] = Array.from({ length: 22 }, (_, i) => ({
    id: String(i),
    nombre: `Xogador ${i + 1}`,
    apodo: i === 0 ? "Brais" : null,
    dorsal: 22 - i,
    fotoUrl: null,
    posicion: null,
    capitan: false,
  }));
  it("texto WhatsApp incluye solo convocados, por dorsal, con apodo y quedada", () => {
    const c = {
      ...convocatoriaInicial(["0", "1"]),
      horaQuedada: "16:00",
      lugarQuedada: "Entrada",
      equipacion: "Amarela",
      nota: "Puntualidade",
    };
    const texto = textoWhatsApp(partido, jugadores, c);
    expect(texto).toContain("Rival – Santiso");
    expect(texto).toContain("DOMINGO 18 OUT · 17:00");
    expect(texto).toContain("Quedada: 16:00 · Entrada");
    expect(texto).toContain("Equipación: Amarela");
    expect(texto).toContain("Puntualidade");
    expect(texto).toContain("22 · Brais");
    expect(texto.indexOf("21 · Xogador 2")).toBeLessThan(texto.indexOf("22 · Brais"));
    expect(texto).not.toContain("Xogador 3");
    const sinFecha = textoWhatsApp(
      { ...partido, fecha: null, campo: null },
      jugadores,
      convocatoriaInicial(["0"]),
    );
    expect(sinFecha).not.toContain("undefined");
    expect(sinFecha).not.toContain("Quedada:");
  });
  it("convocatoria inicial propone 16 y permite ampliar hasta 22", () => {
    expect(convocatoriaInicial(jugadores.map((j) => j.id)).jugadores).toHaveLength(16);
    expect(
      errorDeConvocatoria({ ...convocatoriaInicial([]), jugadores: jugadores.map((j) => j.id) }),
    ).toBeNull();
    expect(
      errorDeConvocatoria({
        ...convocatoriaInicial([]),
        jugadores: Array.from({ length: 23 }, (_, i) => String(i)),
      }),
    ).toContain("22");
  });
  it.each([11, 16, 22])(
    "cartel de %i nombres válido, 4:5 y sin colarse en alineación",
    (cantidad) => {
      const c = {
        ...convocatoriaInicial([]),
        jugadores: jugadores.slice(0, cantidad).map((j) => j.id),
      };
      const peticion = peticionDeConvocatoria("Senior", partido, jugadores, c, {
        institucionales: [],
        patrocinadores: [],
        colorRival: "#abcdef",
      });
      expect(leerPeticion(peticion)).toEqual(peticion);
      expect(medidasDe(peticion.plantilla)).toEqual({ ancho: 1080, alto: 1350 });
      if (peticion.plantilla !== "convocatoria") throw new Error("plantilla");
      expect(peticion.datos.convocados).toHaveLength(cantidad);
      expect(peticion.datos.rival.color).toBe("#abcdef");
      expect(peticion.datos.local).toBe(false);
      expect(
        leerPeticion({ ...peticion, datos: { ...peticion.datos, convocados: [] } }),
      ).toBeNull();
    },
  );

  describe("vestuario y pública", () => {
    const c = {
      ...convocatoriaInicial(["0", "1", "2"]),
      horaQuedada: "16:00",
      lugarQuedada: "Entrada do campo",
      equipacion: "Amarela",
      nota: "Traer DNI e puntualidade",
    };
    const recursos = { institucionales: [], patrocinadores: [], colorRival: "#abcdef" };

    it("el vestuario lleva quedada y nota; por defecto es así y en 4:5", () => {
      const peticion = peticionDeConvocatoria("Senior", partido, jugadores, c, recursos);
      if (peticion.plantilla !== "convocatoria") throw new Error("plantilla");
      expect(peticion.formato).toBe("publicacion");
      expect(peticion.datos).toMatchObject({
        horaQuedada: "16:00",
        lugarQuedada: "Entrada do campo",
        equipacion: "Amarela",
        nota: "Traer DNI e puntualidade",
      });
    });

    it.each(["publicacion", "historia"] as const)(
      "la pública (%s) no lleva quedada ni nota interna, y sí convocados y equipación",
      (formato) => {
        const peticion = peticionDeConvocatoria("Senior", partido, jugadores, c, recursos, {
          formato,
          modo: "publica",
        });
        if (peticion.plantilla !== "convocatoria") throw new Error("plantilla");
        expect(peticion.datos).toMatchObject({
          horaQuedada: "",
          lugarQuedada: "",
          nota: "",
          equipacion: "Amarela",
        });
        expect(peticion.datos.convocados).toHaveLength(3);
        // Nada de la quedada ni de la nota viaja en la petición, ni escondido en otro campo.
        const json = JSON.stringify(peticion);
        for (const interno of ["16:00", "Entrada do campo", "DNI"])
          expect(json).not.toContain(interno);
        expect(leerPeticion(JSON.parse(json))).toEqual(peticion);
      },
    );

    it("se pide en 4:5 o en historia 9:16", () => {
      const historia = peticionDeConvocatoria("Senior", partido, jugadores, c, recursos, {
        formato: "historia",
      });
      if (historia.plantilla !== "convocatoria") throw new Error("plantilla");
      expect(medidasDe(historia.plantilla, historia.formato)).toEqual({ ancho: 1080, alto: 1920 });
      expect(leerPeticion(historia)).toEqual(historia);
      expect(leerPeticion({ ...historia, formato: "cadrado" })).toBeNull();
    });

    it("el pie de Instagram es corto, sin quedada ni nota, y acaba en #UDSantiso", () => {
      const texto = textoInstagramConvocatoria(partido);
      const lineas = texto.split("\n");
      expect(lineas.length).toBeGreaterThanOrEqual(1);
      expect(lineas.length).toBeLessThanOrEqual(3);
      expect(lineas[0]).toBe("📋 Convocatoria · Rival – UD Santiso FC");
      expect(lineas[1]).toBe("Domingo 18 de outubro · 17:00 h · Campo Santiso");
      expect(lineas.at(-1)).toBe("#UDSantiso");
      expect(texto).not.toMatch(/Quedada|Nota/);
      expect(textoInstagramConvocatoria({ ...partido, fecha: null, campo: null })).toBe(
        "📋 Convocatoria · Rival – UD Santiso FC\n#UDSantiso",
      );
    });
  });
});
