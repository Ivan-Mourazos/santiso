import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** BD migrada con temporada activa y una competición Senior. */
async function entorno() {
  const dir = mkdtempSync(path.join(tmpdir(), "santiso-equipos-"));
  process.env.SANTISO_DATA_DIR = dir;
  vi.resetModules();
  globalThis.santisoConexionDb = undefined;
  const bd = await import("@santiso/db");
  const { db, cerrar } = await bd.abrirDb(bd.urlArchivo(path.join(dir, "santiso.db")));
  await bd.migrarBd(db);
  const [temporada] = await db
    .insert(bd.schema.temporadas)
    .values({ nombre: "2026/27", activa: true })
    .returning({ id: bd.schema.temporadas.id });
  if (!temporada) throw new Error("sin temporada");
  const [competicion] = await db
    .insert(bd.schema.competiciones)
    .values({ temporadaId: temporada.id, categoria: "Senior", nombre: "Liga" })
    .returning({ id: bd.schema.competiciones.id });
  if (!competicion) throw new Error("sin competición");
  cerrar();
  return { acciones: await import("./equipos"), competicionId: competicion.id };
}

const pngRojo = () =>
  sharp({
    create: { width: 30, height: 30, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 1 } },
  })
    .png()
    .toBuffer();

const formulario = (campos: Record<string, string>, escudo?: File) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) f.set(k, v);
  if (escudo) f.set("escudo", escudo);
  return f;
};

