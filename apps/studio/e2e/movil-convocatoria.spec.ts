import { expect, test } from "@playwright/test";
import type { PeticionCartel } from "../lib/cartel2/modelo";

// Solo lectura: ninguna acción de guardar ni llamada a Gemini.
for (const ancho of [360, 390]) {
  test(`convocatoria a ${ancho}px: fichas compactas, controles de 44px y nada tapado por las pestañas`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: ancho, height: 844 });
    await page.goto("/admin/convocatoria?categoria=Senior");
    const lista = page.getByRole("list", { name: "Plantilla Senior" });
    await expect(lista).toBeVisible({ timeout: 30000 });
    const fichas = lista.getByRole("button");
    expect(await fichas.count()).toBeGreaterThan(0);
    const medidas = await lista.evaluate((el) => {
      const estilo = getComputedStyle(el);
      const alturas = [...el.querySelectorAll("button")].map(
        (b) => b.getBoundingClientRect().height,
      );
      return {
        columnas: estilo.gridTemplateColumns.split(" ").length,
        altura: el.getBoundingClientRect().height,
        maxima: Math.max(...alturas),
        gap: parseFloat(estilo.rowGap),
      };
    });
    // Estilo F: lista de una columna (casilla, dorsal, nombre y demarcación), no mosaico.
    expect(medidas.columnas).toBe(1);
    expect(medidas.altura).toBeLessThanOrEqual(2 * 844);
    // Presupuesto independiente del número actual de inscritos: una plantilla de 22, en filas.
    expect(22 * medidas.maxima + 21 * medidas.gap).toBeLessThanOrEqual(2 * 844);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    for (const control of await page
      .locator("main button:visible, main select:visible, main summary:visible")
      .all()) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    // Desde el 16/11/2026 no hay barra flotante: la acción va en el formulario. Con la
    // convocatoria ya guardada se llama «Pasar al once inicial»; sin guardar, «Guardar y pasar
    // al once inicial». Bajando del todo, lo último (los carteles) no queda tapado por las
    // pestañas.
    await expect(
      page.getByRole("button", { name: /^(Guardar y pasar|Pasar) al once inicial$/ }),
    ).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const ultimo = page.getByRole("region", { name: "Convocatoria: cartel" });
    const caja = (await ultimo.boundingBox())!;
    const pestanas = (await page
      .getByRole("navigation", { name: "Accesos rápidos" })
      .boundingBox())!;
    expect(caja.y + caja.height).toBeLessThanOrEqual(pestanas.y + 1);
  });
}

for (const [cantidad, formato] of [
  [11, "publicacion"],
  [22, "publicacion"],
  [11, "historia"],
  [22, "historia"],
] as const) {
  const alto = formato === "historia" ? 1920 : 1350;
  test(`cartel con ${cantidad} convocados en ${formato}: dos columnas y contenido dentro del lienzo`, async ({
    page,
  }, testInfo) => {
    const equipo = {
      nombre: "UD Santiso FC",
      escudo: null,
      propio: true,
      color: "#f5c518",
      relieve: false,
    };
    const peticion: PeticionCartel = {
      plantilla: "convocatoria",
      formato,
      datos: {
        institucionales: [],
        patrocinadores: [],
        categoria: "Senior",
        competicion: "Terceira Galicia",
        jornada: "5",
        club: equipo,
        rival: { ...equipo, nombre: "Rival de Nome Longo", propio: false },
        local: true,
        fecha: "2026-10-18",
        hora: "17:00",
        campo: "Campo Municipal de Santiso",
        horaQuedada: "16:00",
        lugarQuedada: "Entrada do campo",
        equipacion: "Amarela e negra",
        nota:
          cantidad === 22
            ? Array.from({ length: 20 }, (_, i) => `Aviso ${i + 1}`).join("\n")
            : "Puntualidade. Traede a equipación completa.",
        convocados: Array.from({ length: cantidad }, (_, i) => ({
          dorsal: String(i + 1),
          nombre: `Xogador con nome longo ${i + 1}`,
          capitan: false,
        })),
      },
    };
    await page.setViewportSize({ width: 1080, height: alto });
    await page.goto("/render/cartel");
    await page.waitForFunction(() => typeof window.__pintarCartel === "function");
    await page.evaluate((p) => window.__pintarCartel?.(p), peticion);
    const cartel = page.locator("[data-listo] [data-cartel]");
    await expect(cartel).toBeVisible();
    await expect(cartel.locator("ol li")).toHaveCount(cantidad);
    const medidas = await cartel.evaluate((el) => {
      const lienzo = el.getBoundingClientRect();
      const lista = el.querySelector("ol")!;
      const limites = lista.getBoundingClientRect();
      const dentro = [...lista.querySelectorAll("li, li span")].every((n) => {
        const caja = n.getBoundingClientRect();
        return (
          caja.bottom <= limites.bottom + 1 &&
          caja.right <= limites.right + 1 &&
          n.scrollHeight <= n.clientHeight + 1 &&
          n.scrollWidth <= n.clientWidth + 1
        );
      });
      return {
        ancho: lienzo.width,
        alto: lienzo.height,
        dentro,
        columnas: getComputedStyle(lista).gridTemplateColumns.split(" ").length,
      };
    });
    expect(medidas).toEqual({ ancho: 1080, alto, dentro: true, columnas: 2 });
    await cartel.screenshot({
      path: testInfo.outputPath(`convocatoria-${cantidad}-${formato}.png`),
    });
  });
}

