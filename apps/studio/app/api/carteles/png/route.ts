import { respuestaSinSesion } from "@/lib/server/acceso/sesion";
import { createHash } from "node:crypto";
import { CacheImagenes } from "@/lib/server/cache-imagenes";
import { cookies } from "next/headers";
import { COOKIE_SESION } from "@/lib/acceso/config";
import { leerPeticion } from "@/lib/cartel2/esquema";
import { ErrorCapacidadCartel } from "@/lib/cartel2/lectura";
import { renderizarCartel } from "@/lib/server/cartel2/render";

/**
 * Origen por el que el Chromium local abre `/render/cartel`: siempre el propio servidor en
 * 127.0.0.1. Con el Studio abierto desde el móvil (Tailscale) la petición llega con otro
 * nombre de máquina, y pintar el cartel dando la vuelta por la red sería más lento y frágil.
 * Nunca se toma de la cabecera Host: el Chromium llevaría la sesión a la máquina que dijese.
 * `next dev` y `next start` siempre ponen PORT.
 */
function origenLocal() {
  const puerto = process.env.PORT;
  if (!puerto || !/^\d+$/.test(puerto)) throw new Error("Falta PORT para abrir el render.");
  return `http://127.0.0.1:${puerto}`;
}

const cache = new CacheImagenes(64 * 1024 * 1024, 60000);

/** Exporta un cartel del motor nuevo a PNG. */
export async function POST(request: Request) {
  const sinSesion = await respuestaSinSesion();
  if (sinSesion) return sinSesion;
  const peticion = leerPeticion(await request.json().catch(() => null));
  if (!peticion) {
    return Response.json({ error: "Datos del cartel no válidos." }, { status: 400 });
  }
  try {
    // El Chromium que fotografía el cartel entra con la sesión de quien lo pide.
    const sesion = (await cookies()).get(COOKIE_SESION)?.value;
    const origen = origenLocal();
    const clave = createHash("sha256")
      .update(JSON.stringify([origen, sesion, peticion]))
      .digest("hex");
    let png = cache.leer(clave);
    if (!png) {
      png = await renderizarCartel(origen, peticion, sesion, request.signal);
      cache.guardar(clave, png);
    }
    return new Response(new Uint8Array(png), {
      headers: { "content-type": "image/png", "cache-control": "no-store" },
    });
  } catch (error) {
    if (request.signal.aborted) return new Response(null, { status: 499 });
    if (error instanceof ErrorCapacidadCartel) {
      return Response.json({ error: error.message }, { status: 422 });
    }
    console.error("renderizarCartel", error);
    return Response.json({ error: "No se pudo generar el PNG del cartel." }, { status: 500 });
  }
}