describe("acciones de equipos", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    delete process.env.SANTISO_DATA_DIR;
    vi.restoreAllMocks();
  });

  it("guarda el nombre normalizado, como el resto de la base", async () => {
    const { acciones } = await entorno();
    expect(
      await acciones.guardarEquipo(
        formulario({ id: "", nombre: "MELIDE VETERANOS", categoria: "Veteranos" }),
      ),
    ).toMatchObject({ ok: true, datos: { nombre: "Melide" } });
  });

  it("crea un equipo con su clave normalizada", async () => {
    const { acciones } = await entorno();
    expect(
      await acciones.guardarEquipo(
        formulario({ id: "", nombre: "  S.D. Touro ", categoria: "Senior" }),
      ),
    ).toMatchObject({
      ok: true,
      datos: { nombre: "S.D. Touro", categoria: "Senior", es_propio: false, escudo_url: null },
    });
  });

  it("marca como propio cualquier equipo del club", async () => {
    const { acciones } = await entorno();
    expect(
      await acciones.guardarEquipo(
        formulario({ id: "", nombre: "U.D. Santiso F.C.", categoria: "Senior" }),
      ),
    ).toMatchObject({ ok: true, datos: { es_propio: true } });
  });

  it("rechaza un nombre repetido en la misma categoría", async () => {
    const { acciones } = await entorno();
    await acciones.guardarEquipo(formulario({ id: "", nombre: "S.D. Touro", categoria: "Senior" }));
    expect(
      await acciones.guardarEquipo(
        formulario({ id: "", nombre: "s.d.  touro", categoria: "Senior" }),
      ),
    ).toMatchObject({ ok: false, error: "Ya existe un equipo con ese nombre en esta categoría." });
  });

  it("guarda el color del equipo, lo quita vacío y rechaza uno mal escrito", async () => {
    const { acciones } = await entorno();
    const creado = await acciones.guardarEquipo(
      formulario({ id: "", nombre: "S.D. Touro", categoria: "Senior", color: "#1D4ED8" }),
    );
    expect(creado).toMatchObject({ ok: true, datos: { color: "#1d4ed8" } });
    if (!creado.ok) throw new Error("no se creó");
    expect(
      await acciones.guardarEquipo(
        formulario({
          id: creado.datos.id,
          nombre: "S.D. Touro",
          categoria: "Senior",
          color: "azul",
        }),
      ),
    ).toMatchObject({ ok: false, error: "El color debe ser #rrggbb." });
    expect(
      await acciones.guardarEquipo(
        formulario({ id: creado.datos.id, nombre: "S.D. Touro", categoria: "Senior", color: "" }),
      ),
    ).toMatchObject({ ok: true, datos: { color: null } });
  });

  it("guarda un segundo color y lo quita cuando se quita el primero", async () => {
    const { acciones } = await entorno();
    const base = { nombre: "C.D. San Mamed", categoria: "Senior" };
    const creado = await acciones.guardarEquipo(
      formulario({ id: "", ...base, color: "#B91C1C", color2: "#FFFFFF" }),
    );
    expect(creado).toMatchObject({ ok: true, datos: { color: "#b91c1c", color_2: "#ffffff" } });
    if (!creado.ok) return;
    const id = creado.datos.id;
    expect(
      await acciones.guardarEquipo(formulario({ id, ...base, color: "#b91c1c", color2: "rojo" })),
    ).toMatchObject({ ok: false, error: "El segundo color debe ser #rrggbb." });
    // Guardar sin mandar los colores (por ejemplo, solo el escudo) no los toca.
    expect(await acciones.guardarEquipo(formulario({ id, ...base }))).toMatchObject({
      ok: true,
      datos: { color: "#b91c1c", color_2: "#ffffff" },
    });
    // Un segundo color sin primero no tiene con qué fundirse: se va con él.
    expect(
      await acciones.guardarEquipo(formulario({ id, ...base, color: "", color2: "#ffffff" })),
    ).toMatchObject({ ok: true, datos: { color: null, color_2: null } });
  });

  it("un color cambiado a mano deja de ser el de la federación; guardar el mismo no", async () => {
    const { acciones } = await entorno();
    const base = { nombre: "C.D. Berres", categoria: "Senior" };
    const creado = await acciones.guardarEquipo(
      formulario({ id: "", ...base, color: "#f4c300", color2: "#111111" }),
    );
    if (!creado.ok) throw new Error(creado.error);
    const id = creado.datos.id;
    const bd = await import("@santiso/db");
    const { eq } = await import("drizzle-orm");
    const { db } = await globalThis.santisoConexionDb!;
    const marca = async () =>
      (
        await db
          .select({ f: bd.schema.equipos.colorFederacion })
          .from(bd.schema.equipos)
          .where(eq(bd.schema.equipos.id, id))
      )[0]?.f;
    await db
      .update(bd.schema.equipos)
      .set({ colorFederacion: true })
      .where(eq(bd.schema.equipos.id, id));
    await acciones.guardarEquipo(formulario({ id, ...base, color: "#F4C300", color2: "#111111" }));
    expect(await marca()).toBe(true);
    await acciones.guardarEquipo(formulario({ id, ...base }));
    expect(await marca()).toBe(true);
    await acciones.guardarEquipo(formulario({ id, ...base, color: "#f4c300", color2: "#ffffff" }));
    expect(await marca()).toBe(false);
  });

  it("admite el mismo nombre en otra categoría", async () => {
    const { acciones } = await entorno();
    await acciones.guardarEquipo(formulario({ id: "", nombre: "S.D. Touro", categoria: "Senior" }));
    expect(
      await acciones.guardarEquipo(
        formulario({ id: "", nombre: "S.D. Touro", categoria: "Veteranos" }),
      ),
    ).toMatchObject({ ok: true });
  });

  it("rechaza un nombre vacío", async () => {
    const { acciones } = await entorno();
    expect(
      await acciones.guardarEquipo(formulario({ id: "", nombre: "   ", categoria: "Senior" })),
    ).toMatchObject({ ok: false });
  });

  it("guarda el escudo como clave relativa y lo devuelve como ruta de media", async () => {
    const { acciones } = await entorno();
    const escudo = new File([await pngRojo()], "e.png", { type: "image/png" });
    const creado = await acciones.guardarEquipo(
      formulario({ id: "", nombre: "Con Escudo", categoria: "Senior" }, escudo),
    );
    if (!creado.ok) throw new Error("no se creó");
    expect(creado.datos.escudo_url).toMatch(/^\/media\/escudos\/[0-9a-f-]{36}\.webp$/);
  });

  it("al editar sin escudo nuevo conserva el que tenía", async () => {
    const { acciones } = await entorno();
    const escudo = new File([await pngRojo()], "e.png", { type: "image/png" });
    const creado = await acciones.guardarEquipo(
      formulario({ id: "", nombre: "Con Escudo", categoria: "Senior" }, escudo),
    );
    if (!creado.ok) throw new Error("no se creó");

    expect(
      await acciones.guardarEquipo(
        formulario({ id: creado.datos.id, nombre: "Renombrado", categoria: "Senior" }),
      ),
    ).toMatchObject({
      ok: true,
      datos: { nombre: "Renombrado", escudo_url: creado.datos.escudo_url },
    });
  });

  it("inscribe el equipo en la competición indicada al crearlo", async () => {
    const { acciones, competicionId } = await entorno();
    const creado = await acciones.guardarEquipo(
      formulario({ id: "", nombre: "Inscrito", categoria: "Senior", competicionId }),
    );
    if (!creado.ok) throw new Error("no se creó");

    const { inscritos } = await acciones.cargarPantallaEquipos("Senior", competicionId);
    expect(inscritos.map((e) => e.nombre)).toEqual(["Inscrito"]);
  });

  it("inscribir dos veces no duplica ni falla", async () => {
    const { acciones, competicionId } = await entorno();
    const creado = await acciones.guardarEquipo(
      formulario({ id: "", nombre: "Inscrito", categoria: "Senior", competicionId }),
    );
    if (!creado.ok) throw new Error("no se creó");

    expect(await acciones.inscribirEquipo(competicionId, creado.datos.id)).toEqual({
      ok: true,
      datos: null,
    });
    const { inscritos } = await acciones.cargarPantallaEquipos("Senior", competicionId);
    expect(inscritos).toHaveLength(1);
  });

  it("quitar de la competición no borra el equipo", async () => {
    const { acciones, competicionId } = await entorno();
    const creado = await acciones.guardarEquipo(
      formulario({ id: "", nombre: "Inscrito", categoria: "Senior", competicionId }),
    );
    if (!creado.ok) throw new Error("no se creó");

    expect(await acciones.quitarEquipoDeCompeticion(competicionId, creado.datos.id)).toEqual({
      ok: true,
      datos: null,
    });
    const { todos, inscritos } = await acciones.cargarPantallaEquipos("Senior", competicionId);
    expect(inscritos).toHaveLength(0);
    expect(todos).toHaveLength(1);
  });

  it("borra un equipo sin partidos", async () => {
    const { acciones, competicionId } = await entorno();
    const creado = await acciones.guardarEquipo(
      formulario({ id: "", nombre: "Efímero", categoria: "Senior" }),
    );
    if (!creado.ok) throw new Error("no se creó");

    expect(await acciones.borrarEquipo(creado.datos.id)).toEqual({ ok: true, datos: null });
    const { todos } = await acciones.cargarPantallaEquipos("Senior", competicionId);
    expect(todos).toHaveLength(0);
  });

  it("se niega a borrar un equipo que tiene partidos", async () => {
    const { acciones, competicionId } = await entorno();
    const local = await acciones.guardarEquipo(
      formulario({ id: "", nombre: "Local", categoria: "Senior" }),
    );
    const visitante = await acciones.guardarEquipo(
      formulario({ id: "", nombre: "Visitante", categoria: "Senior" }),
    );
    if (!local.ok || !visitante.ok) throw new Error("no se crearon");

    const bd = await import("@santiso/db");
    const { db } = await (await import("@/lib/server/db")).obtenerDb();
    const [jornada] = await db
      .insert(bd.schema.jornadas)
      .values({ competicionId, numero: 1 })
      .returning({ id: bd.schema.jornadas.id });
    if (!jornada) throw new Error("sin jornada");
    await db.insert(bd.schema.partidos).values({
      jornadaId: jornada.id,
      equipoLocalId: local.datos.id,
      equipoVisitanteId: visitante.datos.id,
    });

    expect(await acciones.borrarEquipo(local.datos.id)).toMatchObject({
      ok: false,
      error: "No se puede borrar: el equipo tiene partidos.",
    });
  });
});

