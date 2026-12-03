/**
 * components/admin/cartel/FormClasificacion.tsx
 * Datos del cartel de clasificación. La liga es la misma tabla que la pantalla de Liga (oficial
 * de la federación si está al día; si no, calculada con los ajustes de puntos) y con sus zonas:
 * el cartel no puede publicar otros puntos. La copa, su cuadro. Solo un torneo sin cobertura se
 * escribe a mano.
 */

import React, { useEffect, useState } from "react";
import { Field, Select, Textarea } from "@/components/ui/foundation/Fields";
import { textoFuente } from "@/lib/cartel/clasificacion-data";
import { cargarClasificacionCartel } from "@/lib/server/acciones/clasificacion";
import { useCompeticiones } from "@/lib/useCompeticiones";
import { ErrorState } from "@/components/ui/foundation/States";
import { CategorySelector, SectionLabel } from "./Common";
import { Button } from "@/components/ui/foundation/Button";
import styles from "./Formularios.module.css";
import type { FilaCartelClasificacion } from "@/lib/cartel/types";
import type { PantallaClasificacion } from "@/lib/dto";
import type { FormState } from "./types";

interface Props {
  form: FormState;
  set: <K extends keyof FormState>(k: K, v: FormState[K]) => void;
}

type Estado =
  | { tipo: "cargando" }
  | { tipo: "error"; mensaje: string }
  | { tipo: "lista"; fuente: PantallaClasificacion["fuente"] | null };

