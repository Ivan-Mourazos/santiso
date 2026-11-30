"use client";

import { startTransition, useState, ViewTransition } from "react";
import type { Posicion } from "@santiso/domain";
import { Camiseta } from "@/components/cartel2/Camiseta";
import { Button } from "@/components/ui/foundation/Button";
import { Dialog } from "@/components/ui/foundation/Dialog";
import { Select } from "@/components/ui/foundation/Fields";
import {
  cambiarSistema,
  completar,
  afinidad,
  huecosDe,
  ponerEnHueco,
  quitarDeHueco,
  SISTEMAS,
  type Colocacion,
  type Sistema,
} from "@/lib/cartel2/tactica";
import s from "./EditorTactico.module.css";

export interface JugadorTactico {
  id: string;
  nombre: string;
  dorsal: number | null;
  posicion: Posicion | null;
  posicionesConocidas?: string[];
}

const LINEA = { POR: "Portero", DEF: "Defensa", MED: "Medio", DEL: "Delantero" } as const;

/** En 4-4-2 abre ligeramente los medios para que los centrales no pisen el círculo central. */
function posicionEnCampo(sistema: Sistema, indice: number, x: number, y: number) {
  if (sistema !== "4-4-2") return { x, y };
  if (indice === 5) return { x: 12, y };
  if (indice === 6) return { x: 33, y };
  if (indice === 7) return { x: 67, y };
  if (indice === 8) return { x: 88, y };
  return { x, y };
}

function Opcion({ j, onElegir }: { j: JugadorTactico; onElegir: (id: string) => void }) {
  return (
    <li>
      <button type="button" className={s.opcion} onClick={() => onElegir(j.id)}>
        <span className={s.opcionDorsal}>{j.dorsal ?? "—"}</span>
        <span>{j.nombre}</span>
      </button>
    </li>
  );
}

/**
 * El once en el campo, como en las apps de fantasy: se elige el sistema, se toca un hueco y se
 * elige quién va; tocando a uno ya colocado se cambia por otro o se quita. Sin arrastrar.
 * `jugadores` son todos los que se pueden poner (titulares y banco); quién entra o sale del
 * once lo decide quien recibe `onCambio`. Con `onCapitan`, al tocar a uno colocado se le
 * puede dar o quitar la capitanía (la «C» sobre su camiseta).
 */