test("once inicial con nombres largos y doce suplentes: se genera y se lee entero", async ({
  page,
}) => {
  const equipo = {
    nombre: "U.D. Santiso F.C.",
    escudo: null,
    propio: true,
    color: "#f5c518",
    relieve: false,
  };
  // Once inicial en historia 9:16 (el cartel de alineación antiguo se retiró el 03/12/2026).
  const peticion: PeticionCartel = {
    plantilla: "campo",
    formato: "historia",
    datos: {
      momento: "previa",
      institucionales: [],
      patrocinadores: [],
      categoria: "Senior",
      competicion: "Segunda Futgal - Grupo 2",
      jornada: "3",
      club: equipo,
      rival: { ...equipo, nombre: "Sociedad Deportiva Cultural Recesende de Teo", propio: false },
      local: true,
      fecha: "2026-10-18",
      hora: "17:00",
      campo: "Municipal de Santiso",
      golesClub: null,
      golesRival: null,
      sistema: "4-4-2",
      huecos: Array.from({ length: 11 }, (_, i) => ({
        dorsal: String(10 + i),
        nombre: `Sergio Vázquez Lorenzo ${i}`,
        capitan: i === 0,
        portero: i === 0,
      })),
      suplentes: Array.from({ length: 12 }, (_, i) => ({
        dorsal: String(30 + i),
        nombre: `Manu Mejuto Castro ${i}`,
        capitan: false,
      })),
    },
  };
  // El servidor comprueba que todo se lea (dentro de su sitio y sin pisarse); si no, da 422.
  const respuesta = await page.request.post("/api/carteles/png", { data: peticion });
  expect(respuesta.status()).toBe(200);
});

// Lote 4: el Once inicial sale en historia 9:16 y en publicación 4:5. Con el banquillo lleno
// (doce suplentes de nombre largo) el servidor tiene que poder leerlo todo en los dos formatos.
for (const formato of ["publicacion", "historia"] as const) {
  test(`once inicial en el campo (${formato}) con diez titulares y doce suplentes: se lee entero`, async ({
    page,
  }) => {
    const equipo = {
      nombre: "UD Santiso FC",
      escudo: null,
      propio: true,
      color: "#f5c518",
      relieve: false,
    };
    const peticion: PeticionCartel = {
      plantilla: "campo",
      formato,
      datos: {
        institucionales: [],
        patrocinadores: [],
        categoria: "Senior",
        competicion: "Segunda Futgal - Grupo 2",
        jornada: "3",
        momento: "previa",
        club: equipo,
        rival: { ...equipo, nombre: "SDC Recesende de Teo", propio: false },
        local: true,
        fecha: "2026-10-18",
        hora: "17:00",
        campo: "Municipal de Santiso",
        golesClub: null,
        golesRival: null,
        sistema: "4-4-2",
        // Diez: se puede salir con uno menos.
        huecos: Array.from({ length: 11 }, (_, i) =>
          i === 10
            ? null
            : { dorsal: String(i + 1), nombre: `Vázquez Lorenzo ${i}`, capitan: i === 3, portero: i === 0 },
        ),
        suplentes: Array.from({ length: 12 }, (_, i) => ({
          dorsal: String(12 + i),
          nombre: `Mejuto Castro ${i}`,
          capitan: false,
        })),
      },
    };
    const respuesta = await page.request.post("/api/carteles/png", { data: peticion });
    expect(respuesta.status()).toBe(200);
  });
}
