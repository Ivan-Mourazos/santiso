import path from "node:path";
import { createClient } from "@libsql/client";
import { expect, test, type Page } from "@playwright/test";
import * as schema from "@santiso/db/schema";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { DIR_ESCRITURA } from "./datos";

const senior = "l4-senior";
const veteranos = "l4-veteranos";
const jornada = (numero: number) => `l4-j${numero}`;
const urlPartidos = `/admin/partidos?categoria=Senior&competicion=${senior}&j=2`;
const propio = "l4-club";
const rival = "l4-rival";
const otros = ["l4-norte", "l4-sur", "l4-este", "l4-oeste"];
const equipos = [propio, rival, ...otros, "l4-club-vet", "l4-rival-vet"];
const fecha = (dia: number, hora = "17:00") => `2101-07-${String(dia).padStart(2, "0")}T${hora}`;
const jugado = { estado: "finalizado" as const, golesLocal: 2, golesVisitante: 1 };

const cliente = () =>
  createClient({
    url: `file:${path.join(DIR_ESCRITURA, "santiso.db").replaceAll("\\", "/")}`,
    timeout: 5000,
  });

test.use({ timezoneId: "Europe/Madrid", contextOptions: { reducedMotion: "reduce" } });

test.beforeAll(async () => {
  const conexion = cliente();
  const db = drizzle(conexion);
  try {
    const [activa] = await db
      .select()
      .from(schema.temporadas)
      .where(eq(schema.temporadas.activa, true));
    await db.insert(schema.equipos).values(
      equipos.map((id, i): typeof schema.equipos.$inferInsert => ({
        id,
        nombre: [
          "U.D. Santiso F.C.",
          "C.D. Arzúa",
          "S.D. Norte",
          "C.D. Sur",
          "S.D. Este",
          "C.D. Oeste",
          "U.D. Santiso Veteranos",
          "S.D. Boimorto",
        ][i]!,
        clave: id,
        categoria: i < 6 ? "Senior" : "Veteranos",
        esPropio: i === 0 || i === 6,
      })),
    );
    await db.insert(schema.competiciones).values([
      { id: senior, categoria: "Senior", temporadaId: activa!.id, nombre: "Liga Senior Ficticia" },
      {
        id: veteranos,
        categoria: "Veteranos",
        temporadaId: activa!.id,
        nombre: "Liga Veteranos Ficticia",
      },
    ]);
    await db
      .insert(schema.competicionEquipos)
      .values(
        equipos.map((equipoId, i) => ({ equipoId, competicionId: i < 6 ? senior : veteranos })),
      );
    await db.insert(schema.jornadas).values([
      ...[1, 2, 3, 4, 5, 6].map((numero) => ({
        id: jornada(numero),
        competicionId: senior,
        numero,
        ...(numero === 3 ? { fechaInicio: "2101-07-11", fechaFin: "2101-07-17" } : {}),
      })),
      { id: "l4-j-vet", competicionId: veteranos, numero: 1 },
      { id: "l4-j-vet-2", competicionId: veteranos, numero: 2 },
    ]);
    await db.insert(schema.jornadaDescansos).values({ jornadaId: jornada(3), equipoId: propio });
    await db.insert(schema.partidos).values([
      {
        id: "l4-libreta-antigua",
        jornadaId: jornada(5),
        equipoLocalId: propio,
        equipoVisitanteId: rival,
        fecha: fecha(2),
        estado: "en_juego",
      },
      {
        id: "l4-aplazado",
        jornadaId: jornada(6),
        equipoLocalId: propio,
        equipoVisitanteId: rival,
        fecha: fecha(3),
        estado: "aplazado",
      },
      {
        id: "l4-entre-semana",
        jornadaId: jornada(1),
        equipoLocalId: rival,
        equipoVisitanteId: propio,
        fecha: fecha(6),
        ...jugado,
      },
      {
        id: "l4-domingo",
        jornadaId: jornada(2),
        equipoLocalId: propio,
        equipoVisitanteId: rival,
        fecha: fecha(10),
      },
      {
        id: "l4-sabado",
        jornadaId: jornada(2),
        equipoLocalId: otros[0]!,
        equipoVisitanteId: otros[1]!,
        fecha: fecha(9),
        ...jugado,
      },
      {
        id: "l4-domingo-rival",
        jornadaId: jornada(2),
        equipoLocalId: otros[2]!,
        equipoVisitanteId: otros[3]!,
        fecha: fecha(10, "16:00"),
      },
      {
        id: "l4-proximo",
        jornadaId: jornada(4),
        equipoLocalId: rival,
        equipoVisitanteId: propio,
        fecha: fecha(24),
      },
      {
        id: "l4-vet",
        jornadaId: "l4-j-vet",
        equipoLocalId: "l4-club-vet",
        equipoVisitanteId: "l4-rival-vet",
        fecha: fecha(10, "11:30"),
      },
      {
        id: "l4-vet-proximo",
        jornadaId: "l4-j-vet-2",
        equipoLocalId: "l4-club-vet",
        equipoVisitanteId: "l4-rival-vet",
        fecha: fecha(24, "11:30"),
      },
    ]);
    await db.insert(schema.ligaEventos).values({
      partidoId: "l4-domingo",
      equipoId: rival,
      tipo: "amarilla",
      persona: "Víctor Vidal",
      personaClave: "victor vidal",
    });
  } finally {
    conexion.close();
  }
});

