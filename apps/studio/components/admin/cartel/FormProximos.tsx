/**
 * components/admin/cartel/FormProximos.tsx
 * Form panel for the "Próximos Encontros" template.
 */

import { FileTrigger } from "@/components/ui/foundation/FileTrigger";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/foundation/Button";
import { Field, Select } from "@/components/ui/foundation/Fields";
import type { NextMatch } from "@/lib/cartel/types";
import { huecoProximo } from "@/lib/jornada/proximos";
import { pendienteDe } from "@/lib/cartel2/axenda";
import { elegirAxenda } from "@/lib/cartel2/seleccion-axenda";
import { Toggle, type SelectorMatch } from "./Common";
import styles from "./Formularios.module.css";
import { Collapsible } from "@/components/ui/foundation/Collapsible";
import type { FormState } from "./types";

function normalizeText(value: string) {
  return (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function categoriaKey(value: string) {
  const normalized = normalizeText(value);
  if (normalized.startsWith("sen")) return "sen";
  if (normalized.startsWith("fem")) return "fem";
  if (normalized.startsWith("vet")) return "vet";
  return normalized.slice(0, 3);
}

function tituloPartido(m: NextMatch) {
  const fecha = m.fecha ? m.fecha.split("-").reverse().slice(0, 2).join("/") : "Sin fecha";
  return [
    m.categoria,
    m.rival || "Sin rival",
    `${fecha}${m.hora ? ` ${m.hora}` : ""}`,
    pendienteDe(m) ? "Por confirmar" : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

interface Props {
  form: FormState;
  set: <K extends keyof FormState>(k: K, v: FormState[K]) => void;
  updateMatch: (i: number, patch: Partial<NextMatch>) => void;
  handleMatchRivalFile?: (i: number, file: File | null) => void;
  equipos: { id: string; nombre: string; escudo_url: string; categoria?: string }[];
  dbMatches: SelectorMatch[];
  /** Abierto desde «Jornada»: rellena solo en cuanto llega la lista, una vez. */
  rellenarAlAbrir?: boolean;
}

export const FormProximos: React.FC<Props> = ({
  form,
  set,
  updateMatch,
  handleMatchRivalFile,
  equipos,
  dbMatches,
  rellenarAlAbrir = false,
}) => {
  const [aviso, setAviso] = useState("");
  const lista = useRef<HTMLDivElement>(null);
  // Tras mover o quitar, qué tarjeta queda abierta en el móvil y qué botón recibe el foco.
  const tras = useRef<{ abrir: number | null; foco: string | null } | null>(null);
  // Se rellena solo con los partidos de la federación al abrir desde Jornada o si está vacío.
  const pendienteRef = useRef(rellenarAlAbrir || !form.matches.some((m) => m.rival));

  const handleAutoFill = () => {
    const elegidos = elegirAxenda(dbMatches, new Date());
    const conRival = elegidos.filter((m) => m.rival).length;
    if (conRival === 0) {
      setAviso("No hay partidos pendientes del Santiso con fecha. Revisa las horas en Calendario.");
      return;
    }
    setAviso(conRival === 1 ? "Un solo encuentro esta semana: la portada se adapta a él." : "");
    set("matches", elegidos);
  };

  /** Mueve un partido: el orden es el de la portada y el de las láminas del carrusel. */
  const mover = (i: number, j: number) => {
    if (j < 0 || j >= form.matches.length) return;
    const nuevos = [...form.matches];
    [nuevos[i], nuevos[j]] = [nuevos[j]!, nuevos[i]!];
    // Al llegar a un extremo, el botón pulsado se desactiva: el foco pasa al otro.
    const accion = j < i ? (j === 0 ? "bajar" : "subir") : j === nuevos.length - 1 ? "subir" : "bajar";
    tras.current = { abrir: j, foco: `${accion}-${j}` };
    set("matches", nuevos);
  };
  const quitar = (i: number) => {
    tras.current = { abrir: null, foco: null };
    set(
      "matches",
      form.matches.filter((_, n) => n !== i),
    );
  };
  // Las tarjetas van por posición: al mover, la abierta sigue al partido y no a la posición.
  useLayoutEffect(() => {
    const pendiente = tras.current;
    const nodo = lista.current;
    if (!pendiente || !nodo) return;
    tras.current = null;
    const plegables = [...nodo.querySelectorAll<HTMLDetailsElement>(":scope > details")];
    plegables.forEach((d, n) => {
      d.open = n === pendiente.abrir;
    });
    if (pendiente.foco)
      nodo.querySelector<HTMLButtonElement>(`[data-accion="${pendiente.foco}"]`)?.focus();
  }, [form.matches]);

  const sinRival = !form.matches.some((m) => m.rival.trim());

  // La ref se vacía al rellenar, no antes: en desarrollo React ejecuta el efecto dos veces.
  useEffect(() => {
    if (!pendienteRef.current || dbMatches.length === 0) return;
    const temporizador = window.setTimeout(() => {
      pendienteRef.current = false;
      handleAutoFill();
    }, 0);
    return () => window.clearTimeout(temporizador);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al llegar la lista
  }, [dbMatches]);

  return (
    <>
      {aviso && (
        <p role="status" className={styles.nota}>
          {aviso}
        </p>
      )}
      {sinRival && dbMatches.length > 0 && (
        <Button variant="secondary" onClick={handleAutoFill}>
          Poner los partidos de esta semana
        </Button>
      )}
      <div ref={lista} className={styles.listaPartidos}>
        {form.matches.map((m, i) => (
          <Collapsible key={i} grupo="axenda-partidos" partido titulo={tituloPartido(m)}>
            <div className={styles.tarjetaPartido}>
              <div className={styles.cabeceraPartido}>
                <h5 className={styles.seccion}>Partido {i + 1}</h5>
                {pendienteDe(m) && <span className={styles.porConfirmar}>{pendienteDe(m)}</span>}
              </div>

              <div className={styles.parejaAncha}>
                <div>
                  <Field
                    label={`Rival del partido ${i + 1}`}
                    list={`rival-list-${i}`}
                    placeholder="Nombre del rival…"
                    value={m.rival}
                    onChange={(e) => {
                      const val = e.target.value;
                      const found = equipos.find(
                        (eq) => eq.nombre.toLowerCase() === val.toLowerCase(),
                      );
                      updateMatch(i, {
                        rival: val,
                        ...(found ? { rivalEscudoUrl: found.escudo_url } : {}),
                      });
                    }}
                  />
                  <datalist id={`rival-list-${i}`}>
                    {equipos
                      .filter(
                        (e) => categoriaKey(e.categoria || "") === categoriaKey(m.categoria || ""),
                      )
                      .map((e) => (
                        <option key={e.id} value={e.nombre} />
                      ))}
                  </datalist>
                  <Collapsible titulo={`Escudo del partido ${i + 1}`}>
                    <div className={styles.escudo}>
                      <FileTrigger
                          accept="image/*"
                          onChange={(e) => {
                            if (e.target.files?.[0] && handleMatchRivalFile) {
                              handleMatchRivalFile(i, e.target.files[0]);
                            }
                          }}>
                        <svg
                          width="12"
                          height="12"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                        >
                          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12" />
                        </svg>
                        Subir escudo
            </FileTrigger>
                      {m.rivalEscudoUrl && (
                        // eslint-disable-next-line @next/next/no-img-element -- media local servida por el route handler
                        <img
                          className={styles.escudoImagen}
                          src={m.rivalEscudoUrl}
                          alt="Escudo del rival"
                        />
                      )}
                    </div>
                  </Collapsible>
                </div>
                <Select
                  label="Categoría"
                  value={m.categoria}
                  onChange={(e) =>
                    updateMatch(i, { categoria: e.target.value, rival: "", rivalEscudoUrl: "" })
                  }
                >
                  <option value="Senior">Sénior</option>
                  <option value="Veteranos">Veteranos</option>
                </Select>
              </div>

              <div className={styles.pareja}>
                <Field
                  label="Fecha"
                  type="date"
                  value={m.fecha}
                  onChange={(e) => updateMatch(i, { fecha: e.target.value })}
                />
                <Field
                  label="Hora"
                  type="time"
                  value={m.hora}
                  onChange={(e) => updateMatch(i, { hora: e.target.value })}
                />
              </div>

              <Field
                label="Campo o estadio"
                value={m.lugar || ""}
                placeholder="A Merced"
                onChange={(e) => updateMatch(i, { lugar: e.target.value })}
              />
              <div className={styles.pareja}>
                <Field
                  label={`Competición del partido ${i + 1}`}
                  value={m.competicion ?? ""}
                  onChange={(e) =>
                    updateMatch(i, { competicion: e.target.value, partidoId: undefined })
                  }
                />
                <Field
                  label={`Jornada del partido ${i + 1}`}
                  value={m.jornada ?? ""}
                  inputMode="numeric"
                  onChange={(e) => updateMatch(i, { jornada: e.target.value })}
                />
              </div>
              <Field
                label={`Localidad del partido ${i + 1}`}
                value={m.localidad ?? ""}
                onChange={(e) => updateMatch(i, { localidad: e.target.value })}
              />

              <div
                className={styles.campo}
                role="group"
                aria-label={`Localía del partido ${i + 1}`}
              >
                <span className={styles.etiqueta}>Localía</span>
                <div className={styles.interruptores}>
                  <Toggle
                    label="Local"
                    active={m.santisoSide === "left"}
                    onClick={() => updateMatch(i, { santisoSide: "left" })}
                  />
                  <Toggle
                    label="Visitante"
                    active={m.santisoSide === "right"}
                    onClick={() => updateMatch(i, { santisoSide: "right" })}
                  />
                </div>
              </div>
              <div className={styles.ordenPartido} role="group" aria-label={`Orden del partido ${i + 1}`}>
                <Button
                  variant="secondary"
                  data-accion={`subir-${i}`}
                  aria-label={`Subir el partido ${i + 1}`}
                  disabled={i === 0}
                  onClick={() => mover(i, i - 1)}
                >
                  Subir
                </Button>
                <Button
                  variant="secondary"
                  data-accion={`bajar-${i}`}
                  aria-label={`Bajar el partido ${i + 1}`}
                  disabled={i === form.matches.length - 1}
                  onClick={() => mover(i, i + 1)}
                >
                  Bajar
                </Button>
                <Button variant="secondary" onClick={() => quitar(i)}>
                  Quitar partido {i + 1}
                </Button>
              </div>
            </div>
          </Collapsible>
        ))}
      </div>
      {form.matches.length < 4 && (
        <Button
          variant="secondary"
          onClick={() => set("matches", [...form.matches, huecoProximo("Senior")])}
        >
          Añadir partido
        </Button>
      )}
      <p className={styles.nota}>
        Un partido sin rival no sale en el cartel: déjalo vacío si esa categoría descansa. El
        orden de la lista es el de la portada y el de las imágenes.
      </p>
    </>
  );
};