it("el catálogo distingue homónimos y cuenta partidos sin multiplicarlos por inscripciones", async () => {
  const { acciones, competicionId } = await entorno();
  const { schema } = await import("@santiso/db");
  const { db } = await (await import("@/lib/server/db")).obtenerDb();
  const [senior, veterano, rival, libre] = await db
    .insert(schema.equipos)
    .values([
      { nombre: "Río", clave: "rio", categoria: "Senior" },
      { nombre: "Río", clave: "rio", categoria: "Veteranos" },
      { nombre: "Rival", clave: "rival", categoria: "Senior" },
      { nombre: "Libre", clave: "libre", categoria: "Senior" },
    ])
    .returning();
  if (!senior || !veterano || !rival || !libre) throw new Error("Faltan equipos");
  const [temporada] = await db
    .insert(schema.temporadas)
    .values({ nombre: "2025/26", activa: false })
    .returning();
  if (!temporada) throw new Error("Falta temporada");
  const [otra] = await db
    .insert(schema.competiciones)
    .values({ nombre: "Liga anterior", categoria: "Senior", temporadaId: temporada.id })
    .returning();
  if (!otra) throw new Error("Falta competición");
  await db.insert(schema.competicionEquipos).values([
    { equipoId: senior.id, competicionId },
    { equipoId: senior.id, competicionId: otra.id },
  ]);
  const [jornada] = await db
    .insert(schema.jornadas)
    .values({ competicionId, numero: 1 })
    .returning();
  if (!jornada) throw new Error("Falta jornada");
  await db.insert(schema.partidos).values([
    { jornadaId: jornada.id, equipoLocalId: senior.id, equipoVisitanteId: rival.id },
    { jornadaId: jornada.id, equipoLocalId: rival.id, equipoVisitanteId: senior.id },
  ]);
  const catalogo = await acciones.cargarCatalogoEquipos();
  expect(catalogo).toHaveLength(4);
  const ficha = catalogo.find((e) => e.id === senior.id);
  expect(ficha?.numeroPartidos).toBe(2);
  expect(ficha?.competiciones).toHaveLength(2);
  expect(ficha?.competiciones.map((c) => c.temporadaNombre).sort()).toEqual(["2025/26", "2026/27"]);
  expect(catalogo.find((e) => e.id === rival.id)).toMatchObject({
    numeroPartidos: 2,
    competiciones: [],
  });
  expect(catalogo.find((e) => e.id === veterano.id)).toMatchObject({
    nombre: "Río",
    categoria: "Veteranos",
    numeroPartidos: 0,
  });
  expect(catalogo.find((e) => e.id === libre.id)).toMatchObject({
    numeroPartidos: 0,
    competiciones: [],
  });
});