test.afterAll(async () => {
  const conexion = cliente();
  try {
    await conexion.execute("PRAGMA foreign_keys=ON");
    const db = drizzle(conexion);
    await db
      .delete(schema.competiciones)
      .where(inArray(schema.competiciones.id, [senior, veteranos]));
    await db.delete(schema.equipos).where(inArray(schema.equipos.id, equipos));
  } finally {
    conexion.close();
  }
});

async function irInicio(page: Page, dia: number, hora = "12:00") {
  await page.clock.setFixedTime(new Date(`${fecha(dia, hora)}+02:00`));
  await page.goto("/admin/inicio");
  await expect(page.locator("[data-partido-inicio]").first()).toBeVisible();
}

test("Inicio ordena los equipos, prioriza el próximo y anuncia descanso y marcador pendiente", async ({
  page,
}) => {
  await irInicio(page, 22);
  const tarjetas = page.locator("[data-partido-inicio]");
  await expect(tarjetas.nth(0)).toContainText("Senior");
  await expect(tarjetas.nth(1)).toContainText("Veteranos");
  await expect(tarjetas.nth(0).locator("[data-abrir-partido]")).toHaveAttribute(
    "href",
    /categoria=Senior&competicion=l4-senior&j=4&partido=l4-proximo/,
  );
  await expect(tarjetas.nth(1).locator("[data-abrir-partido]")).toHaveAttribute(
    "href",
    /categoria=Veteranos&competicion=l4-veteranos&j=2&partido=l4-vet-proximo/,
  );
  await irInicio(page, 7);
  await expect(tarjetas.nth(0).locator("[data-abrir-partido]")).toHaveAttribute(
    "href",
    `${urlPartidos}&partido=l4-domingo`,
  );
  // Cada ficha lleva su último resultado en una línea; el del Senior es el de entre semana.
  const ultimoSenior = page.locator("[data-destacada] [data-secundario-inicio]");
  await expect(ultimoSenior).toHaveAttribute("href", /partido=l4-entre-semana/);
  await expect(ultimoSenior).toContainText("2–1");
  // Como mucho una tarea (la del Senior), con su aviso de una línea encima.
  const tareas = await page.locator("[data-accion-principal]").count();
  expect(tareas).toBeLessThanOrEqual(1);
  await expect(page.locator("[data-aviso-tarea]")).toHaveCount(tareas);

  await irInicio(page, 10, "16:00");
  await expect(page.getByRole("link", { name: /Abrir libreta/ })).toHaveAttribute(
    "href",
    /partido=l4-domingo/,
  );
  await irInicio(page, 10, "19:00");
  await expect(tarjetas.nth(0)).toContainText("Pendiente de resultado");
  await expect(tarjetas.nth(0)).not.toContainText("Final");

  await irInicio(page, 13);
  await expect(page.locator("[data-descanso-inicio]")).toContainText("Descanso esta semana");
  await expect(tarjetas.nth(0).locator("[data-abrir-partido]")).toHaveAttribute(
    "href",
    /j=4&partido=l4-proximo/,
  );
});

