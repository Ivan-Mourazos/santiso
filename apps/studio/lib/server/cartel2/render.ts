import { randomUUID } from "node:crypto";
import "server-only";
import type { Page } from "playwright";
import { COOKIE_SESION } from "@/lib/acceso/config";
import { medidasDe, type PeticionCartel } from "@/lib/cartel2/modelo";
import { erroresDeLectura, ErrorCapacidadCartel } from "@/lib/cartel2/lectura";
import { navegador } from "@/lib/server/chromium";

interface Motor {
  caliente?: { pagina: Page; origen: string; sesion?: string };
  cola: Promise<void>;
}

declare global {
  var santisoMotorCarteles: Motor | undefined;
}

// Las rutas de PNG y guardado pueden cargar módulos distintos dentro del mismo proceso.
const motor: Motor = (globalThis.santisoMotorCarteles ??= { cola: Promise.resolve() });

async function abrirPagina(origen: string, sesion?: string) {
  if (
    motor.caliente?.origen === origen &&
    motor.caliente.sesion === sesion &&
    !motor.caliente.pagina.isClosed()
  )
    return motor.caliente.pagina;
  await cerrarPagina();
  const contexto = await (
    await navegador()
  ).newContext({ deviceScaleFactor: 2, serviceWorkers: "block" });
  try {
    await contexto.route("**/*", (ruta) =>
      ruta.request().url().startsWith(`${origen}/`)
        ? ruta.continue()
        : ruta.abort("blockedbyclient"),
    );
    if (sesion)
      await contexto.addCookies([
        { name: COOKIE_SESION, value: sesion, url: origen, httpOnly: true, sameSite: "Lax" },
      ]);
    const pagina = await contexto.newPage();
    await pagina.goto(`${origen}/render/cartel`, { waitUntil: "domcontentloaded" });
    await pagina.waitForFunction(() => typeof window.__pintarCartel === "function", null, {
      timeout: 30000,
    });
    motor.caliente = { pagina, origen, sesion };
    return pagina;
  } catch (error) {
    await contexto.close();
    throw error;
  }
}

async function cerrarPagina() {
  const anterior = motor.caliente;
  motor.caliente = undefined;
  await anterior?.pagina.context().close();
}

export function renderizarCartel(
  origen: string,
  peticion: PeticionCartel,
  sesion?: string,
  signal?: AbortSignal,
): Promise<Buffer> {
  const tarea = motor.cola.then(async () => {
    signal?.throwIfAborted();
    const pagina = await abrirPagina(origen, sesion);
    try {
      const medidas = medidasDe(
        peticion.plantilla,
        "formato" in peticion ? peticion.formato : undefined,
      );
      await pagina.setViewportSize({ width: medidas.ancho, height: medidas.alto });
      const nonce = randomUUID();
      await pagina.evaluate(({ peticion, nonce }) => window.__pintarCartel?.(peticion, nonce), {
        peticion,
        nonce,
      });
      const listo = pagina.locator(`[data-listo="${nonce}"]`);
      const cartel = listo.locator("[data-cartel]");
      await cartel.waitFor({ timeout: 30000 });
      const fallos = await listo.getAttribute("data-fallos");
      if (fallos)
        console.warn("Cartel: fallo al decodificar recurso crítico", peticion.plantilla, fallos);
      signal?.throwIfAborted();
      if ((await cartel.evaluate(erroresDeLectura)).length) throw new ErrorCapacidadCartel();
      return await cartel.screenshot({ type: "png", animations: "disabled" });
    } catch (error) {
      if (!signal?.aborted && !(error instanceof ErrorCapacidadCartel)) await cerrarPagina();
      throw error;
    }
  });
  motor.cola = tarea.then(
    () => undefined,
    () => undefined,
  );
  return tarea;
}
