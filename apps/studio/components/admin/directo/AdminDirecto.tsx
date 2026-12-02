"use client";
import { DURACION_PARTE_MAX, DURACION_PARTE_MIN, type TipoDirecto } from "@santiso/domain";
import { useCallback, useEffect, useRef, useState } from "react";
import { useStudio } from "@/components/studio/StudioContext";
import { Button } from "@/components/ui/foundation/Button";
import { Field } from "@/components/ui/foundation/Fields";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/foundation/States";
import { aplicarLocal, escribirCola, leerCola } from "@/lib/directo/cola";
import {
  ejecutarPaso,
  revisionSiguiente,
  type PasoReloj,
  etiquetaMinuto,
  minutoActual,
  segundosParte,
  type AccionReloj,
  type RelojDirecto,
} from "@/lib/directo/reloj";
import { posibleDuplicado, repetidos } from "@/lib/directo/duplicados";
import type { EventoDirecto, OperacionDirecto, PantallaDirecto } from "@/lib/directo/tipos";
import { aplicarDirecto, cargarDirecto, refrescarDirecto } from "@/lib/server/acciones/directo";
import { CierreActa } from "./CierreActa";
import { ICONO_DIRECTO, NOMBRE_DIRECTO, descripcion, marcador } from "./modelo";
import { PanelEvento } from "./PanelEvento";
import s from "./Directo.module.css";

