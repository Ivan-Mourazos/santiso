"use client";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Cartel } from "@/components/cartel2/Cartel";
import { Button } from "@/components/ui/foundation/Button";
import { aHex, COLOR_RIVAL_RESERVA } from "@/lib/cartel2/color";
import { medidasDe, type FormatoCartel } from "@/lib/cartel2/modelo";
import { paqueteAxenda } from "@/lib/cartel2/axenda";
import { peticionDeFormulario } from "@/lib/cartel2/formulario";
import { recursosDeCartel } from "@/lib/cartel2/recursos";
import type { CartelTeam } from "./useCartelForm";
import type { FormState, AssetUrls } from "./types";
import { escudosDelFormulario, exportable, useColoresEscudos } from "./PilotoCartel";
import { usePreviasCartel } from "./usePreviasCartel";
import { SalidaCartel } from "./SalidaCartel";
import s from "./PaqueteAxenda.module.css";

const FORMATOS: readonly { id: FormatoCartel; nombre: string; detalle: string }[] = [
  { id: "publicacion", nombre: "Publicación", detalle: "4:5" },
  { id: "historia", nombre: "Historia", detalle: "9:16" },
];

/** Carril gris con la opción elegida en píldora (ESTILO.md: pestañas/filtros). */
export function SelectorPildora<T extends string>({
  opciones,
  valor,
  onChange,
  etiqueta,
}: {
  opciones: readonly { id: T; nombre: string; detalle?: string }[];
  valor: T;
  onChange: (valor: T) => void;
  etiqueta: string;
}) {
  return (
    <div className={s.formato} role="group" aria-label={etiqueta}>
      {opciones.map((o) => (
        <button
          key={o.id}
          type="button"
          className={s.opcionFormato}
          aria-pressed={valor === o.id}
          onClick={() => onChange(o.id)}
        >
          {o.nombre}
          {o.detalle && <span className={s.medida}> {o.detalle}</span>}
        </button>
      ))}
    </div>
  );
}

/** 4:5 para el muro, 9:16 para la historia del día de partido. Arriba, a la vista. */
export function SelectorFormato({
  formato,
  onChange,
  etiqueta = "Formato del carrusel",
}: {
  formato: FormatoCartel;
  onChange: (formato: FormatoCartel) => void;
  etiqueta?: string;
}) {
  return (
    <SelectorPildora opciones={FORMATOS} valor={formato} onChange={onChange} etiqueta={etiqueta} />
  );
}

/** Parte de la altura de la ventana que puede ocupar una lámina en la vista previa. */
const ALTO_VISTA = 0.62;

/**
 * Carrusel Axenda: portada y una lámina por partido. La vista previa enseña exactamente las
 * láminas que se exportan, una a una y deslizables; se comparte el carrusel entero o la lámina
 * que se está viendo (la historia del día de partido).
 */