export const FormClasificacion: React.FC<Props> = ({ form, set }) => {
  const { competicionesEnCategoria, errorCompeticiones, loadingCompeticiones } = useCompeticiones(
    form.categoria,
  );
  // Un cartel de clasificación es de una tabla: abre la primera liga de la categoría (la copa,
  // si no hay liga). Lo que se elija después manda mientras exista en la categoría.
  const [elegida, setElegida] = useState("");
  const competicionId = competicionesEnCategoria.some((c) => c.id === elegida)
    ? elegida
    : ((
        competicionesEnCategoria.find((c) => c.formato !== "eliminatoria") ??
        competicionesEnCategoria[0]
      )?.id ?? "");
  const [estado, setEstado] = useState<Estado>({ tipo: "cargando" });
  const [intento, setIntento] = useState(0);
  const [modoManual, setModoManual] = useState(false);
  const competicion = competicionesEnCategoria.find((c) => c.id === competicionId);
  const formato = competicion?.formato === "eliminatoria" ? "eliminatoria" : "liga";

  // La tabla de la competición elegida, en una sola petición, cada vez que cambia.
  useEffect(() => {
    if (modoManual || loadingCompeticiones) return;
    if (!competicionId || !competicion) {
      set("clasificacionData", []);
      set("clasificacionJornada", "");
      setEstado({ tipo: "lista", fuente: null });
      return;
    }
    let vigente = true;
    setEstado({ tipo: "cargando" });
    void cargarClasificacionCartel(competicionId, formato).then((resultado) => {
      if (!vigente) return;
      if (!resultado.ok) {
        set("clasificacionData", []);
        setEstado({ tipo: "error", mensaje: resultado.error });
        return;
      }
      const datos = resultado.datos;
      set("clasificacionNombre", competicion.nombre);
      if (datos.tipo === "copa") {
        set("clasificacionTipo", "copa");
        set("clasificacionJornada", "");
        set("clasificacionData", datos.rondas);
        setEstado({ tipo: "lista", fuente: null });
      } else {
        set("clasificacionTipo", "liga");
        set(
          "clasificacionJornada",
          datos.fuente.tipo === "oficial" ? String(datos.fuente.jornada) : "",
        );
        set("clasificacionData", datos.filas);
        setEstado({ tipo: "lista", fuente: datos.fuente });
      }
    });
    return () => {
      vigente = false;
    };
    // `set` y `competicion` cambian de identidad en cada render; manda la competición elegida.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [competicionId, formato, modoManual, loadingCompeticiones, intento]);

  /** En modo manual los datos son filas de tabla. */
  const filasManuales = (): FilaCartelClasificacion[] =>
    form.clasificacionTipo === "liga" && Array.isArray(form.clasificacionData)
      ? [...(form.clasificacionData as FilaCartelClasificacion[])]
      : [];

  const renumerar = (filas: FilaCartelClasificacion[]) =>
    filas.map((f, i) => ({ ...f, posicion: i + 1 }));

  const handleAddManualTeam = () => {
    const current = filasManuales();
    current.push({
      id: `manual-${Date.now()}`,
      posicion: current.length + 1,
      nombre: "",
      escudo_url: "",
      pts: 0,
      pj: 0,
      pg: 0,
      pe: 0,
      pp: 0,
      gf: 0,
      gc: 0,
    });
    set("clasificacionData", current);
  };

  const handleUpdateManualTeam = (
    index: number,
    field: "nombre" | "pts" | "pj",
    val: string | number,
  ) => {
    const current = filasManuales();
    if (!current[index]) return;
    current[index] = { ...current[index], [field]: val };
    set("clasificacionData", current);
  };

  const handleRemoveManualTeam = (index: number) => {
    const current = filasManuales();
    current.splice(index, 1);
    set("clasificacionData", renumerar(current));
  };

  // Un torneo que no está en la federación: se parte de la tabla que había (si era de liga) o
  // de una vacía. Nunca de equipos inventados.
  const pasarAMano = () => {
    setModoManual(true);
    const filas = filasManuales();
    set("clasificacionTipo", "liga");
    set("clasificacionJornada", "");
    set(
      "clasificacionData",
      renumerar(filas.map((f) => ({ ...f, id: f.id ?? f.equipo_id, zona: null }))),
    );
  };

  return (
    <>
      <CategorySelector value={form.categoria} onChange={(v: string) => set("categoria", v)} />
      {errorCompeticiones && <ErrorState title={errorCompeticiones} />}

      {modoManual ? (
        <div className={styles.clasificacionManual}>
          <div className={styles.campo}>
            <Field
              label="Nombre del torneo"
              placeholder="Torneo de verán"
              value={form.clasificacionNombre}
              onChange={(e) => set("clasificacionNombre", e.target.value)}
            />
          </div>

          <SectionLabel>Equipos en la tabla</SectionLabel>
          <div className={styles.listaClasificacion}>
            {filasManuales().map((eq, idx) => (
              <div key={eq.id || idx} className={styles.filaClasificacion}>
                <span className={styles.posicionClasificacion}>#{idx + 1}</span>
                <div className={styles.nombreClasificacion}>
                  <Textarea
                    label="Equipo"
                    aria-label={`Nombre del equipo ${idx + 1}`}
                    rows={2}
                    value={eq.nombre || ""}
                    onChange={(e) =>
                      handleUpdateManualTeam(idx, "nombre", e.target.value.replace(/\n/g, " "))
                    }
                  />
                </div>
                <Field
                  label="Puntos"
                  aria-label={`Puntos del equipo ${idx + 1}`}
                  className={styles.cifraClasificacion}
                  type="number"
                  inputMode="numeric"
                  value={eq.pts ?? 0}
                  onChange={(e) =>
                    handleUpdateManualTeam(idx, "pts", parseInt(e.target.value) || 0)
                  }
                />
                <Field
                  label="Partidos jugados"
                  aria-label={`Partidos jugados del equipo ${idx + 1}`}
                  className={styles.cifraClasificacion}
                  type="number"
                  inputMode="numeric"
                  value={eq.pj ?? 0}
                  onChange={(e) => handleUpdateManualTeam(idx, "pj", parseInt(e.target.value) || 0)}
                />
                <Button
                  size="sm"
                  variant="danger"
                  aria-label={`Eliminar equipo ${idx + 1}`}
                  onClick={() => handleRemoveManualTeam(idx)}
                >
                  ✕
                </Button>
              </div>
            ))}
            <Button size="sm" variant="secondary" onClick={handleAddManualTeam}>
              + Añadir equipo a la tabla
            </Button>
          </div>
        </div>
      ) : (
        <>
          <div className={styles.campo}>
            <Select
              label="Competición"
              value={competicionId}
              onChange={(e) => setElegida(e.target.value)}
            >
              {competicionesEnCategoria.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre} {c.formato === "eliminatoria" ? "(Eliminatorias)" : "(Liga)"}
                </option>
              ))}
            </Select>
          </div>

          {estado.tipo === "cargando" ? (
            <p className={styles.nota} role="status">
              Cargando clasificación…
            </p>
          ) : estado.tipo === "error" ? (
            <ErrorState
              title={estado.mensaje}
              detail="El cartel no se publica con una tabla a medias."
              action={<Button onClick={() => setIntento((n) => n + 1)}>Reintentar</Button>}
            />
          ) : !form.clasificacionData?.length ? (
            <p className={styles.nota} role="status">
              {competicionId
                ? "Esta competición todavía no tiene equipos ni partidos."
                : "No hay competiciones de esta categoría en la temporada."}
            </p>
          ) : estado.fuente ? (
            <p className={styles.nota} role="status" data-fuente={estado.fuente.tipo}>
              Igual que en Liga. {textoFuente(estado.fuente)}
            </p>
          ) : null}
        </>
      )}
      <div className={styles.acciones}>
        {modoManual ? (
          <Button size="sm" variant="ghost" onClick={() => setModoManual(false)}>
            Volver a la tabla de Liga
          </Button>
        ) : (
          <Button size="sm" variant="ghost" onClick={pasarAMano}>
            Hacerla a mano (torneos sin federación)
          </Button>
        )}
      </div>
    </>
  );
};
