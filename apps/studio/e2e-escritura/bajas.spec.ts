import { expect, test } from "@playwright/test";
import { createClient } from "@libsql/client";
import * as s from "@santiso/db/schema";
import { drizzle } from "drizzle-orm/libsql";
import { and, eq } from "drizzle-orm";
import { join } from "node:path";
import { DIR_ESCRITURA } from "./datos";
import { hoyLocal } from "../lib/jornada/semana";

test("lesión, convocatoria, asistencia justificada y alta", async ({ page }, testInfo) => {
  const cliente = createClient({ url: "file:" + join(DIR_ESCRITURA, "santiso.db") });
  const db = drizzle(cliente);
  const hoy = hoyLocal();
  const ocupados = new Set(
    (await db.select({ fecha: s.entrenamientos.fecha }).from(s.entrenamientos)).map((e) => e.fecha),
  );
  const dia = new Date();
  while (ocupados.has(hoyLocal(dia))) dia.setDate(dia.getDate() + 1);
  const fechaEntreno = hoyLocal(dia);
  const jugador = await db.select().from(s.jugadores).where(eq(s.jugadores.apodo, "Dous")).get();
  const partido = await db
    .select()
    .from(s.partidos)
    .where(eq(s.partidos.id, "convocatoria-e2e"))
    .get();
  const ficha = "/admin/jugador?id=" + jugador!.id;
  const convocatoria = "/admin/convocatoria?partido=convocatoria-e2e";
  try {
    await db
      .update(s.partidos)
      .set({ fecha: hoy + "T17:00" })
      .where(eq(s.partidos.id, partido!.id));
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(ficha);
    await page.getByRole("button", { name: "Poner baja" }).click();
    await page.getByLabel("Zona", { exact: true }).selectOption("rodilla");
    const prevista = new Date();
    prevista.setDate(prevista.getDate() + 14);
    await page.getByLabel("Vuelta prevista").fill(hoyLocal(prevista));
    await page.getByRole("button", { name: "Guardar baja" }).click();
    await expect(page.getByRole("button", { name: "Dar el alta" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Poner baja" })).toHaveCount(0);
    const cerrarAviso = page.getByRole("button", { name: "Cerrar aviso", exact: true });
    if (await cerrarAviso.isVisible()) await cerrarAviso.click();
    await page.getByRole("region", { name: "Bajas", exact: true }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath("ficha-390.png") });
    await page.goto("/admin/jugadores");
    await expect(page.getByRole("heading", { name: "Bajas actuales" })).toBeVisible();
    const actuales = page.getByRole("region", { name: "Bajas actuales" });
    await expect(actuales.getByRole("link", { name: /Dous/ })).toHaveAttribute(
      "href",
      ficha + "&origen=equipo",
    );
    await page.screenshot({ path: testInfo.outputPath("jugadores-390.png") });
    await page.goto(convocatoria);
    await expect(
      page
        .getByRole("list", { name: "No disponibles" })
        .getByRole("button", { name: /Convocar: Dous/ }),
    ).toContainText("Lesión · Rodilla");
    await page.getByRole("list", { name: "No disponibles" }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath("convocatoria-390.png") });
    await page.goto("/admin/adestramentos");
    await page.getByRole("button", { name: "Otro día" }).click();
    await page.getByLabel("Fecha", { exact: true }).fill(fechaEntreno);
    const fila = page.getByRole("group", { name: "Dous", exact: true });
    await expect(fila.getByRole("button", { name: "F · Falta" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await fila.getByRole("button", { name: /Dous/ }).click();
    await expect(fila.getByLabel("Motivo (opcional)")).toHaveValue("Lesión · Rodilla");
    await fila.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath("entrenamientos-390.png") });
    await page.getByRole("button", { name: "Guardar", exact: true }).click();
    await expect
      .poll(
        async () =>
          await db
            .select({
              estado: s.asistencias.estado,
              justificado: s.asistencias.justificado,
              multaId: s.asistencias.multaId,
            })
            .from(s.asistencias)
            .innerJoin(s.entrenamientos, eq(s.entrenamientos.id, s.asistencias.entrenamientoId))
            .where(
              and(
                eq(s.asistencias.jugadorId, jugador!.id),
                eq(s.entrenamientos.fecha, fechaEntreno),
              ),
            )
            .get(),
      )
      .toEqual({ estado: "ausente", justificado: true, multaId: null });
    await page.goto(ficha);
    await page.getByRole("button", { name: "Dar el alta" }).click();
    await expect(page.getByRole("button", { name: "Dar el alta" })).toHaveCount(0);
    await page.goto(convocatoria);
    await expect(
      page
        .getByRole("list", { name: "Plantilla Senior" })
        .getByRole("button", { name: /Convocar: Dous/ }),
    ).toBeVisible();
  } finally {
    await db
      .update(s.partidos)
      .set({ fecha: partido!.fecha })
      .where(eq(s.partidos.id, partido!.id));
    await db.delete(s.bajas).where(eq(s.bajas.jugadorId, jugador!.id));
    await db
      .delete(s.entrenamientos)
      .where(
        and(eq(s.entrenamientos.fecha, fechaEntreno), eq(s.entrenamientos.categoria, "Senior")),
      );
    cliente.close();
  }
});
