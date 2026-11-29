"use client";
import { DURACION_PARTE_MAX, DURACION_PARTE_MIN, type TipoDirecto } from "@santiso/domain";
import { useCallback, useEffect, useRef, useState } from "react";
import { useStudio } from "@/components/studio/StudioContext";
import { Button } from "@/components/ui/foundation/Button";
import { Field } from "@/components/ui/foundation/Fields";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/foundation/States";
import { aplicarLocal, compactar, enviarCola, escribirCola, leerCola } from "@/lib/directo/cola";
import {
  avanzarReloj,
  etiquetaMinuto,
  minutoActual,
  segundosParte,
  type AccionReloj,
  type RelojDirecto,
} from "@/lib/directo/reloj";
import { posibleDuplicado, repetidos } from "@/lib/directo/duplicados";
import type { EventoDirecto, OperacionDirecto, PantallaDirecto } from "@/lib/directo/tipos";
import { aplicarDirecto, cargarDirecto } from "@/lib/server/acciones/directo";
import { CierreActa } from "./CierreActa";
import { ICONO_DIRECTO, NOMBRE_DIRECTO, descripcion, marcador } from "./modelo";
import { PanelEvento } from "./PanelEvento";
import s from "./Directo.module.css";

const TIPOS: TipoDirecto[] = ["gol", "tarjeta_amarilla", "tarjeta_roja", "cambio", "nota"];
const REINTENTO_MS = 20_000;
/** Cada cuánto se trae lo que haya apuntado el otro móvil (delegado y míster a la vez). */
const REFRESCO_MS = 10_000;

const reloj2 = (n: number) => String(n).padStart(2, "0");
const almacen = () => (typeof window === "undefined" ? null : window.localStorage);

/**
 * Libreta del partido en directo: apuntes del delegado para cerrar el acta con el árbitro.
 * Cada toque se ve al momento y va a una cola en el móvil; la cola se envía en cuanto hay red.
 */