export function EditorTactico({
  jugadores,
  colocacion,
  onCambio,
  soloLectura = false,
  modoOnce = false,
  capitanId = null,
  onCapitan,
  onQuitar,
}: {
  jugadores: JugadorTactico[];
  colocacion: Colocacion;
  onCambio: (c: Colocacion) => void;
  soloLectura?: boolean;
  modoOnce?: boolean;
  capitanId?: string | null;
  onCapitan?: (jugadorId: string) => void;
  onQuitar?: (id: string, c: Colocacion) => void;
}) {
  const [cambiar, setCambiar] = useState(false);
  const [elegido, setElegido] = useState<number | null>(null);
  const porId = new Map(jugadores.map((j) => [j.id, j]));
  const puntos = huecosDe(colocacion.sistema);
  const ocupante = elegido === null ? null : (colocacion.huecos[elegido] ?? null);
  const fuera = jugadores.filter((j) => !colocacion.huecos.includes(j.id));
  if (modoOnce && elegido !== null)
    fuera.sort((a, b) => afinidad(puntos[elegido]!, a) - afinidad(puntos[elegido]!, b));
  const enCampo = jugadores.filter((j) => colocacion.huecos.includes(j.id) && j.id !== ocupante);

  function elegir(jugadorId: string) {
    if (elegido === null) return;
    onCambio({ ...colocacion, huecos: ponerEnHueco(colocacion.huecos, elegido, jugadorId) });
    setElegido(null);
  }

  function quitar() {
    if (elegido === null) return;
    onCambio({ ...colocacion, huecos: quitarDeHueco(colocacion.huecos, elegido) });
    setElegido(null);
  }

  function sistema(nuevo: Sistema) {
    onCambio({ sistema: nuevo, huecos: cambiarSistema(colocacion.huecos, nuevo, jugadores) });
  }

  return (
    <section className={s.editor} aria-label="Once en el campo">
      {modoOnce ? (
        <div className={s.barraSistema}>
          <div className={s.carrilSistemas} role="group" aria-label="Sistema">
            {SISTEMAS.map((x) => (
              <button
                key={x}
                type="button"
                disabled={soloLectura}
                aria-pressed={x === colocacion.sistema}
                onClick={() => startTransition(() => sistema(x))}
              >
                {x === colocacion.sistema && (
                  <ViewTransition
                    name="indicador-sistema-once"
                    share="indicador-subnav"
                    default="none"
                  >
                    <span className={s.sistemaIndicador} aria-hidden="true" />
                  </ViewTransition>
                )}
                <span>{x}</span>
              </button>
            ))}
          </div>
          <Button
            variant="secondary"
            size="sm"
            disabled={soloLectura}
            onClick={() =>
              onCambio({
                ...colocacion,
                huecos: completar(colocacion.sistema, colocacion.huecos, jugadores),
              })
            }
          >
            Autocompletar 11
          </Button>
        </div>
      ) : (
        <Select
          label="Sistema"
          value={colocacion.sistema}
          disabled={soloLectura}
          onChange={(e) => sistema(e.target.value as Sistema)}
        >
          {SISTEMAS.map((x) => (
            <option key={x} value={x}>
              {x}
            </option>
          ))}
        </Select>
      )}

      <div className={s.campo}>
        <div className={s.medio} />
        <div className={s.circulo} />
        <div className={`${s.area} ${s.arriba}`} />
        <div className={s.area} />
        {puntos.map((p, i) => {
          const id = colocacion.huecos[i] ?? null;
          const j = id ? porId.get(id) : undefined;
          const nombre = j?.nombre ?? "";
          const pos = posicionEnCampo(colocacion.sistema, i, p.x, p.y);
          return (
            <button
              key={i}
              type="button"
              className={s.hueco}
              style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
              data-vacio={!j || undefined}
              disabled={soloLectura}
              onClick={() => {
                setCambiar(false);
                if (modoOnce && ocupante && elegido !== null && elegido !== i) {
                  onCambio({ ...colocacion, huecos: ponerEnHueco(colocacion.huecos, i, ocupante) });
                  setElegido(null);
                } else setElegido(elegido === i ? null : i);
              }}
              aria-pressed={modoOnce && id ? elegido === i : undefined}
              aria-label={
                j
                  ? `${LINEA[p.linea]}: ${nombre}${id === capitanId ? " (capitán)" : ""}. Cambiar`
                  : `${LINEA[p.linea]}: vacío. Elegir jugador`
              }
            >
              {j ? (
                <Camiseta
                  className={s.camiseta}
                  dorsal={j.dorsal === null ? "" : String(j.dorsal)}
                  portero={i === 0}
                />
              ) : (
                <span className={s.mas} aria-hidden="true">
                  +
                </span>
              )}
              {j && id === capitanId && (
                <span className={s.capitan} aria-hidden="true">
                  C
                </span>
              )}
              <span className={s.nombre}>{j ? nombre : p.linea}</span>
            </button>
          );
        })}
      </div>

      {modoOnce && ocupante && !cambiar && (
        <div role="group" aria-label="Titular seleccionado" className={s.accionesTitular}>
          <strong>{porId.get(ocupante)?.nombre}</strong>
          {onCapitan && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                onCapitan(ocupante);
                setElegido(null);
              }}
            >
              {ocupante === capitanId ? "Quitar capitanía" : "Hacer capitán"}
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={quitar}>
            Al banco
          </Button>
          {onQuitar && elegido !== null && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                onQuitar(ocupante, {
                  ...colocacion,
                  huecos: quitarDeHueco(colocacion.huecos, elegido),
                });
                setElegido(null);
              }}
            >
              Quitar
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={() => setCambiar(true)}>
            Cambiar jugador
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setElegido(null)}>
            Cancelar
          </Button>
        </div>
      )}
      <Dialog
        open={elegido !== null && (!modoOnce || !ocupante || cambiar)}
        onClose={() => setElegido(null)}
        title={
          elegido === null
            ? ""
            : ocupante
              ? `Cambiar a ${porId.get(ocupante)?.nombre ?? ""}`
              : `${LINEA[puntos[elegido]!.linea]}: elegir jugador`
        }
        mobilePresentation="sheet"
        footer={
          ocupante ? (
            <>
              {onCapitan && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    onCapitan(ocupante);
                    setElegido(null);
                  }}
                >
                  {ocupante === capitanId ? "Quitar capitanía" : "Hacer capitán"}
                </Button>
              )}
              <Button variant="secondary" onClick={quitar}>
                Quitar del campo
              </Button>
            </>
          ) : undefined
        }
      >
        {fuera.length > 0 && (
          <>
            <p className={s.grupo}>{ocupante ? "Entra" : "Sin colocar"}</p>
            <ul className={s.opciones}>
              {fuera.map((j) => (
                <Opcion key={j.id} j={j} onElegir={elegir} />
              ))}
            </ul>
          </>
        )}
        {enCampo.length > 0 && (
          <>
            <p className={s.grupo}>Cambiar de sitio con</p>
            <ul className={s.opciones}>
              {enCampo.map((j) => (
                <Opcion key={j.id} j={j} onElegir={elegir} />
              ))}
            </ul>
          </>
        )}
      </Dialog>
    </section>
  );
}
