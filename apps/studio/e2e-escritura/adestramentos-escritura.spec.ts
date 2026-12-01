import path from "node:path";
import { createClient } from "@libsql/client";
import { expect, test } from "@playwright/test";
import * as schema from "@santiso/db/schema";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { DIR_ESCRITURA } from "./datos";

test.use({
  viewport: { width: 360, height: 800 },
  permissions: ["clipboard-read", "clipboard-write"],
});

test("pasar lista, fuera de lista, conflicto, cuadrante y multas automáticas", async ({
  page,
  context,
}, testInfo) => {
  test.setTimeout(150_000);

  const cliente = createClient({ url: `file:${path.join(DIR_ESCRITURA, "santiso.db")}` });
  const db = drizzle(cliente, { schema });

  const [temporadaActiva] = await db
    .select()
    .from(schema.temporadas)
    .where(eq(schema.temporadas.activa, true));
  const [mister] = await db
    .select()
    .from(schema.staff)
    .where(eq(schema.staff.nombre, "Manuel Adestrador Ficticio"));
  const inscripcionesJugadores = await db
    .select()
    .from(schema.jugadoresTemporada)
    .where(
      and(
        eq(schema.jugadoresTemporada.temporadaId, temporadaActiva!.id),
        eq(schema.jugadoresTemporada.categoria, "Senior"),
      ),
    )
    .orderBy(schema.jugadoresTemporada.dorsal);

  // Asigna líneas distintas (DEL dorsal 1, POR dorsal 2, DEF dorsal 3) para verificar orden línea+dorsal,
  // e inscribe temporalmente un técnico en Senior para verificar el bloque aparte ×2.
  const posicionesPrueba = ["DC", "POR", "DFC"] as const;
  for (const [i, insc] of inscripcionesJugadores.entries()) {
    await db
      .update(schema.jugadoresTemporada)
      .set({ posicion: posicionesPrueba[i] ?? null })
      .where(eq(schema.jugadoresTemporada.id, insc.id));
  }
  const [papelTecnico] = await db
    .insert(schema.staffTemporada)
    .values({
      temporadaId: temporadaActiva!.id,
      staffId: mister!.id,
      tipo: "tecnico",
      categoria: "Senior",
      cargo: "Entrenador",
      orden: 0,
    })
    .returning();

  const sinDesbordamiento = async () => {
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  };
  const captar = async (estado: string) => {
    if (!process.env.VESTUARIO_CAPTURAS) return;
    const cerrarAviso = page.getByRole("button", { name: "Cerrar aviso", exact: true });
    if (await cerrarAviso.isVisible()) await cerrarAviso.click();
    for (const [width, height] of [
      [360, 800],
      [1280, 720],
    ] as const) {
      await page.setViewportSize({ width, height });
      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
        await sinDesbordamiento();
        await page.screenshot({
          path: path.join(
            process.env.VESTUARIO_CAPTURAS,
            `${estado}-${width}x${height}-${colorScheme === "light" ? "claro" : "oscuro"}.png`,
          ),
          animations: "disabled",
        });
      }
    }
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    await page.setViewportSize({ width: 360, height: 800 });
  };

  try {
    await page.goto("/admin/adestramentos?categoria=Veteranos");
    await expect(page).toHaveURL(/\/admin\/adestramentos$/);
    await expect(page.getByRole("group", { name: "Categoría deportiva" })).toHaveCount(0);

    // 1. Entrada: «Pasar lista de hoy» principal y «Otro día» secundaria.
    await expect(page.getByRole("button", { name: "Pasar lista de hoy" })).toBeVisible();
    await page.getByRole("button", { name: "Pasar lista de hoy" }).click();
    await expect(page.getByRole("form", { name: "Pasar lista" })).toBeVisible();
    await captar("01-lista-nueva");
    await page.getByRole("button", { name: "Cancelar", exact: true }).click();
    const botonOtroDia = page.getByRole("button", { name: "Otro día" });
    await expect(botonOtroDia).toBeVisible();
    await botonOtroDia.click();
    await expect(page).toHaveURL(/modo=otro/);

    const barra = page.getByRole("region", { name: "Resumen y guardado" });
    await expect(barra).toContainText("4 P · 0 T · 0 F");
    await expect(barra).toContainText("Sin multas nuevas");

    // 2. Orden por línea y dorsal (POR Dous #2, DEF Tres #3, DEL Uno #1) y bloque Técnicos ×2 aparte.
    const bloqueJugadores = page.getByRole("region", { name: "Jugadores" });
    const gruposJugadores = bloqueJugadores.locator(":scope > div > [role='group']");
    await expect(gruposJugadores).toHaveCount(3);
    await expect(gruposJugadores.nth(0)).toHaveAccessibleName("Dous");
    await expect(gruposJugadores.nth(1)).toHaveAccessibleName("Tres Aliñación Ficticio");
    await expect(gruposJugadores.nth(2)).toHaveAccessibleName("Uno Aliñación Ficticio");

    const bloqueTecnicos = page.getByRole("region", { name: "Técnicos" });
    await expect(bloqueTecnicos).toContainText("×2");
    await expect(bloqueTecnicos).toContainText("Manuel Adestrador Ficticio");

    // Fecha editable, hora y nota plegada.
    await page.getByLabel("Fecha", { exact: true }).fill("2026-11-04");
    await page.getByLabel("Hora", { exact: true }).fill("20:30");

    // Todos empiezan presentes; botones P | T | F de al menos 44 px.
    const persona = page.getByRole("group", { name: "Uno Aliñación Ficticio", exact: true });
    const presente = persona.getByRole("button", { name: "P · Presente" });
    const tarde = persona.getByRole("button", { name: "T · Tarde" });
    const falta = persona.getByRole("button", { name: "F · Falta" });
    for (const btn of [presente, tarde, falta]) {
      const box = (await btn.boundingBox())!;
      expect(Math.round(box.width)).toBeGreaterThanOrEqual(44);
      expect(Math.round(box.height)).toBeGreaterThanOrEqual(44);
    }
    await expect(presente).toHaveAttribute("aria-pressed", "true");
    await expect(tarde).toHaveAttribute("aria-pressed", "false");
    await expect(falta).toHaveAttribute("aria-pressed", "false");
    const fondoPresente = await presente.evaluate((e) => getComputedStyle(e).backgroundColor);
    expect(await tarde.evaluate((e) => getComputedStyle(e).backgroundColor)).not.toBe(
      fondoPresente,
    );

    // Al marcar T o F: subfila «Sin justificar · importe» frente a «Justificada» y motivo persistente.
    await tarde.click();
    await expect(presente).toHaveAttribute("aria-pressed", "false");
    await expect(tarde).toHaveAttribute("aria-pressed", "true");
    await expect(persona.getByRole("button", { name: "Sin justificar · 0,50 €" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const motivoUno = persona.getByLabel("Motivo (opcional)");
    await motivoUno.fill("Tráfico de prueba");

    // Alternar entre T y F NO borra el motivo.
    await falta.click();
    await expect(motivoUno).toHaveValue("Tráfico de prueba");
    await expect(persona.getByRole("button", { name: "Sin justificar · 1,00 €" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await tarde.click();
    await expect(motivoUno).toHaveValue("Tráfico de prueba");

    // Técnico ×2 muestra el doble de importe (1,00 € por tarde) y luego pasa a «Fuera de lista».
    const filaTecnico = page.getByRole("group", {
      name: "Manuel Adestrador Ficticio",
      exact: true,
    });
    await filaTecnico.getByRole("button", { name: "T · Tarde" }).click();
    await expect(
      filaTecnico.getByRole("button", { name: "Sin justificar · 1,00 €" }),
    ).toBeVisible();
    await expect(barra).toContainText("2 nuevas · 1,50 €");
    await filaTecnico.getByRole("button", { name: "Fuera de lista" }).click();
    await expect(page.getByRole("region", { name: "Fuera de lista" })).toContainText(
      "Manuel Adestrador Ficticio",
    );
    await expect(barra).toContainText("2 P · 1 T · 0 F");
    await expect(barra).toContainText("1 nueva · 0,50 €");

    // Dous: falta justificada. Comprueba además que el último campo y Guardar no se tapan.
    const dous = page.getByRole("group", { name: "Dous", exact: true });
    await dous.getByRole("button", { name: "F · Falta" }).click();
    await dous.getByRole("button", { name: "Justificada" }).click();
    await dous.getByLabel("Motivo (opcional)").fill("Trabajo");
    await expect(motivoUno).toHaveCount(0);
    await persona.getByRole("button", { name: "Uno Aliñación Ficticio" }).click();
    await expect(motivoUno).toHaveValue("Tráfico de prueba");
    await captar("02-incidencias");

    const guardar = barra.getByRole("button", { name: "Guardar", exact: true });
    await motivoUno.scrollIntoViewIfNeeded();
    await expect(motivoUno).toBeInViewport();
    await expect(guardar).toBeInViewport();
    for (const control of [motivoUno, guardar]) {
      expect(
        await control.evaluate((e) => {
          const r = e.getBoundingClientRect();
          return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        }),
      ).toBe(true);
    }
    await sinDesbordamiento();
    await page.screenshot({ path: testInfo.outputPath("estados-360.png") });

    // useUnsavedChanges protege Cancelar cuando hay cambios sin guardar.
    page.once("dialog", (d) => void d.dismiss());
    await page.getByRole("button", { name: "Cancelar", exact: true }).click();
    await expect(page).toHaveURL(/modo=otro/);
    await expect(motivoUno).toHaveValue("Tráfico de prueba");
    const atras = page.waitForEvent("dialog");
    await page.evaluate(() => history.back());
    await (await atras).dismiss();
    await expect(page).toHaveURL(/modo=otro/);
    await expect(motivoUno).toHaveValue("Tráfico de prueba");

    // Guardar en un toque; el aviso final enlaza a «Ver multas».
    await guardar.click();
    await expect(page).toHaveURL(/entreno=/);
    const toastGuardado = page.getByRole("status").filter({ hasText: "Asistencia guardada" });
    await expect(toastGuardado).toBeVisible();
    await expect(page.getByRole("button", { name: "Ver multas" })).toBeVisible();
    await page.getByRole("button", { name: "Cerrar aviso", exact: true }).click();

    await page.getByRole("link", { name: "Volver a entrenos" }).click();
    await expect(page).toHaveURL(/\/admin\/adestramentos$/);

    // Repara un vínculo ausente desde el editor, sin recargar ni perder el borrador.
    const claveVinculos = eq(schema.ajustes.id, "vestuario.conceptos_asistencia");
    const [ajuste] = await db.select().from(schema.ajustes).where(claveVinculos);
    await db
      .update(schema.ajustes)
      .set({ valor: { ...(ajuste!.valor as object), faltaId: null } })
      .where(claveVinculos);
    await page.goto("/admin/adestramentos");

    // Segundo entreno (el de hoy): sin multas → listado muestra «—» en lugar de 0,00 €,
    // y la entrada cambia a «Abrir lista de hoy».
    await page.getByRole("button", { name: "Pasar lista de hoy" }).click();
    await expect(page).toHaveURL(/modo=crear/);
    await page.getByLabel("Hora", { exact: true }).fill("19:30");
    await page.getByRole("button", { name: "Vincular norma", exact: true }).click();
    const vincular = page.getByRole("dialog", { name: "Vincular norma de asistencia" });
    await vincular
      .getByRole("group", { name: "Falta sin justificar" })
      .getByRole("radio", { name: /Non asistencia/ })
      .check();
    await vincular.getByRole("button", { name: "Guardar vínculo" }).click();
    await expect(vincular).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Vincular norma", exact: true })).toHaveCount(0);
    await expect(page.getByLabel("Hora", { exact: true })).toHaveValue("19:30");
    await barra.getByRole("button", { name: "Guardar", exact: true }).click();
    await expect(page.getByRole("region", { name: "Detalle del entrenamiento" })).toBeVisible();
    await page.getByRole("button", { name: "Cerrar aviso", exact: true }).click();
    await page.getByRole("link", { name: "Volver a entrenos" }).click();

    await expect(page.getByRole("button", { name: "Abrir lista de hoy" })).toBeVisible();
    const listaEntrenos = page.getByRole("list", { name: "Entrenamientos" });
    await expect(listaEntrenos).toContainText("mié 4/11/2026");
    await expect(listaEntrenos).not.toContainText("0,00 €");
    await expect(listaEntrenos).toContainText("—");
    await sinDesbordamiento();

    // Reabrir entreno histórico (4/11): solo las 3 marcas de aquel día + «Añadir persona que faltaba (1)».
    await listaEntrenos.getByRole("button", { name: /mié,? 4/ }).click();
    const detalle = page.getByRole("region", { name: "Detalle del entrenamiento" });
    await expect(detalle).toContainText("Pendiente");
    await expect(
      detalle.getByRole("heading", { name: "mié 4/11/2026 · Senior", exact: true }),
    ).toBeVisible();
    await expect(detalle).toContainText("0,50 €");

    await detalle.getByRole("button", { name: "Editar lista" }).click();
    await expect(page).toHaveURL(/modo=editar/);
    await expect(page.getByRole("region", { name: "Técnicos" })).toHaveCount(0);
    await expect(page.locator("summary", { hasText: /Añadir persona que faltaba/ })).toContainText(
      "Añadir persona que faltaba (1)",
    );
    await dous.getByRole("button", { name: "Dous", exact: true }).click();
    await captar("03-edicion-historica");

    // Conflicto entre dos móviles: otra pestaña guarda una nota mientras esta tiene cambios locales.
    const otraPestana = await context.newPage();
    await otraPestana.goto(page.url());
    await otraPestana.locator("summary", { hasText: /^Nota/ }).click();
    await otraPestana.getByLabel("Nota del entrenamiento").fill("Nota desde otro móvil");
    await otraPestana.getByLabel("Fecha", { exact: true }).fill("2026-11-05");
    await otraPestana
      .getByRole("region", { name: "Resumen y guardado" })
      .getByRole("button", { name: "Guardar", exact: true })
      .click();
    await expect(
      otraPestana.getByRole("region", { name: "Detalle del entrenamiento" }),
    ).toBeVisible();
    await otraPestana.close();

    await page.locator("summary", { hasText: /^Nota/ }).click();
    await page.getByLabel("Nota del entrenamiento").fill("Nota editada de prueba");
    await barra.getByRole("button", { name: "Guardar", exact: true }).click();
    const panelConflicto = page.getByRole("alert", { name: "Conflicto de versión" });
    await expect(panelConflicto).toBeVisible();
    await expect(panelConflicto).toContainText("Nota desde otro móvil");
    await expect(panelConflicto).toContainText("Nota editada de prueba");
    await expect(panelConflicto).toContainText("2026-11-05");
    await expect(page.getByLabel("Fecha", { exact: true })).toHaveValue("2026-11-04");
    await expect(page.getByLabel("Nota del entrenamiento")).toHaveValue("Nota editada de prueba");
    await panelConflicto.getByRole("button", { name: "Guardar mi borrador" }).click();

    await expect(detalle).toContainText("Nota editada de prueba");
    await expect(detalle).toContainText("Pendiente");
    await detalle.getByRole("button", { name: "Copiar", exact: true }).click();
    await expect(detalle.getByRole("status")).toHaveText("Copiado.");
    const whatsapp = await page.evaluate(() => navigator.clipboard.readText());
    expect(whatsapp).toContain("Entrenamiento mié 4/11 · Senior");
    expect(whatsapp).toContain("Uno Aliñación Ficticio");
    expect(whatsapp).not.toContain("€");
    await sinDesbordamiento();

    // Cuadrante: carril de píldoras (sin select nativos), columna pegajosa, motivos y enlace a ficha.
    await page.getByRole("tab", { name: "Asistencia", exact: true }).click();
    await expect(page).toHaveURL(/vista=asistencia/);
    await expect(page.locator("select")).toHaveCount(0);
    await expect(
      page.getByRole("group", { name: "Periodo" }).getByRole("button", { name: "Temporada" }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(
      page.getByRole("group", { name: "Orden" }).getByRole("button", { name: "Asistencia" }),
    ).toHaveAttribute("aria-pressed", "true");

    const tabla = page.getByRole("table", { name: "Cuadrante de asistencia" });
    await expect(tabla).toBeVisible();
    await expect(tabla).toContainText("4/11");
    await sinDesbordamiento();
    await captar("04-cuadrante");

    await page.getByRole("button", { name: "Copiar tabla" }).click();
    const tsv = await page.evaluate(() => navigator.clipboard.readText());
    expect(tsv).toContain("Persona\t");
    expect(tsv).toContain("4/11");
    expect(tsv).toContain("100%");

    // El técnico estuvo «Fuera de lista» el 4/11 y presente hoy → su asistencia es 100%, no 50%.
    await expect(tabla.locator("tr", { hasText: "Manuel Adestrador Ficticio" })).toContainText(
      "100%",
    );

    await tabla.getByRole("button", { name: "Motivos de Uno Aliñación Ficticio" }).click();
    await expect(tabla).toContainText("Tráfico de prueba");
    await tabla.getByRole("button", { name: "Motivos de Uno Aliñación Ficticio" }).click();

    const nombreFijo = tabla.getByRole("link", { name: "Uno Aliñación Ficticio", exact: true });
    const xAntes = (await nombreFijo.boundingBox())!.x;
    const desplazable = page.getByRole("region", { name: "Cuadrante desplazable" });
    await desplazable.evaluate((e) => {
      e.scrollLeft = e.scrollWidth;
    });
    if ((await desplazable.evaluate((e) => e.scrollWidth - e.clientWidth)) > 1) {
      expect(await desplazable.evaluate((e) => e.scrollLeft)).toBeGreaterThan(0);
    }
    expect((await nombreFijo.boundingBox())!.x).toBeCloseTo(xAntes, 0);
    await desplazable.evaluate((e) => {
      e.scrollLeft = 0;
    });

    // El enlace del cuadrante abre la ficha del jugador.
    await nombreFijo.click();
    await expect(page).toHaveURL(/\/admin\/jugador\?id=/);
    await page.goBack();
    await expect(tabla).toBeVisible();

    await page.setViewportSize({ width: 1280, height: 720 });
    await sinDesbordamiento();
    await page.getByRole("tab", { name: "Entrenos", exact: true }).click();
    await sinDesbordamiento();

    // Multas: cobrar, verificar «1 cobrada a revisar» al editar y después limpiar multa para el resto de specs.
    await page.goto("/admin/multas");
    const abrirMultas = () =>
      page
        .getByRole("list", { name: "Multas por persona" })
        .getByRole("button", { name: /Uno Aliñación Ficticio/ })
        .click();
    await abrirMultas();
    const multa = page
      .getByRole("list", { name: "Multas de Uno Aliñación Ficticio" })
      .getByRole("listitem");
    await expect(multa).toContainText("Chegar tarde (inxustificado)");
    await expect(multa).toContainText("0,50 €");
    await multa.getByRole("button", { name: /^Cobrar \d/ }).click();
    await expect(multa).toHaveCount(0);

    await page.goto("/admin/adestramentos");
    await page
      .getByRole("list", { name: "Entrenamientos" })
      .getByRole("button", { name: /mié,? 4/ })
      .click();
    await expect(detalle).toContainText("Pagada");

    // Previa «1 cobrada a revisar» si se intenta pasar a Presente una multa ya pagada.
    await detalle.getByRole("button", { name: "Editar lista" }).click();
    await persona.getByRole("button", { name: "P · Presente" }).click();
    await expect(barra).toContainText("1 cobrada a revisar");
    page.once("dialog", (d) => void d.accept());
    await page.getByRole("button", { name: "Cancelar", exact: true }).click();
    await expect(detalle).toBeVisible();

    // Copia manual cuando el navegador no ofrece portapapeles.
    await page.evaluate(() =>
      Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true }),
    );
    await detalle.getByRole("button", { name: "Copiar", exact: true }).click();
    await expect(detalle.getByLabel("Texto para copiar")).toBeFocused();
    expect(
      await detalle
        .getByLabel("Texto para copiar")
        .evaluate((e: HTMLTextAreaElement) => e.selectionEnd - e.selectionStart),
    ).toBeGreaterThan(0);

    await page.goto("/admin/multas");
    await page.getByRole("button", { name: "Todas", exact: true }).click();
    await abrirMultas();
    await multa.getByRole("button", { name: /^Ver la multa/ }).click();
    const hojaMulta = page.getByRole("dialog", { name: "Uno Aliñación Ficticio" });
    await hojaMulta.getByRole("button", { name: "Volver a pendiente" }).click();
    await page
      .getByRole("dialog", { name: "Volver a pendiente" })
      .getByRole("button", { name: "Confirmar", exact: true })
      .click();
    await hojaMulta.getByRole("button", { name: "Quitar multa" }).click();
    await page
      .getByRole("dialog", { name: "Confirmar acción" })
      .getByRole("button", { name: "Confirmar", exact: true })
      .click();
    await expect(page.getByText("Multa quitada", { exact: true })).toBeVisible();

    await page.goto("/admin/adestramentos");
    await page
      .getByRole("list", { name: "Entrenamientos" })
      .getByRole("button", { name: /mié,? 4/ })
      .click();
    await expect(detalle).toContainText("Quitada en Multas");
    await expect(detalle).not.toContainText("0,50 €");
  } finally {
    for (const insc of inscripcionesJugadores) {
      await db
        .update(schema.jugadoresTemporada)
        .set({ posicion: insc.posicion })
        .where(eq(schema.jugadoresTemporada.id, insc.id));
    }
    if (papelTecnico) {
      await db.delete(schema.staffTemporada).where(eq(schema.staffTemporada.id, papelTecnico.id));
    }
    cliente.close();
  }
});