export default function AdminDirecto({ partidoId }: { partidoId: string | null }) {
  const { showConfirm } = useStudio();
  const [pantalla, setPantalla] = useState<PantallaDirecto | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Lo que ya está en el servidor. */
  const [servidor, setServidor] = useState<EventoDirecto[]>([]);
  const [relojServidor, setRelojServidor] = useState<RelojDirecto | null>(null);
  /** Lo pendiente de enviar; espejo de lo guardado en el móvil. */
  const [cola, setCola] = useState<OperacionDirecto[]>([]);
  const colaRef = useRef<OperacionDirecto[]>([]);
  const enviando = useRef(false);
  /** Sube con cada envío correcto: un refresco pedido antes de un envío llega viejo y se tira. */
  const envios = useRef(0);
  const [ahora, setAhora] = useState(() => Date.now());
  const [vista, setVista] = useState<"apuntar" | "cierre">("apuntar");
  const [panel, setPanel] = useState<{ evento: EventoDirecto; nuevo: boolean } | null>(null);
  /** Texto tal cual se teclea: se valida al empezar, no a cada tecla. */
  const [duracion, setDuracion] = useState("45");
  /** Por qué no se pudo enviar la cola la última vez; `null` si se envió. */
  const [errorEnvio, setErrorEnvio] = useState<string | null>(null);

  const guardarCola = useCallback(
    (ops: OperacionDirecto[]) => {
      colaRef.current = ops;
      setCola(ops);
      const a = almacen();
      if (a && partidoId) escribirCola(a, partidoId, ops);
    },
    [partidoId],
  );

  const sincronizar = useCallback(async () => {
    if (!partidoId || enviando.current || colaRef.current.length === 0) return;
    enviando.current = true;
    const lote = colaRef.current;
    try {
      const r = await enviarCola(lote, (ops) => aplicarDirecto(partidoId, ops));
      setErrorEnvio(r.error ?? null);
      if (r.enviadas > 0) {
        envios.current += 1;
        setServidor((prev) => aplicarLocal(prev, lote));
        const ultimoReloj = [...lote].reverse().find((o) => o.op === "reloj");
        if (ultimoReloj?.op === "reloj") setRelojServidor(ultimoReloj.reloj);
        // Lo apuntado mientras se enviaba va detrás del lote: se conserva.
        guardarCola(colaRef.current.slice(lote.length));
      }
    } finally {
      enviando.current = false;
    }
  }, [partidoId, guardarCola]);

  /** Trae lo del servidor (lo del otro móvil). La cola pendiente se sigue pintando encima. */
  const refrescar = useCallback(async () => {
    if (!partidoId || enviando.current) return;
    const marca = envios.current;
    try {
      const r = await cargarDirecto(partidoId);
      if (!r.ok || enviando.current || marca !== envios.current) return;
      setServidor(r.datos.eventos);
      setRelojServidor(r.datos.reloj);
    } catch {
      // Sin red: se queda lo que hay y se reintenta en el siguiente refresco.
    }
  }, [partidoId]);

  useEffect(() => {
    if (!partidoId) return;
    let vivo = true;
    void cargarDirecto(partidoId)
      .then((r) => {
        if (!vivo) return;
        if (!r.ok) return setError(r.error);
        setPantalla(r.datos);
        setServidor(r.datos.eventos);
        setRelojServidor(r.datos.reloj);
        setDuracion(String(r.datos.reloj.duracionParte));
        const a = almacen();
        guardarCola(a ? leerCola(a, partidoId) : []);
        void sincronizar();
      })
      .catch(() => {
        // Sin red al abrir: si había cola en el móvil, al menos que no se pierda.
        if (vivo) setError("No se pudo conectar con el Studio. Abre el directo con cobertura.");
      });
    return () => {
      vivo = false;
    };
  }, [partidoId, guardarCola, sincronizar]);

  useEffect(() => {
    const t = setInterval(() => setAhora(Date.now()), 1000);
    const r = setInterval(() => void sincronizar(), REINTENTO_MS);
    const f = setInterval(() => void refrescar(), REFRESCO_MS);
    const enLinea = () => void sincronizar().then(refrescar);
    const alVolver = () => {
      if (document.visibilityState === "visible") void sincronizar().then(refrescar);
    };
    window.addEventListener("online", enLinea);
    document.addEventListener("visibilitychange", alVolver);
    return () => {
      clearInterval(t);
      clearInterval(r);
      clearInterval(f);
      window.removeEventListener("online", enLinea);
      document.removeEventListener("visibilitychange", alVolver);
    };
  }, [sincronizar, refrescar]);

  if (!partidoId) {
    return (
      <EmptyState
        title="Abre el directo desde la ficha del partido"
        detail="En Liga → Partidos, toca nuestro partido y pulsa «Directo»."
      />
    );
  }
  if (error) return <ErrorState title="No se pudo abrir el directo" detail={error} />;
  if (!pantalla || !relojServidor) {
    return <LoadingState title="Abriendo el directo…" shape="scoreboard" />;
  }

  const eventos = aplicarLocal(servidor, cola);
  const ultimoReloj = [...cola].reverse().find((o) => o.op === "reloj");
  const reloj = ultimoReloj?.op === "reloj" ? ultimoReloj.reloj : relojServidor;
  const m = marcador(pantalla.partido, eventos);
  const seg = segundosParte(reloj, ahora);
  const pausado = reloj.pausaDesde !== null;
  const dobles = repetidos(eventos);

  function encolar(op: OperacionDirecto) {
    const pendientes = enviando.current
      ? [...colaRef.current, op]
      : compactar([...colaRef.current, op]);
    guardarCola(pendientes);
    void sincronizar();
  }

  function moverReloj(accion: AccionReloj) {
    const minutos = Math.trunc(Number(duracion));
    const duracionParte = minutos >= DURACION_PARTE_MIN && minutos <= DURACION_PARTE_MAX ? minutos : reloj.duracionParte;
    if (accion === "empezar") setDuracion(String(duracionParte));
    const base = accion === "empezar" ? { ...reloj, duracionParte } : reloj;
    const siguiente = avanzarReloj(base, accion, Date.now());
    if (siguiente !== base) encolar({ op: "reloj", reloj: siguiente });
  }

  function nuevo(tipo: TipoDirecto) {
    const ahoraMismo = minutoActual(reloj, Date.now());
    const parte = ahoraMismo?.parte ?? (reloj.estado === "segunda" || reloj.estado === "final" ? 2 : 1);
    setPanel({
      nuevo: true,
      evento: {
        id: crypto.randomUUID(),
        tipo,
        lado: "propio",
        propia: false,
        parte,
        minuto: ahoraMismo?.minuto ?? null,
        jugadorId: null,
        jugadorSaleId: null,
        dorsal: null,
        dorsalSale: null,
        nota: "",
      },
    });
  }

  const pendientes = cola.length;

  return (
    <div className={s.pantalla}>
      <header className={s.cabecera}>
        <div className={s.marcador} aria-label="Marcador">
          <span>{pantalla.partido.local}</span>
          <strong>
            {m.local} – {m.visitante}
          </strong>
          <span>{pantalla.partido.visitante}</span>
        </div>
        <div className={s.reloj}>
          <span className={s.parte}>
            {
              {
                previo: "Sin empezar",
                primera: "1ª parte",
                descanso: "Descanso",
                segunda: "2ª parte",
                final: "Final",
              }[reloj.estado]
            }
          </span>
          <span className={s.tiempo} aria-label="Cronómetro" data-pausado={pausado || undefined}>
            {reloj2(Math.floor(seg / 60))}:{reloj2(seg % 60)}
          </span>
          {(reloj.estado === "primera" || reloj.estado === "segunda") && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => moverReloj(pausado ? "seguir" : "pausa")}
              aria-label={pausado ? "Seguir el cronómetro" : "Parar el cronómetro"}
            >
              {pausado ? "▶" : "⏸"}
            </Button>
          )}
        </div>
        <div className={s.accionesReloj}>
          {reloj.estado === "previo" && (
            <>
              <div className={s.duracion}>
                <Field
                  label="Minutos por parte"
                  type="number"
                  inputMode="numeric"
                  min={DURACION_PARTE_MIN}
                  max={DURACION_PARTE_MAX}
                  value={duracion}
                  onChange={(e) => setDuracion(e.target.value)}
                />
              </div>
              <Button size="sm" onClick={() => moverReloj("empezar")}>
                Empezar 1ª parte
              </Button>
            </>
          )}
          {reloj.estado === "primera" && (
            <Button size="sm" variant="secondary" onClick={() => moverReloj("descanso")}>
              Descanso
            </Button>
          )}
          {reloj.estado === "descanso" && (
            <Button size="sm" onClick={() => moverReloj("segunda")}>
              Empezar 2ª parte
            </Button>
          )}
          {reloj.estado === "segunda" && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => showConfirm("¿Dar el partido por terminado?", () => moverReloj("final"))}
            >
              Final
            </Button>
          )}
        </div>
        {pendientes > 0 && (
          <p className={s.pendiente} role="status">
            Pendiente de enviar ({pendientes})
            {errorEnvio &&
              (errorEnvio === "Sin conexión"
                ? " · Sin conexión: se envía solo al volver la señal. Si tienes señal, vuelve a entrar en el Studio."
                : ` · ${errorEnvio}`)}
          </p>
        )}
      </header>

      <div className={s.vistas} role="tablist" aria-label="Vista">
        <button
          type="button"
          role="tab"
          aria-selected={vista === "apuntar"}
          onClick={() => setVista("apuntar")}
        >
          Apuntar
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={vista === "cierre"}
          onClick={() => setVista("cierre")}
        >
          Para cerrar el acta
        </button>
      </div>

      {vista === "apuntar" ? (
        <>
          <div className={s.botones}>
            {TIPOS.map((t) => (
              <button key={t} type="button" className={s.botonEvento} data-tipo={t} onClick={() => nuevo(t)}>
                <span aria-hidden>{ICONO_DIRECTO[t]}</span>
                {NOMBRE_DIRECTO[t]}
              </button>
            ))}
          </div>
          {eventos.length === 0 ? (
            <p className={s.nota}>Toca un botón para apuntar lo que pase, o «Nota» para escribir lo que quieras.</p>
          ) : (
            <ol className={s.lista} aria-label="Lo apuntado">
              {[...eventos].reverse().map((e) => (
                <li key={e.id} data-lado={e.lado}>
                  <button type="button" onClick={() => setPanel({ evento: e, nuevo: false })}>
                    <span className={s.minuto}>
                      {etiquetaMinuto(e.parte, e.minuto, reloj.duracionParte) || "—"}
                    </span>
                    <span aria-hidden>{ICONO_DIRECTO[e.tipo]}</span>
                    <span className={s.texto}>
                      {e.tipo === "nota" ? (
                        descripcion(e, pantalla.jugadores)
                      ) : (
                        <>
                          <span className={s.lado}>{e.lado === "propio" ? "Nosotros" : "Rival"}</span>{" "}
                          {NOMBRE_DIRECTO[e.tipo]} · {descripcion(e, pantalla.jugadores)}
                        </>
                      )}
                      {dobles.has(e.id) && <span className={s.repetido}> ¿Repetido?</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </>
      ) : (
        <CierreActa pantalla={{ ...pantalla, reloj }} eventos={eventos} />
      )}

      {panel && (
        <PanelEvento
          key={panel.evento.id}
          inicial={panel.evento}
          nuevo={panel.nuevo}
          jugadores={pantalla.jugadores}
          duracion={reloj.duracionParte}
          onCerrar={() => setPanel(null)}
          onGuardar={(evento) => {
            const guardar = () => {
              encolar({ op: "guardar", evento });
              setPanel(null);
            };
            const doble = posibleDuplicado(evento, eventos);
            if (!doble) return guardar();
            const lado = doble.lado === "propio" ? "Nosotros" : "Rival";
            const minuto = etiquetaMinuto(doble.parte, doble.minuto, reloj.duracionParte) || "—";
            showConfirm(
              `Parece que ya está apuntado: ${minuto} · ${lado} · ${NOMBRE_DIRECTO[doble.tipo]} · ${descripcion(doble, pantalla.jugadores)}. ¿Guardarlo igualmente?`,
              guardar,
            );
          }}
          onBorrar={(id) =>
            showConfirm("¿Borrar este apunte?", () => {
              encolar({ op: "borrar", id });
              setPanel(null);
            })
          }
        />
      )}
    </div>
  );
}
