import "server-only";

import { obtenerDb } from "@/lib/server/db";
import { PausaFederacion, PresupuestoAgotado, reservarPeticion } from "./cuota";
import { guardarCorte } from "./salud";
import { esEscudoCdnRfgf } from "@/lib/rfgf/jornada";

/** Lo que la sincronización necesita de la web de la federación. En las pruebas se sustituye. */
export interface DescargadorRfgf {
  html(url: string): Promise<string>;
  pdf(url: string): Promise<Uint8Array>;
}

export interface DescargadorEscudos extends Pick<DescargadorRfgf, "html"> {
  imagen(url: string): Promise<Uint8Array>;
}

/** Se identifica con su nombre: son consultas puntuales de un club, no un navegador. */
const AGENTE = "UDSantisoStudio/1.0 (uso interno del club; consultas puntuales)";
/** Pausa entre consultas: no hay prisa y así no se carga la web de la federación. */
export const PAUSA_FONDO_MS = 20_000;
const PAUSA_MS = 1500;
const ESPERA_MS = 25_000;
const MAXIMO_SALTOS = 6;
const MAXIMO_BYTES = 15 * 1024 * 1024;

const esDeLaFederacion = (url: URL) =>
  url.protocol === "https:" && /(^|\.)futgal\.es$/i.test(url.hostname);

const PRESUPUESTO = 24;
const CORTE_MS = 10 * 60_000;

interface RelojRfgf {
  ahora(): number;
  esperar(ms: number): Promise<void>;
}

declare global {
  var santisoTransporteRfgf: ReturnType<typeof nuevoTransporte> | undefined;
  // El simulador de escritura adelanta únicamente el reloj de las descargas.
  var santisoRelojRfgf: RelojRfgf | undefined;
  // La precarga de escritura responde con ficheros locales, incluso con la red apagada.
  var santisoFixtureRfgf: ((url: URL) => Promise<Response>) | undefined;
}

const relojReal: RelojRfgf = {
  ahora: () => Date.now(),
  esperar: (ms) => new Promise((resolver) => setTimeout(resolver, ms)),
};

function nuevoTransporte() {
  return {
    galletas: new Map<string, string>(),
    redireccionesPendientes: new Map<string, { destino: string; saltos: number; fecha: number }>(),
    ultima: -Infinity,
    corteHasta: 0,
    fallosPdf: 0,
    libre: Promise.resolve(),
  };
}