export function PaqueteAxenda({
  form,
  formato,
  recursos,
  equipos,
  showToast,
}: {
  form: FormState;
  formato: FormatoCartel;
  recursos: AssetUrls;
  equipos: CartelTeam[];
  showToast: (m: string, t?: "success" | "error") => void;
}) {
  const colores = useColoresEscudos(form);
  const conRival = form.matches.filter((m) => m.rival.trim());
  const previas = usePreviasCartel(conRival.map((m) => m.partidoId ?? ""));
  const logos = useMemo(() => recursosDeCartel(equipos, recursos), [equipos, recursos]);
  const laminas = useMemo(() => {
    const portada = peticionDeFormulario("proximos", form, logos, {
      composicion: "diagonal",
      formato,
      previas: previas.datos,
      color: (u) => (u && colores[u]) || aHex(COLOR_RIVAL_RESERVA),
    });
    if (portada.plantilla !== "proximos") return [];
    return paqueteAxenda(portada).map((lamina, i) => {
      const p = portada.datos.partidos[i - 1];
      const rival = p && (p.local.propio ? p.visitante : p.local);
      return {
        ...lamina,
        titulo: p && rival ? `${p.categoria} · ${rival.nombre}` : "Portada",
      };
    });
  }, [form, logos, formato, previas.datos, colores]);
  const partidos = laminas.length - 1;
  const previaLista =
    !previas.cargando && !previas.error && escudosDelFormulario(form).every((u) => u in colores);

  const [ocupado, setOcupado] = useState(false);
  const [progreso, setProgreso] = useState<{ hecho: number; total: number } | null>(null);
  const [fallo, setFallo] = useState<{ clave: string; mensaje: string } | null>(null);
  const [paquete, setPaquete] = useState<{ clave: string; archivos: File[] } | null>(null);
  const bloqueo = useRef(false);
  const render = useRef<{ clave: string; control: AbortController } | null>(null);
  const clave = JSON.stringify(laminas.map((l) => l.peticion));
  const listo = paquete?.clave === clave ? paquete.archivos : null;
  const falloActual = fallo?.clave === clave ? fallo.mensaje : null;

  // Si cambian los datos mientras se prepara, ese carrusel ya no vale: se corta.
  useLayoutEffect(() => {
    if (render.current && render.current.clave !== clave) render.current.control.abort();
  }, [clave]);
  useLayoutEffect(() => () => render.current?.control.abort(), []);

  async function preparar() {
    if (bloqueo.current || !partidos || !previaLista) return;
    bloqueo.current = true;
    setOcupado(true);
    setFallo(null);
    const control = new AbortController();
    const claveNueva = clave;
    render.current = { clave: claveNueva, control };
    try {
      const archivos: File[] = [];
      for (const [i, lamina] of laminas.entries()) {
        setProgreso({ hecho: i + 1, total: laminas.length });
        const respuesta = await fetch("/api/carteles/png", {
          method: "POST",
          signal: control.signal,
          headers: { "content-type": "application/json" },
          body: JSON.stringify(await exportable(lamina.peticion)),
        });
        if (respuesta.status === 422) {
          const aviso = (await respuesta.json()) as { error: string };
          throw new Error(`${lamina.titulo}: ${aviso.error}`);
        }
        if (!respuesta.ok) throw new Error("No se pudo generar el carrusel. Vuelve a prepararlo.");
        archivos.push(new File([await respuesta.blob()], lamina.nombre, { type: "image/png" }));
      }
      if (!control.signal.aborted) {
        setPaquete({ clave: claveNueva, archivos });
        showToast("Carrusel listo para compartir.");
      }
    } catch (e) {
      if (!control.signal.aborted)
        setFallo({
          clave: claveNueva,
          mensaje: e instanceof Error ? e.message : "No se pudo preparar el carrusel.",
        });
    } finally {
      bloqueo.current = false;
      render.current = null;
      setOcupado(false);
      setProgreso(null);
    }
  }

  // ── Vista previa: una lámina a lo ancho, a la escala que quepa en el hueco y en la ventana.
  const medidas = medidasDe("proximos", formato);
  const pista = useRef<HTMLDivElement>(null);
  const [hueco, setHueco] = useState({ ancho: 0, altoMax: 0 });
  useEffect(() => {
    const nodo = pista.current;
    if (!nodo) return;
    const medir = () =>
      setHueco({ ancho: nodo.clientWidth, altoMax: window.innerHeight * ALTO_VISTA });
    const observador = new ResizeObserver(medir);
    observador.observe(nodo);
    window.addEventListener("resize", medir);
    return () => {
      observador.disconnect();
      window.removeEventListener("resize", medir);
    };
  }, []);
  const escala = hueco.ancho
    ? Math.min(hueco.ancho / medidas.ancho, hueco.altoMax / medidas.alto)
    : 0;
  const [indice, setIndice] = useState(0);
  const activa = Math.min(indice, laminas.length - 1);
  // Imagen a la que se va con los botones: mientras se desliza hasta ella, las posiciones de
  // paso no cuentan (si no, la imagen activa saltaría hacia atrás a mitad de camino).
  const destino = useRef<number | null>(null);
  const verLamina = (i: number) => {
    const nodo = pista.current;
    if (!nodo) return;
    const quieto = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    destino.current = i;
    nodo.scrollTo({ left: i * nodo.clientWidth, behavior: quieto ? "auto" : "smooth" });
    setIndice(i);
  };
  const leerPosicion = (nodo: HTMLDivElement, final: boolean) => {
    if (!nodo.clientWidth) return;
    const i = Math.round(nodo.scrollLeft / nodo.clientWidth);
    if (destino.current !== null && i !== destino.current && !final) return;
    destino.current = null;
    setIndice(i);
  };
  const nombreActiva = laminas[activa]?.titulo ?? "Portada";

  return (
    <section className={s.paquete} aria-label="Carrusel Axenda">
      <div className={s.cabecera}>
        <h4>Carrusel Axenda</h4>
        <p>
          {partidos
            ? `${laminas.length} imágenes: la portada y una por partido.`
            : "Sin partidos con rival: añade uno para preparar el carrusel."}
        </p>
      </div>
      <div className={s.acciones}>
        {!listo && (
          <Button onClick={() => void preparar()} disabled={ocupado || !partidos || !previaLista}>
            {ocupado
              ? "Preparando carrusel…"
              : falloActual
                ? "Reintentar carrusel"
                : "Preparar carrusel Axenda"}
          </Button>
        )}
        <SalidaCartel
          archivos={listo}
          disabled={ocupado}
          textos={{ compartir: "Compartir carrusel", descargar: "Descargar carrusel" }}
          showToast={showToast}
        />
      </div>
      <div className={s.estado}>
        <p role="status">
          {progreso
            ? `Preparando la imagen ${progreso.hecho} de ${progreso.total}…`
            : previas.cargando
              ? "Cargando la tabla y la racha de cada partido…"
              : null}
        </p>
        {falloActual && <p role="alert">{falloActual}</p>}
        {previas.error && (
          <div role="alert" className={s.aviso}>
            <p>{previas.error}</p>
            <Button variant="secondary" size="sm" onClick={previas.reintentar}>
              Reintentar previa
            </Button>
          </div>
        )}
      </div>

      <div
        ref={pista}
        className={s.pista}
        role="group"
        aria-roledescription="carrusel"
        aria-label="Vista previa del carrusel"
        tabIndex={0}
        onScroll={(e) => leerPosicion(e.currentTarget, false)}
        // Al tocar, manda el dedo; al terminar de deslizar, manda lo que se ve.
        onPointerDown={() => (destino.current = null)}
        onScrollEnd={(e) => leerPosicion(e.currentTarget, true)}
      >
        {laminas.map((lamina, i) => (
          <figure
            key={lamina.nombre}
            className={s.lamina}
            aria-label={`Imagen ${i + 1} de ${laminas.length}: ${lamina.titulo}`}
            data-lamina={i}
          >
            <div
              className={s.hueco}
              style={{ width: medidas.ancho * escala, height: medidas.alto * escala }}
            >
              {escala > 0 && (
                <div
                  className={s.escalado}
                  style={{ transform: `scale(${escala})` }}
                  data-vista-cartel
                >
                  <Cartel peticion={lamina.peticion} />
                </div>
              )}
            </div>
          </figure>
        ))}
      </div>

      {laminas.length > 1 && (
        <>
          <div className={s.puntos} role="group" aria-label="Ir a una imagen">
            {laminas.map((lamina, i) => (
              <button
                key={lamina.nombre}
                type="button"
                className={s.punto}
                aria-current={i === activa || undefined}
                aria-label={`Ver la imagen ${i + 1}: ${lamina.titulo}`}
                onClick={() => verLamina(i)}
              >
                {i === 0 ? "Portada" : i}
              </button>
            ))}
          </div>
          <div className={s.suelta} role="group" aria-label="Imagen suelta">
            <p>
              <strong>
                {activa + 1} de {laminas.length}
              </strong>{" "}
              · {nombreActiva}
            </p>
            <div className={s.acciones}>
              <SalidaCartel
                archivos={listo?.[activa] ? [listo[activa]] : null}
                disabled={ocupado}
                textos={{ compartir: "Compartir esta imagen", descargar: "Descargar esta imagen" }}
                showToast={showToast}
              />
            </div>
            {!listo && <p>Prepara el carrusel para compartir solo esta imagen.</p>}
          </div>
        </>
      )}
    </section>
  );
}
