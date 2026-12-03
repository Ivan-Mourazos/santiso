"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useEsMovil } from "@/components/ui/foundation/FiltrosMovil";
import { Cartel } from "@/components/cartel2/Cartel";
import { Button } from "@/components/ui/foundation/Button";
import { aHex, COLOR_RIVAL_RESERVA, colorDominante } from "@/lib/cartel2/color";
import { peticionDeFormulario } from "@/lib/cartel2/formulario";
import {
  medidasDe,
  type FormatoCartel,
  type Composicion,
  type PeticionCartel,
} from "@/lib/cartel2/modelo";
import { SalidaCartel } from "./SalidaCartel";
import styles from "./PilotoCartel.module.css";
import type { AssetUrls, FormState, TemplateId } from "./types";
import type { CartelTeam } from "./useCartelForm";
import { recursosDeCartel } from "@/lib/cartel2/recursos";
import type { Colocacion } from "@/lib/cartel2/tactica";

/** Color dominante de un escudo, leído en un lienzo pequeño; `null` si no se puede. */
export async function colorDeEscudo(url: string): Promise<string | null> {
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } catch {
    return null;
  }
  const lado = 64;
  const lienzo = document.createElement("canvas");
  lienzo.width = lado;
  lienzo.height = lado;
  const ctx = lienzo.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, lado, lado);
  const color = colorDominante(ctx.getImageData(0, 0, lado, lado).data);
  return color ? aHex(color) : null;
}

/** Una imagen subida a mano (`blob:`) pasa a `data:`, que el Chromium de la exportación sí abre. */
async function aDataUrl(url: string): Promise<string> {
  const blob = await (await fetch(url)).blob();
  return await new Promise((resolve, reject) => {
    const lector = new FileReader();
    lector.onload = () => resolve(String(lector.result));
    lector.onerror = () => reject(lector.error);
    lector.readAsDataURL(blob);
  });
}

export async function exportable<T>(valor: T): Promise<T> {
  if (typeof valor === "string")
    return (valor.startsWith("blob:") ? await aDataUrl(valor) : valor) as T;
  if (Array.isArray(valor)) return (await Promise.all(valor.map((v) => exportable(v)))) as T;
  if (valor && typeof valor === "object") {
    const salida: Record<string, unknown> = {};
    for (const [clave, v] of Object.entries(valor)) salida[clave] = await exportable(v);
    return salida as T;
  }
  return valor;
}

/** Escudos del formulario cuyo color hace falta: el rival y los de «Próximos». */
export function escudosDelFormulario(form: FormState) {
  return [form.rivalEscudoUrl, ...form.matches.map((m) => m.rivalEscudoUrl)].filter(Boolean);
}

/** Lo que la vista previa tiene que estar quieta en el móvil antes de preparar el PNG sola. */
const ESPERA_PREPARAR_MS = 1200;

/** Color de cada escudo del formulario (`#rrggbb`), leído una vez por URL. */
export function useColoresEscudos(form: FormState): Record<string, string> {
  const [colores, setColores] = useState<Record<string, string>>({});
  const pendientes = escudosDelFormulario(form).filter((u) => !(u in colores));
  const clavePendientes = pendientes.join("|");
  useEffect(() => {
    if (!clavePendientes) return;
    let vigente = true;
    void Promise.all(
      clavePendientes.split("|").map(async (u) => [u, await colorDeEscudo(u)] as const),
    )
      // Sin poder leerlos, el color de reserva: la vista previa no se queda esperando.
      .catch(() => clavePendientes.split("|").map((u) => [u, null] as const))
      .then((leidos) => {
      if (!vigente) return;
      setColores((antes) => {
        const despues = { ...antes };
        for (const [u, c] of leidos) despues[u] = c ?? aHex(COLOR_RIVAL_RESERVA);
        return despues;
      });
    });
    return () => {
      vigente = false;
    };
  }, [clavePendientes]);

  return colores;
}

/**
 * Cartel del motor nuevo (HTML/CSS → PNG con Chromium local) para cualquier plantilla. Usa el
 * mismo formulario que el cartel actual; la vista previa es el propio cartel escalado y el PNG
 * lo genera `/api/carteles/png` con los mismos datos.
 */

