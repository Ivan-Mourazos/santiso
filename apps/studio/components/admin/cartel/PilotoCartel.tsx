"use client";

import { sinConexion } from "@/lib/resultado";
import { prepararFotoSubida } from "@/lib/cartel2/subida";
import { cargarFotoGuardada } from "@/lib/server/acciones/carteles-guardados";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useEsMovil } from "@/components/ui/foundation/FiltrosMovil";
import { Cartel } from "@/components/cartel2/Cartel";
import { Button } from "@/components/ui/foundation/Button";
import { aHex, COLOR_RIVAL_RESERVA, colorDominante } from "@/lib/cartel2/color";
import { peticionDeFormulario } from "@/lib/cartel2/formulario";
import {
  ESTILOS_FOTO,
  medidasDe,
  type FormatoCartel,
  type Composicion,
  type FotoCartel,
  type PeticionCartel,
} from "@/lib/cartel2/modelo";
import { compartirArchivos, descargarArchivos } from "./compartirArchivos";
import { Deslizador } from "./Common";
import styles from "./PilotoCartel.module.css";
import type { AssetUrls, FormState, TemplateId } from "./types";
import type { CartelTeam } from "./useCartelForm";
import { recursosDeCartel } from "@/lib/cartel2/recursos";
import { usePreviasCartel } from "./usePreviasCartel";
import { CartelesDelPaso } from "./CartelesDelPaso";
import { PASOS, type CartelGuardado, type PasoCartel } from "@/lib/cartel2/pasos";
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
  guardado = null,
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
  /**
   * Cartel de un partido concreto: en vez de exportar suelto, se generan y guardan sus formatos
   * (ver `CartelesDelPaso`). Sin él, el cartel se descarga o comparte sin guardar.
   */
  guardado?: { partidoId: string; paso: PasoCartel; guardados: CartelGuardado[] } | null;
  /** Solo la vista previa, sin exportar ni fotos: el carrusel de después lo genera aparte. */
  soloVista?: boolean;
  /** O Noso 11: dónde va cada titular en el campo. */
  colocacion?: Colocacion | null;
}) {
  // Un solo diseño de cartel de partido: ya no se elige.
  const composicion: Composicion = "diagonal";
  const [foto, setFoto] = useState<FotoCartel | null>(null);
  const [hueco, setHueco] = useState({ ancho: 0, alto: 0 });
  const [enPantalla, setEnPantalla] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [errorPng, setErrorPng] = useState<{ clave: string; mensaje: string } | null>(null);
  const [png, setPng] = useState<{ clave: string; archivo: File } | null>(null);
  const [compartiendo, setCompartiendo] = useState(false);
  const compartiendoRef = useRef(false);
  const caja = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const [altoPanel, setAltoPanel] = useState<number | null>(null);
  const previas = usePreviasCartel(
    tipo === "partido"
      ? [form.partido_id]
      : tipo === "proximos"
        ? form.matches.map((m) => m.partidoId ?? "")
        : [],
  );

  const colores = useColoresEscudos(form);

  // Al reabrir el cartel guardado de un partido vuelve la foto elegida a mano con la que se hizo
  // (subida en el momento o de la galería), si no se ha elegido ya otra.
  const partidoGuardado = guardado?.partidoId ?? null;
  const pasoGuardado = guardado?.paso ?? null;
  useEffect(() => {
    if (!partidoGuardado || !pasoGuardado) return;
    let vigente = true;
    void cargarFotoGuardada(partidoGuardado, pasoGuardado)
      .catch(sinConexion)
      .then((r) => {
      const guardada = r.ok ? r.datos : null;
      if (vigente && guardada) setFoto((actual) => actual ?? guardada);
    });
    return () => {
      vigente = false;
    };
  }, [partidoGuardado, pasoGuardado]);

  // Una foto subida a mano (`blob:`) se libera al cambiarla o al salir.
  const urlSubida = foto?.url.startsWith("blob:") ? foto.url : null;
  useEffect(() => {
    return () => {
      if (urlSubida) URL.revokeObjectURL(urlSubida);
    };
  }, [urlSubida]);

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
      // Con un cuarto basta: al abrir «Ajustar la foto» los deslizadores empujan la vista previa
      // y en el móvil suele quedar algo más de un tercio a la vista mientras se encuadra.
      { threshold: 0.25 },
    );
    observador.observe(nodo);
    return () => observador.disconnect();
  }, []);

  const peticion: PeticionCartel = useMemo(
    () =>
      peticionDeFormulario(tipo, form, recursosDeCartel(equipos, recursos), {
        color: (url) => (url && colores[url]) || aHex(COLOR_RIVAL_RESERVA),
        composicion,
        foto: soloVista ? null : foto,
        formato,
        previas: previas.datos,
        colocacion,
      }),
    [tipo, form, recursos, equipos, colores, composicion, foto, formato, previas.datos, colocacion, soloVista],
  );
  const medidas = medidasDe(
    peticion.plantilla,
    "formato" in peticion ? peticion.formato : undefined,
  );
  const escala =
    hueco.ancho && hueco.alto
      ? Math.min(hueco.ancho / medidas.ancho, hueco.alto / medidas.alto)
      : 0;
  const margenIzquierdo = (hueco.ancho - medidas.ancho * escala) / 2;
  const nombrePng = `${peticion.plantilla}-${form.fecha || "cartel"}${medidas.alto === 1920 ? "-historia" : ""}.png`;
  const clavePng = JSON.stringify([peticion, nombrePng]);
  const pngActual = png?.clave === clavePng ? png.archivo : null;
  const falloPng = errorPng?.clave === clavePng ? errorPng.mensaje : null;

  const pendiente = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    setExportando(false);
    return () => {
      pendiente.current?.abort();
      pendiente.current = null;
    };
  }, [clavePng, previas.cargando, previas.error]);

  async function generar(): Promise<File | null> {
    if (pendiente.current || previas.cargando || previas.error) return null;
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

  /** Las peticiones de cada formato del paso, para generarlas y guardarlas juntas. */
  async function prepararGuardado(): Promise<PeticionCartel[] | null> {
    if (!guardado || previas.cargando || previas.error) return null;
    return Promise.all(
      PASOS[guardado.paso].formatos.map((f) =>
        exportable(
          peticionDeFormulario(tipo, form, recursosDeCartel(equipos, recursos), {
            color: (url) => (url && colores[url]) || aHex(COLOR_RIVAL_RESERVA),
            composicion,
            foto,
            formato: f,
            previas: previas.datos,
          }),
        ),
      ),
    );
  }

  // En el móvil el PNG se prepara solo en cuanto la vista previa se queda quieta: así «Guardar
  // o compartir» abre la hoja del sistema al primer toque (en iOS, «Guardar imagen»). No puede
  // prepararse dentro de ese toque: Safari solo deja compartir justo después de tocar, y pintar
  // el cartel tarda un par de segundos.
  const esMovil = useEsMovil();
  const falloAlPreparar = useRef<string | null>(null);
  const prepararSolo = useRef(generar);
  useEffect(() => {
    prepararSolo.current = generar;
  });
  // Tampoco mientras se leen los colores de los escudos: al llegar cambiarían el cartel y el PNG
  // ya preparado no valdría.
  const previaLista =
    !previas.cargando && !previas.error && escudosDelFormulario(form).every((u) => u in colores);
  // Datos y vista previa van en la misma pantalla: el PNG solo se prepara solo cuando el cartel
  // está de verdad a la vista, no mientras se rellenan los datos más arriba.
  const aLaVista = hueco.ancho > 0 && enPantalla;
  useEffect(() => {
    if (guardado || soloVista || !esMovil || !aLaVista || !previaLista || pngActual || exportando)
      return;
    if (falloAlPreparar.current === clavePng) return;
    const espera = setTimeout(() => void prepararSolo.current(), ESPERA_PREPARAR_MS);
    return () => clearTimeout(espera);
  }, [guardado, soloVista, esMovil, aLaVista, previaLista, pngActual, exportando, clavePng]);

  async function compartirArchivo(archivo: File) {
    if (compartiendoRef.current) return;
    compartiendoRef.current = true;
    setCompartiendo(true);
    try {
      if (await compartirArchivos([archivo]) === "descargado") showToast("Cartel descargado");
    } finally {
      compartiendoRef.current = false;
      setCompartiendo(false);
    }
  }

  async function compartir() {
    if (pngActual) {
      await compartirArchivo(pngActual);
      return;
    }
    if (esMovil) {
      await generar();
      return;
    }
    const archivo = await generar();
    if (archivo) await compartirArchivo(archivo);
  }

  return (
    <>
    <section
      ref={panel}
      className={styles.piloto}
      data-solo-vista={soloVista || undefined}
      aria-label="Previsualización del cartel"
      style={altoPanel ? { height: altoPanel } : undefined}
    >
      {previas.error && (
        <div>
          <p role="alert">{previas.error}</p>
          <button type="button" style={{ minHeight: 44 }} onClick={previas.reintentar}>
            Reintentar previa
          </button>
        </div>
      )}
      {/* Una sola fila: título, opciones de la plantilla y descarga. Deja el alto al cartel. */}
      {!soloVista && (
      <div className={styles.cabecera}>
        <div className={styles.controles}>
          {(tipo === "partido" || tipo === "resumo" || tipo === "cronoloxia") && (
            <>
              <label className={styles.botonFoto}>
                {foto ? "Subir otra foto" : "Subir foto de fondo"}
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    const fichero = e.target.files?.[0];
                    e.target.value = "";
                    if (!fichero) return;
                    void prepararFotoSubida(fichero)
                      .then((url) =>
                        setFoto({ url, x: 0.5, y: 0.4, estilo: foto?.estilo ?? "color" }),
                      )
                      .catch(() => showToast("No se pudo leer la foto.", "error"));
                  }}
                />
              </label>
              {foto && (
                <>
                  <div className={styles.grupo} role="group" aria-label="Estilo de la foto">
                    {ESTILOS_FOTO.map((e) => (
                      <Button
                        key={e.id}
                        size="sm"
                        variant={foto.estilo === e.id ? "primary" : "secondary"}
                        aria-pressed={foto.estilo === e.id}
                        onClick={() => setFoto({ ...foto, estilo: e.id })}
                      >
                        {e.nombre}
                      </Button>
                    ))}
                  </div>
                  <Button variant="secondary" size="sm" onClick={() => setFoto(null)}>
                    Quitar foto
                  </Button>
                </>
              )}
            </>
          )}
          {/* O noso 11 guardado antes con foto del partido: solo se puede quitar. */}
          {tipo === "noso11" && foto && (
            <Button variant="secondary" size="sm" onClick={() => setFoto(null)}>
              Quitar foto
            </Button>
          )}
          {!guardado && (
            <Button
              size="sm"
              onClick={() => void compartir()}
              disabled={exportando || compartiendo || previas.cargando || !!previas.error}
            >
              {compartiendo
                ? "Abriendo…"
                : pngActual
                  ? "Compartir"
                  : esMovil
                    ? exportando
                      ? "Preparando…"
                      : falloPng
                        ? "Reintentar preparación"
                        : "Preparar"
                    : exportando
                      ? "Generando…"
                      : falloPng
                        ? "Reintentar"
                        : "Compartir"}
            </Button>
          )}
          {!guardado && pngActual && (
            <Button size="sm" variant="secondary" disabled={compartiendo} onClick={() => void descargarArchivos([pngActual])}>
              Guardar en el dispositivo
            </Button>
          )}
        </div>
      </div>
      )}
      {!soloVista && (
        <div className={styles.estadoPrevia}>
          <p role="status">
            {exportando
              ? "Preparando el PNG. Puedes seguir viendo la previa."
              : previas.cargando
                ? "Cargando datos del partido…"
                : null}
          </p>
          {falloPng && <p role="alert">{falloPng} La vista previa sigue disponible.</p>}
        </div>
      )}
      {!soloVista && foto && (tipo === "partido" || tipo === "resumo" || tipo === "cronoloxia") && (
        <details className={styles.encuadre}>
          <summary>Ajustar la foto</summary>
          <Deslizador
            label="Mover a los lados"
            min={0}
            max={1}
            step={0.01}
            value={foto.x}
            onChange={(x) => setFoto({ ...foto, x })}
            extremos={["Izquierda", "Derecha"]}
          />
          <Deslizador
            label="Mover arriba o abajo"
            min={0}
            max={1}
            step={0.01}
            value={foto.y}
            onChange={(y) => setFoto({ ...foto, y })}
            extremos={["Arriba", "Abajo"]}
          />
          <Deslizador
            label="Acercar"
            min={1}
            max={4}
            step={0.01}
            value={foto.zoom ?? 1}
            onChange={(zoom) => setFoto({ ...foto, zoom })}
            extremos={["Entera", "Cerca"]}
          />
        </details>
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
    {guardado && (
      <CartelesDelPaso
        key={`${guardado.partidoId}:${guardado.paso}`}
        partidoId={guardado.partidoId}
        paso={guardado.paso}
        guardados={guardado.guardados}
        preparar={prepararGuardado}
        motivo={
          previas.error
            ? "No se pudieron cargar los datos previos del partido."
            : previas.cargando
              ? "Cargando datos del partido…"
              : null
        }
        showToast={showToast}
      />
    )}
    </>
  );
}