describe("«Editar» de la ficha", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    delete process.env.SANTISO_DATA_DIR;
    vi.doUnmock("@/lib/server/acceso/permisos");
    vi.restoreAllMocks();
  });

  it("cambia escudo, 3D y colores sin tocar el nombre ni «es propio»", async () => {
    const { acciones } = await entorno();
    const creado = await acciones.guardarEquipo(
      formulario({ id: "", nombre: "U.D. Santiso", categoria: "Senior" }),
    );
    if (!creado.ok) throw new Error(creado.error);
    const escudo = new File([new Uint8Array(await pngRojo())], "e.png", { type: "image/png" });
    const guardado = await acciones.guardarAspectoEquipo(
      formulario(
        // Aunque llegue un nombre, «Editar» no lo usa.
        { id: creado.datos.id, nombre: "Otro Club", escudo3d: "1", color: "#FFCC00", color2: "" },
        escudo,
      ),
    );
    expect(guardado).toMatchObject({
      ok: true,
      datos: { nombre: "U.D. Santiso", es_propio: true, escudo_3d: true, color: "#ffcc00", color_2: null },
    });
    expect(guardado.ok && guardado.datos.escudo_url).toBeTruthy();
    expect(
      await acciones.guardarAspectoEquipo(formulario({ id: "no-existe", color: "" })),
    ).toMatchObject({ ok: false, error: "Ese equipo ya no está." });
  });

  it("renombrar desde Equipos ya no le quita «es propio»", async () => {
    const { acciones } = await entorno();
    const creado = await acciones.guardarEquipo(
      formulario({ id: "", nombre: "U.D. Santiso", categoria: "Senior" }),
    );
    if (!creado.ok) throw new Error(creado.error);
    expect(
      await acciones.guardarEquipo(
        formulario({ id: creado.datos.id, nombre: "Club Renombrado", categoria: "Senior" }),
      ),
    ).toMatchObject({ ok: true, datos: { es_propio: true } });
  });

  it("el técnico no puede guardarlo aunque llame a la acción", async () => {
    vi.doMock("@/lib/server/acceso/permisos", () => ({
      soloAdmin: async () => ({ ok: false, error: "Solo el administrador." }),
    }));
    const { acciones } = await entorno();
    expect(
      await acciones.guardarAspectoEquipo(formulario({ id: "cualquiera", color: "#000000" })),
    ).toEqual({ ok: false, error: "Solo el administrador." });
  });
});