export default function PilotoCartel({
  tipo,
  formato = "publicacion",
  form,
  recursos,
  equipos,
  showToast,
  soloVista = false,
  colocacion = null,
}: {
  tipo: TemplateId;
  formato?: FormatoCartel;
  form: FormState;
  recursos: AssetUrls;
  /** Equipos del Senior y de Veteranos: de aquí salen el escudo del Santiso y los marcados en 3D. */
  equipos: CartelTeam[];
  showToast: (msg: string, type?: "success" | "error") => void;
  /** Solo la vista previa, sin exportar: los carruseles generan sus láminas aparte. */
  soloVista?: boolean;
  /** O Noso 11: dónde va cada titular en el campo. */
  colocacion?: Colocacion | null;
}) {
  // Un solo diseño de cartel de partido: ya no se elige.
  const composicion: Composicion = "diagonal";
  const colores = useColoresEscudos(form);
  const peticion: PeticionCartel = useMemo(
    () =>
      peticionDeFormulario(tipo, form, recursosDeCartel(equipos, recursos), {
        color: (url) => (url && colores[url]) || aHex(COLOR_RIVAL_RESERVA),
        composicion,
        formato,
        colocacion,
      }),
    [tipo, form, recursos, equipos, colores, composicion, formato, colocacion],
  );
  const { alto } = medidasDe(
    peticion.plantilla,
    "formato" in peticion ? peticion.formato : undefined,
  );
  // Tampoco mientras se leen los colores de los escudos: al llegar cambiarían el cartel y el PNG
  // ya preparado no valdría.
  const previaLista = escudosDelFormulario(form).every((u) => u in colores);
  return (
    <VistaCartel
      peticion={peticion}
      nombrePng={`${peticion.plantilla}-${form.fecha || "cartel"}${alto === 1920 ? "-historia" : ""}.png`}
      lista={previaLista}
      soloVista={soloVista}
      showToast={showToast}
    />
  );
}

/**
 * La vista previa de un cartel ya hecho (`peticion`) y su salida: preparar el PNG con el mismo
 * Chromium que el servidor y compartirlo o descargarlo. No guarda nada: cada vez se pinta con
 * los datos del momento. La usan el generador de carteles, Convocatoria y Once.
 */