interface PasoConfirmado {
  anterior: RelojDirecto;
  siguiente: RelojDirecto;
  paso: PasoReloj;
  firma: string;
}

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
  const { showConfirm, acceso } = useStudio();
  const claveCopia = JSON.stringify([
    "santiso:directo:snap",
    acceso?.rol,
    acceso?.nombre,
    partidoId,
  ]);
  const [pantalla, setPantalla] = useState<PantallaDirecto | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Lo que ya está en el servidor. */
  const [servidor, setServidor] = useState<EventoDirecto[]>([]);
  const [relojServidor, setRelojServidor] = useState<RelojDirecto | null>(null);
  /** Lo pendiente de enviar; espejo de lo guardado en el móvil. */
  const [cola, setCola] = useState<OperacionDirecto[]>([]);
  const colaRef = useRef<OperacionDirecto[]>([]);
  const montado = useRef(false);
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

  const [conflicto, setConflicto] = useState(false);
  const bloqueado = useRef(false);
  const reintentarDesde = useRef(0);
  const [ultimoPaso, setUltimoPaso] = useState<PasoConfirmado | null>(null);
  const [ajuste, setAjuste] = useState("");
  const [nota, setNota] = useState("");
  const momentoNota = useRef<Pick<EventoDirecto, "parte" | "minuto"> | null>(null);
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
    if (!partidoId || enviando.current || bloqueado.current || Date.now() < reintentarDesde.current)
      return;
    enviando.current = true;
    try {
      while (colaRef.current.length) {
        const op = colaRef.current[0]!;
        const r = await aplicarDirecto(partidoId, [op]);
        if (!montado.current) break;
        if (!r.ok) {
          setErrorEnvio(r.error);
          reintentarDesde.current = Date.now() + REINTENTO_MS;
          break;
        }
        envios.current++;
        setServidor(r.datos.eventos);
        setRelojServidor(r.datos.reloj);
        setErrorEnvio(null);
        if (!r.datos.aplicadas) {
          bloqueado.current = true;
          setConflicto(true);
          break;
        }
        if (op.op === "reloj")
          setUltimoPaso(
            op.comando && op.comando.accion !== "deshacer" && op.base && r.datos.firma
              ? { firma: r.datos.firma, paso: op.comando, anterior: op.base, siguiente: op.reloj }
              : null,
          );
        guardarCola(colaRef.current.slice(1));
      }
    } catch {
      setErrorEnvio("Sin conexión");
      reintentarDesde.current = Date.now() + REINTENTO_MS;
    } finally {
      enviando.current = false;
    }
  }, [partidoId, guardarCola]);

  /** Trae lo del servidor (lo del otro móvil). La cola pendiente se sigue pintando encima. */
  const refrescar = useCallback(async () => {
    if (!partidoId || enviando.current || document.hidden) return;
    const marca = envios.current;
    try {
      const r = await refrescarDirecto(partidoId);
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
    montado.current = true;
    function abrir(datos: PantallaDirecto) {
      try {
        const paso = JSON.parse(
          sessionStorage.getItem(claveCopia + ":paso") ?? "null",
        ) as PasoConfirmado | null;
        setUltimoPaso(paso?.siguiente?.revision === datos.reloj.revision ? paso : null);
      } catch {
        setUltimoPaso(null);
      }
      setPantalla(datos);
      setServidor(datos.eventos);
      setRelojServidor(datos.reloj);
      setDuracion(String(datos.reloj.duracionParte));
      guardarCola(leerCola(localStorage, datos.partido.id));
      void sincronizar();
    }
    void cargarDirecto(partidoId)
      .then((r) => {
        if (!vivo) return;
        if (!r.ok) return setError(r.error);
        abrir(r.datos);
      })
      .catch(() => {
        if (!vivo) return;
        try {
          const copia = JSON.parse(
            sessionStorage.getItem(claveCopia) ?? "null",
          ) as PantallaDirecto | null;
          if (copia?.partido.id === partidoId) return abrir(copia);
        } catch {
          /* Copia ilegible. */
        }
        setError("Abre el directo una vez con cobertura.");
      });
    return () => {
      vivo = false;
      montado.current = false;
    };
  }, [partidoId, guardarCola, sincronizar, claveCopia]);

  useEffect(() => {
    if (pantalla && relojServidor) {
      sessionStorage.setItem(claveCopia + ":paso", JSON.stringify(ultimoPaso));
      sessionStorage.setItem(
        claveCopia,
        JSON.stringify({ ...pantalla, reloj: relojServidor, eventos: servidor }),
      );
    }
  }, [pantalla, relojServidor, servidor, claveCopia, ultimoPaso]);

  useEffect(() => {
    const t = setInterval(() => setAhora(Date.now()), 1000);
    const r = setInterval(() => void sincronizar(), REINTENTO_MS);
    const f = setInterval(() => {
      if (!document.hidden && (relojServidor?.estado !== "final" || colaRef.current.length))
        void refrescar();
    }, REFRESCO_MS);
    const enLinea = () => {
      reintentarDesde.current = 0;
      void sincronizar().then(refrescar);
    };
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
  }, [sincronizar, refrescar, relojServidor?.estado]);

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
    guardarCola([...colaRef.current, op]);
    void sincronizar();
  }

  function moverReloj(accion: AccionReloj) {
    const minutos = Math.trunc(Number(duracion));
    const duracionParte =
      minutos >= DURACION_PARTE_MIN && minutos <= DURACION_PARTE_MAX
        ? minutos
        : reloj.duracionParte;
    if (accion === "empezar") setDuracion(String(duracionParte));
    enviarPaso({
      accion,
      instante: Date.now(),
      minutos: accion === "empezar" ? duracionParte : undefined,
    });
  }
  function enviarPaso(comando: PasoReloj) {
    const siguiente = ejecutarPaso(reloj, comando);
    if (siguiente) encolar({ op: "reloj", base: reloj, comando, reloj: siguiente });
  }

  function momentoApunte(): Pick<EventoDirecto, "parte" | "minuto"> {
    return (
      minutoActual(reloj, Date.now()) ?? { parte: reloj.estado === "final" ? 2 : 1, minuto: null }
    );
  }

  function nuevo(tipo: TipoDirecto, texto?: string) {
    const momento = texto && momentoNota.current ? momentoNota.current : momentoApunte();
    const evento: EventoDirecto = {
      id: crypto.randomUUID(),
      tipo,
      lado: "propio",
      propia: false,
      ...momento,
      jugadorId: null,
      jugadorSaleId: null,
      dorsal: null,
      dorsalSale: null,
      nota: texto ?? "",
    };
    if (texto) {
      encolar({ op: "guardar", base: null, evento });
      momentoNota.current = null;
      setNota("");
    } else setPanel({ nuevo: true, evento });
  }

  const pendientes = cola.length;
  const local = conflicto ? cola[0] : undefined;
  const remoto =
    local?.op === "reloj"
      ? relojServidor
      : servidor.find((e) => e.id === (local?.op === "guardar" ? local.evento.id : local?.id));
  function version(valor?: EventoDirecto | RelojDirecto | null) {
    if (!valor) return "Apunte borrado o inexistente";
    if ("estado" in valor)
      return (
        valor.estado +
        " · " +
        Math.floor(segundosParte(valor, ahora) / 60) +
        " min" +
        (valor.pausaDesde !== null ? " · En pausa" : "")
      );
    return [
      NOMBRE_DIRECTO[valor.tipo],
      valor.tipo === "nota" ? "" : valor.lado,
      valor.parte + "ª parte",
      etiquetaMinuto(valor.parte, valor.minuto, reloj.duracionParte),
      descripcion(valor, pantalla!.jugadores),
    ]
      .filter(Boolean)
      .join(" · ");
  }
  function resolver(conservar: boolean) {
    if (!local) return;
    const resto = colaRef.current.slice(1);
    if (conservar && local.op === "guardar")
      resto.unshift({ ...local, base: servidor.find((e) => e.id === local.evento.id) ?? null });
    if (conservar && local.op === "borrar" && remoto && "tipo" in remoto)
      resto.unshift({ ...local, base: remoto });
    guardarCola(resto);
    bloqueado.current = false;
    setConflicto(false);
    void sincronizar();
  }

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
              onClick={() =>
                showConfirm("¿Dar el partido por terminado?", () => moverReloj("final"))
              }
            >
              Final
            </Button>
          )}
        </div>
        {(reloj.estado === "primera" || reloj.estado === "segunda") && (
          <div className={s.ajuste}>
            <Field
              label="Minuto del partido"
              type="number"
              value={ajuste}
              onChange={(e) => setAjuste(e.target.value)}
            />
            <Button
              size="sm"
              disabled={
                !ejecutarPaso(reloj, {
                  accion: "ajustar",
                  instante: ahora,
                  minutos: Number(ajuste),
                }) || !Number.isInteger(Number(ajuste))
              }
              onClick={() =>
                enviarPaso({ accion: "ajustar", instante: Date.now(), minutos: Number(ajuste) })
              }
            >
              Ajustar minuto
            </Button>
          </div>
        )}
        {ultimoPaso && pendientes === 0 && ultimoPaso.siguiente.revision === reloj.revision && (
          <Button
            variant="secondary"
            onClick={() => {
              const instante = Date.now();
              encolar({
                op: "reloj",
                base: reloj,
                reloj: { ...ultimoPaso.anterior, revision: revisionSiguiente(reloj, instante) },
                comando: {
                  accion: "deshacer",
                  instante,
                  anterior: ultimoPaso.anterior,
                  paso: ultimoPaso.paso,
                  firma: ultimoPaso.firma,
                },
              });
            }}
          >
            Deshacer cambio de reloj
          </Button>
        )}
        {local && (
          <section className={s.conflicto} aria-label="Conflicto de libreta">
            <h3>Revisar cambio pendiente</h3>
            <p>
              Este móvil ·{" "}
              {local.op === "borrar"
                ? "Borrar " + version(local.base)
                : version(local.op === "guardar" ? local.evento : local.reloj)}
            </p>
            <p>Studio · {version(remoto)}</p>
            <Button onClick={() => resolver(false)}>Conservar versión de Studio</Button>
            {local.op !== "reloj" && (
              <Button onClick={() => resolver(true)}>
                {local.op === "guardar" && local.base && !remoto
                  ? "Volver a crear mi apunte"
                  : "Aplicar mi cambio"}
              </Button>
            )}
          </section>
        )}
        {pendientes > 0 && (
          <p className={s.pendiente} role="status">
            Pendiente en este móvil ({pendientes})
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
              <button
                key={t}
                type="button"
                className={s.botonEvento}
                data-tipo={t}
                onClick={() => nuevo(t)}
              >
                <span aria-hidden>{ICONO_DIRECTO[t]}</span>
                {NOMBRE_DIRECTO[t]}
              </button>
            ))}
          </div>
          <form
            className={s.notaRapida}
            onSubmit={(e) => {
              e.preventDefault();
              if (nota.trim()) nuevo("nota", nota.trim());
            }}
          >
            <Field
              label="Nota rápida"
              maxLength={500}
              value={nota}
              onChange={(e) => {
                if (!nota) momentoNota.current = momentoApunte();
                setNota(e.target.value);
              }}
            />
            <Button type="submit" disabled={!nota.trim()}>
              Apuntar nota
            </Button>
          </form>
          {eventos.length === 0 ? (
            <p className={s.nota}>
              Toca un botón para apuntar lo que pase, o «Nota» para escribir lo que quieras.
            </p>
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
                          <span className={s.lado}>
                            {e.lado === "propio" ? "Nosotros" : "Rival"}
                          </span>{" "}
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
              encolar({ op: "guardar", evento, base: panel.nuevo ? null : panel.evento });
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
              encolar({ op: "borrar", id, base: panel.evento });
              setPanel(null);
            })
          }
        />
      )}
    </div>
  );
}