/** Cada operación recibe su contador. Sesión, cadencia y corte pertenecen al proceso. */
export function crearDescargador(
  presupuesto = PRESUPUESTO,
  fondo = false,
): DescargadorRfgf & DescargadorEscudos {
  const transporte = (globalThis.santisoTransporteRfgf ??= nuevoTransporte());
  const reloj = globalThis.santisoRelojRfgf ?? relojReal;
  let restantes = presupuesto;

  // También separa descargas paralelas dentro de una misma operación.
  function descargar<T>(tarea: () => Promise<T>): Promise<T> {
    const resultado = transporte.libre.then(tarea);
    transporte.libre = resultado.then(
      () => {},
      () => {},
    );
    return resultado;
  }

  async function cortar(motivo: string) {
    const inicio = reloj.ahora();
    transporte.corteHasta = inicio + CORTE_MS;
    transporte.fallosPdf = 0;
    await guardarCorte(inicio, transporte.corteHasta, motivo);
  }

  async function pedir(
    direccion: string,
    saltos: number,
    imagen: boolean,
    origen: string,
  ): Promise<Response> {
    const url = new URL(direccion);
    const federacion = esDeLaFederacion(url);
    if (!federacion && !(imagen && esEscudoCdnRfgf(url))) {
      throw new Error("Dirección fuera de la federación.");
    }
    const fixture = globalThis.santisoFixtureRfgf;
    if (!fixture && process.env.STUDIO_RFGF_RED !== "1")
      throw new Error("Red de la federación desactivada.");
    if (reloj.ahora() < transporte.corteHasta)
      throw new PausaFederacion("Descargas de la federación en pausa.");
    if (restantes <= 0) {
      if (fondo && saltos)
        transporte.redireccionesPendientes.set(origen, {
          destino: direccion,
          saltos,
          fecha: reloj.ahora(),
        });
      throw new PresupuestoAgotado("Presupuesto de peticiones a la federación agotado.");
    }
    restantes--;
    const espera = transporte.ultima + (fondo ? PAUSA_FONDO_MS : PAUSA_MS) - reloj.ahora();
    if (espera > 0) await reloj.esperar(espera);
    if (fondo) await reservarPeticion((await obtenerDb()).db, new Date(reloj.ahora()));
    transporte.ultima = reloj.ahora();

    const consultar: (url: URL, init: RequestInit) => Promise<Response> = fixture ?? fetch;
    const respuesta = await consultar(url, {
      headers: {
        "user-agent": AGENTE,
        ...(federacion && {
          cookie: [...transporte.galletas]
            .map(([nombre, valor]) => `${nombre}=${valor}`)
            .join("; "),
        }),
      },
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(ESPERA_MS),
    }).catch((cause: unknown) => {
      throw new Error("Fallo de conexión con la federación.", { cause });
    });
    for (const galleta of federacion ? respuesta.headers.getSetCookie() : []) {
      const par = galleta.split(";")[0] ?? "";
      const corte = par.indexOf("=");
      if (corte > 0)
        transporte.galletas.set(par.slice(0, corte).trim(), par.slice(corte + 1).trim());
    }
    if (respuesta.status >= 300 && respuesta.status < 400) {
      await respuesta.body?.cancel();
      const destino = respuesta.headers.get("location");
      if (!destino || saltos >= MAXIMO_SALTOS) throw new Error("Redirección sin salida.");
      return pedir(new URL(destino, url).href, saltos + 1, imagen, origen);
    }
    if (!respuesta.ok) {
      if (respuesta.status === 429 || respuesta.status === 503)
        await cortar(`HTTP ${respuesta.status}`);
      await respuesta.body?.cancel();
      if (respuesta.status === 429 || respuesta.status === 503)
        throw new PausaFederacion(
          `La federación respondió ${respuesta.status}. Descargas en pausa.`,
        );
      throw new Error(`La federación respondió ${respuesta.status}.`);
    }
    return respuesta;
  }

  function iniciar(url: string, imagen = false) {
    const clave = (imagen ? "imagen:" : "pagina:") + url;
    const pendiente = fondo && transporte.redireccionesPendientes.get(clave);
    if (pendiente) transporte.redireccionesPendientes.delete(clave);
    if (pendiente && reloj.ahora() - pendiente.fecha < CORTE_MS)
      return pedir(pendiente.destino, pendiente.saltos, imagen, clave);
    return pedir(url, 0, imagen, clave);
  }

  async function cuerpo(url: string) {
    const respuesta = await iniciar(url);
    const bytes = new Uint8Array(await respuesta.arrayBuffer());
    if (bytes.length > MAXIMO_BYTES) throw new Error("Respuesta demasiado grande.");
    return { bytes, conCookie: respuesta.headers.has("set-cookie") };
  }

  async function imagen(url: string) {
    const respuesta = await iniciar(url, true);
    const maximo = 2 * 1024 * 1024;
    if (!respuesta.headers.get("content-type")?.toLowerCase().startsWith("image/")) {
      await respuesta.body?.cancel();
      throw new Error("La federación no devolvió una imagen.");
    }
    const lector = respuesta.body?.getReader();
    const trozos: Uint8Array[] = [];
    let total = 0;
    if (lector) {
      while (true) {
        const { done, value } = await lector.read();
        if (done) break;
        total += value.length;
        if (total > maximo) {
          await lector.cancel();
          throw new Error("El escudo de la federación supera los 2 MB.");
        }
        trozos.push(value);
      }
    }
    if (!total) throw new Error("La federación devolvió una imagen vacía.");
    return Buffer.concat(trozos, total);
  }

  return {
    imagen: (url) => descargar(() => imagen(url)),
    html: (url) =>
      descargar(async () => {
        const primera = await cuerpo(url);
        const decodificar = (bytes: Uint8Array) => new TextDecoder("iso-8859-15").decode(bytes);
        const vacia = (texto: string) => !texto.replace(/<\/?(?:html|head|body)\s*>/gi, "").trim();
        let html = decodificar(primera.bytes);
        // Solo repetir la apertura de sesión si vino una cookie y una página vacía.
        if (primera.conCookie && primera.bytes.length < 2000 && vacia(html)) {
          html = decodificar((await cuerpo(url)).bytes);
        }
        // Una página en blanco es la web caída, no «aún no publicada»: pausa sin dar nada por leído.
        if (vacia(html)) {
          await cortar("Página vacía de la federación.");
          throw new PausaFederacion("La federación devolvió una página vacía. Descargas en pausa.");
        }
        return html;
      }),
    pdf: (url) =>
      descargar(async () => {
        // Una primera respuesta HTML puede ser la apertura de sesión.
        while (true) {
          const { bytes } = await cuerpo(url);
          if (new TextDecoder().decode(bytes.subarray(0, 4)) === "%PDF") {
            transporte.fallosPdf = 0;
            return bytes;
          }
          if (++transporte.fallosPdf >= 2) {
            await cortar("Dos respuestas consecutivas sin PDF.");
            throw new PausaFederacion(
              "La federación no devolvió un PDF dos veces seguidas. Descargas en pausa.",
            );
          }
        }
      }),
  };
}