export function VistaCartel({
  peticion,
  nombrePng,
  lista = true,
  soloVista = false,
  bloqueo = null,
  etiqueta = "Previsualización del cartel",
  showToast,
}: {
  peticion: PeticionCartel;
  nombrePng: string;
  /** `false` mientras falte algo para que la vista previa sea la definitiva (colores). */
  lista?: boolean;
  soloVista?: boolean;
  /**
   * Por qué no se puede compartir todavía (cambios sin guardar, falta un dato). La vista previa
   * sigue en vivo; solo se para la salida.
   */
  bloqueo?: string | null;
  etiqueta?: string;
  showToast: (msg: string, type?: "success" | "error") => void;
}) {
  const [hueco, setHueco] = useState({ ancho: 0, alto: 0 });
  const [enPantalla, setEnPantalla] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [errorPng, setErrorPng] = useState<{ clave: string; mensaje: string } | null>(null);
  const [png, setPng] = useState<{ clave: string; archivo: File } | null>(null);
  const caja = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const [altoPanel, setAltoPanel] = useState<number | null>(null);

  // El panel llega hasta el borde de abajo de la ventana desde donde empieza, para que el cartel
  // se vea entero nada más abrir la pantalla (y siga a la vista al desplazarse: es «sticky»).
  useEffect(() => {
    const nodo = panel.current;
    if (!nodo || soloVista) return;
    const medir = () => {
      const arriba = nodo.getBoundingClientRect().top + window.scrollY;
      setAltoPanel(
        Math.max(420, window.innerHeight - Math.min(arriba, window.innerHeight / 2) - 16),
      );
    };
    medir();
    window.addEventListener("resize", medir);
    return () => window.removeEventListener("resize", medir);
  }, [soloVista]);

  // La vista previa se ajusta al hueco (alto de la ventana y ancho de la columna): el cartel
  // se ve entero sin desplazarse.
  useEffect(() => {
    const nodo = caja.current;
    if (!nodo) return;
    const observador = new ResizeObserver(([entrada]) => {
      if (entrada) {
        setHueco({ ancho: entrada.contentRect.width, alto: entrada.contentRect.height });
      }
    });
    observador.observe(nodo);
    return () => observador.disconnect();
  }, []);
  useEffect(() => {
    const nodo = caja.current;
    if (!nodo) return;
    const observador = new IntersectionObserver(
      ([entrada]) => setEnPantalla(Boolean(entrada?.isIntersecting)),
      // Con un cuarto basta: en el móvil suele quedar algo más de un tercio a la vista.
      { threshold: 0.25 },
    );
    observador.observe(nodo);
    return () => observador.disconnect();
  }, []);

  const medidas = medidasDe(
    peticion.plantilla,
    "formato" in peticion ? peticion.formato : undefined,
  );
  const escala =
    hueco.ancho && hueco.alto
      ? Math.min(hueco.ancho / medidas.ancho, hueco.alto / medidas.alto)
      : 0;
  const margenIzquierdo = (hueco.ancho - medidas.ancho * escala) / 2;
  const clavePng = JSON.stringify([peticion, nombrePng]);
  const pngActual = png?.clave === clavePng ? png.archivo : null;
  const falloPng = errorPng?.clave === clavePng ? errorPng.mensaje : null;
  const bloqueada = Boolean(bloqueo);

  const pendiente = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    setExportando(false);
    return () => {
      pendiente.current?.abort();
      pendiente.current = null;
    };
  }, [clavePng]);

  async function generar(): Promise<File | null> {
    if (pendiente.current) return null;
    const control = new AbortController();
    pendiente.current = control;
    const clave = clavePng;
    setExportando(true);
    setErrorPng(null);
    try {
      const respuesta = await fetch("/api/carteles/png", {
        method: "POST",
        signal: control.signal,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(await exportable(peticion)),
      });
      if (respuesta.status === 422) {
        falloAlPreparar.current = clave;
        const aviso = (await respuesta.json()) as { error: string };
        control.signal.throwIfAborted();
        setErrorPng({ clave, mensaje: aviso.error });
        return null;
      }
      if (!respuesta.ok) throw new Error(String(respuesta.status));
      const archivo = new File([await respuesta.blob()], nombrePng, { type: "image/png" });
      control.signal.throwIfAborted();
      setPng({ clave: clavePng, archivo });
      return archivo;
    } catch {
      if (control.signal.aborted) return null;
      // Con este fallo apuntado, el móvil no vuelve a intentarlo solo: queda el botón.
      falloAlPreparar.current = clave;
      setErrorPng({ clave, mensaje: "No se pudo preparar el PNG." });
      return null;
    } finally {
      if (pendiente.current === control) {
        pendiente.current = null;
        setExportando(false);
      }
    }
  }

  // En el móvil el PNG se prepara solo en cuanto la vista previa se queda quieta: así «Compartir»
  // abre la hoja del sistema al primer toque (en iOS, «Guardar imagen»). No puede prepararse
  // dentro de ese toque: Safari solo deja compartir justo después de tocar, y pintar el cartel
  // tarda un par de segundos.
  const esMovil = useEsMovil();
  const falloAlPreparar = useRef<string | null>(null);
  const prepararSolo = useRef(generar);
  useEffect(() => {
    prepararSolo.current = generar;
  });
  // Datos y vista previa van en la misma pantalla: el PNG solo se prepara solo cuando el cartel
  // está de verdad a la vista, no mientras se rellenan los datos más arriba.
  const aLaVista = hueco.ancho > 0 && enPantalla;
  useEffect(() => {
    if (soloVista || bloqueada || !esMovil || !aLaVista || !lista || pngActual || exportando)
      return;
    if (falloAlPreparar.current === clavePng) return;
    const espera = setTimeout(() => void prepararSolo.current(), ESPERA_PREPARAR_MS);
    return () => clearTimeout(espera);
  }, [soloVista, bloqueada, esMovil, aLaVista, lista, pngActual, exportando, clavePng]);

  return (
    <section
      ref={panel}
      className={styles.piloto}
      data-solo-vista={soloVista || undefined}
      aria-label={etiqueta}
      style={altoPanel ? { height: altoPanel } : undefined}
    >
      {/* Una sola fila: preparar y salida. Deja el alto al cartel. */}
      {!soloVista && (
        <div className={styles.cabecera}>
          <div className={styles.controles}>
            {!pngActual && (
              <Button
                size="sm"
                variant="secondary"
                disabled={exportando || !lista || bloqueada}
                onClick={() => void generar()}
              >
                {exportando ? "Preparando…" : falloPng ? "Reintentar preparación" : "Preparar"}
              </Button>
            )}
            <SalidaCartel
              size="sm"
              archivos={pngActual && !bloqueada ? [pngActual] : null}
              disabled={exportando || !lista || bloqueada}
              showToast={showToast}
            />
          </div>
        </div>
      )}
      {!soloVista && (
        <div className={styles.estadoPrevia}>
          <p role="status">
            {bloqueo ?? (exportando ? "Preparando el PNG. Puedes seguir viendo la previa." : null)}
          </p>
          {falloPng && <p role="alert">{falloPng} La vista previa sigue disponible.</p>}
        </div>
      )}
      <div data-historia={medidas.alto === 1920 || undefined} ref={caja} className={styles.vista}>
        {escala > 0 && (
          <div
            className={styles.escalado}
            style={{ left: margenIzquierdo, transform: `scale(${escala})` }}
            data-vista-cartel
          >
            <Cartel peticion={peticion} />
          </div>
        )}
      </div>
    </section>
  );
}