test("Partidos agrupa fechas, salta de jornada y recupera fila y foco al volver", async ({
  page,
}) => {
  await page.goto(`${urlPartidos}&partido=l4-domingo`);
  const filas = page.locator("button[data-id-partido]");
  await expect(filas).toHaveCount(3);
  expect(
    await filas.evaluateAll((els) => els.map((el) => el.getAttribute("data-id-partido"))),
  ).toEqual(["l4-domingo", "l4-sabado", "l4-domingo-rival"]);
  const dias = page.getByRole("heading", { name: /sábado|domingo/i });
  await expect(dias).toHaveText([/sábado/i, /domingo/i]);
  const fila = filas.first();
  const detalle = page.locator("[data-detalle-partido=l4-domingo]");
  await expect(detalle.getByRole("region", { name: "Tarjetas" })).toContainText("—");
  await expect(fila).toBeFocused();
  await page.reload();
  await expect(detalle).toBeVisible();
  await expect(fila).toBeFocused();

  const rival = detalle.getByRole("button", { name: "Ficha de C.D. Arzúa" });
  await rival.click();
  const ficha = page.getByRole("dialog", { name: "C.D. Arzúa" });
  await expect(ficha.getByRole("region", { name: "Tarjetas" })).toBeVisible();
  await ficha.getByRole("button", { name: "Cerrar ficha" }).click();
  await expect(rival).toBeFocused();
  await rival.click();
  await ficha.getByRole("link", { name: "Ver la ficha completa" }).click();
  await expect(page).toHaveURL(/\/admin\/equipo\?/);
  await page.goBack();
  await expect(page).toHaveURL(/partido=l4-domingo/);
  await expect(detalle).toBeVisible();
  await expect(fila).toBeFocused();

  await page.goto("/admin/partidos?partido=l4-domingo");
  await expect(detalle).toBeVisible();
  await expect(page).toHaveURL((url) =>
    new URL(urlPartidos, url).searchParams
      .entries()
      .every(([k, v]) => url.searchParams.get(k) === v),
  );
  const jornadaActual = page
    .getByRole("navigation", { name: "Jornada" })
    .getByRole("button", { name: "Jornada 2" });
  await jornadaActual.click();
  await page
    .getByRole("dialog", { name: "Saltar a jornada" })
    .getByRole("button", { name: /^Jornada 4/ })
    .click();
  await expect(page).toHaveURL(
    (url) => url.searchParams.get("j") === "4" && !url.searchParams.has("partido"),
  );
  await expect(page.locator("button[data-id-partido=l4-proximo]")).toBeVisible();
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`capturas del lote 4 en tema ${colorScheme}`, async ({ page }) => {
    const carpeta = process.env.STUDIO_CAPTURAS_L4;
    test.skip(!carpeta, "Solo se ejecuta al pedir capturas de revisión");
    test.setTimeout(60_000);
    await page.emulateMedia({ colorScheme });
    for (const [width, height] of [
      [360, 800],
      [1280, 720],
    ] as const) {
      await page.setViewportSize({ width, height });
      const captura = (nombre: string) =>
        page.screenshot({
          path: path.join(
            carpeta!,
            `${nombre}-${width}x${height}-${colorScheme === "light" ? "claro" : "oscuro"}.png`,
          ),
          animations: "disabled",
        });

      await irInicio(page, 22);
      await expect(page.locator("[data-partido-inicio]").nth(1)).toContainText("Veteranos");
      await captura("inicio");
      await irInicio(page, 7);
      await expect(page.locator("[data-secundario-inicio]")).toBeVisible();
      await captura("inicio-semana-doble");
      await page.goto(`${urlPartidos}&partido=l4-domingo`);
      await expect(page.locator("[data-detalle-partido=l4-domingo]")).toBeVisible();
      await captura("partidos-fila-abierta");
      await page.getByRole("button", { name: "Jornada 2", exact: true }).click();
      await expect(page.getByRole("dialog", { name: "Saltar a jornada" })).toBeVisible();
      await captura("selector-de-jornada");
      if (width === 360) {
        await page.goto(`/admin/clasificacion?categoria=Senior&competicion=${senior}`);
        const tabla = page.getByRole("table", { name: /Liga Senior Ficticia/ });
        const pj = tabla.getByRole("columnheader", { name: "Partidos jugados" });
        await expect(pj).toBeVisible();
        await expect
          .poll(() =>
            pj.evaluate((el) => {
              const caja = el.getBoundingClientRect();
              return (
                caja.right <=
                Math.min(
                  document.documentElement.clientWidth,
                  el.closest("table")!.parentElement!.getBoundingClientRect().right,
                )
              );
            }),
          )
          .toBe(true);
        await captura("clasificacion-pj");
      }
    }
  });
}
