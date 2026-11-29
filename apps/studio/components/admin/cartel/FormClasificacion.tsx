/**
 * components/admin/cartel/FormClasificacion.tsx
 * Form panel for the "Clasificación / Copa" template.
 */

import React, { useEffect, useState } from "react";
import { Field, Select, Textarea } from "@/components/ui/foundation/Fields";
import { getClasificacionData } from "@/lib/cartel/clasificacion-data";
import { useCompeticiones } from "@/lib/useCompeticiones";
import { ErrorState } from "@/components/ui/foundation/States";
import { CategorySelector, SectionLabel, Toggle } from "./Common";
import { Button } from "@/components/ui/foundation/Button";
import styles from "./Formularios.module.css";
import type { FilaCartelClasificacion } from "@/lib/cartel/types";
import type { FormState } from "./types";

interface Props {
  form: FormState;
  set: <K extends keyof FormState>(k: K, v: FormState[K]) => void;
}

export const FormClasificacion: React.FC<Props> = ({ form, set }) => {
  const { competicionesEnCategoria, errorCompeticiones } = useCompeticiones(form.categoria);
  const [loading, setLoading] = useState(false);
  const [competicionId, setCompeticionId] = useState("");
  const [modoManual, setModoManual] = useState(false);

  // Auto-select a competition that belongs to the current category.
  useEffect(() => {
    const firstCompetitionId = competicionesEnCategoria[0]?.id || "";
    const selectedExists = competicionesEnCategoria.some((c) => c.id === competicionId);

    if (!selectedExists) {
      setCompeticionId(firstCompetitionId);
    }
  }, [competicionesEnCategoria, competicionId]);

  // Fetch data when competition changes (solo si no es modo manual)
  useEffect(() => {
    if (modoManual) return;
    if (!competicionId || !form.categoria) {
      set("clasificacionData", []);
      return;
    }

    let isMounted = true;
    setLoading(true);

    getClasificacionData(form.categoria, competicionId)
      .then((data) => {
        if (!isMounted) return;
        const comp = competicionesEnCategoria.find((c) => c.id === competicionId);
        set("clasificacionTipo", comp?.formato === "eliminatoria" ? "copa" : "liga");
        set("clasificacionNombre", comp?.nombre || "");
        set("clasificacionData", data.equipos);
      })
      .catch(() => {
        if (!isMounted) return;
        set("clasificacionData", []);
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.categoria, competicionId, competicionesEnCategoria, modoManual]);

  /** En modo manual los datos son filas de tabla (en copa serían rondas). */
  const filasManuales = (): FilaCartelClasificacion[] =>
    Array.isArray(form.clasificacionData)
      ? [...(form.clasificacionData as FilaCartelClasificacion[])]
      : [];

  const handleAddManualTeam = () => {
    const current = filasManuales();
    const nextPos = current.length + 1;
    current.push({
      id: `manual-${Date.now()}`,
      posicion: nextPos,
      nombre: nextPos === 1 ? "UD Santiso FC" : `Equipo ${nextPos}`,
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
    // Reindexar posiciones
    const reindexed = current.map((item, idx) => ({ ...item, posicion: idx + 1 }));
    set("clasificacionData", reindexed);
  };

  // Una copa o un torneo que no está en la federación: la tabla se escribe a mano.
  const pasarAMano = () => {
    setModoManual(true);
    if (!form.clasificacionData || form.clasificacionData.length === 0) {
      set("clasificacionNombre", form.clasificacionNombre || "LIGA DA COSTA");
      set("clasificacionTipo", "liga");
      set("clasificacionData", [
        {
          id: "1",
          posicion: 1,
          nombre: "UD Santiso FC",
          pts: 15,
          pj: 5,
          pg: 5,
          pe: 0,
          pp: 0,
          gf: 14,
          gc: 2,
        },
        {
          id: "2",
          posicion: 2,
          nombre: "SD Dubra",
          pts: 12,
          pj: 5,
          pg: 4,
          pe: 0,
          pp: 1,
          gf: 10,
          gc: 4,
        },
        {
          id: "3",
          posicion: 3,
          nombre: "CF Dumbría",
          pts: 10,
          pj: 5,
          pg: 3,
          pe: 1,
          pp: 1,
          gf: 8,
          gc: 5,
        },
        {
          id: "4",
          posicion: 4,
          nombre: "Oroso CF",
          pts: 9,
          pj: 5,
          pg: 3,
          pe: 0,
          pp: 2,
          gf: 7,
          gc: 6,
        },
      ]);
    }
  };

  return (
    <>
      <CategorySelector value={form.categoria} onChange={(v: string) => set("categoria", v)} />
      {errorCompeticiones && <ErrorState title={errorCompeticiones} />}

      {modoManual ? (
        <div className={styles.clasificacionManual}>
          <div className={styles.campo}>
            <Field
              label="Nombre de la competición"
              placeholder="LIGA DA COSTA"
              value={form.clasificacionNombre}
              onChange={(e) => set("clasificacionNombre", e.target.value)}
            />
          </div>

          <div className={styles.campo} role="group" aria-label="Tipo de competición">
            <span className={styles.etiqueta}>Tipo</span>
            <div className={styles.interruptores}>
              <Toggle
                label="Liga"
                active={form.clasificacionTipo === "liga"}
                onClick={() => set("clasificacionTipo", "liga")}
              />
              <Toggle
                label="Copa"
                active={form.clasificacionTipo === "copa"}
                onClick={() => set("clasificacionTipo", "copa")}
              />
            </div>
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
                    onChange={(e) => handleUpdateManualTeam(idx, "nombre", e.target.value.replace(/\n/g, " "))}
                  />
                </div>
                <Field
                  label="Puntos"
                  aria-label={`Puntos del equipo ${idx + 1}`}
                  className={styles.cifraClasificacion}
                  type="number"
                  inputMode="numeric"
                  value={eq.pts ?? 0}
                  onChange={(e) => handleUpdateManualTeam(idx, "pts", parseInt(e.target.value) || 0)}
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
            <Button size="sm" variant="secondary"
              onClick={handleAddManualTeam}
              
            >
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
              onChange={(e) => setCompeticionId(e.target.value)}
            >
              {competicionesEnCategoria.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre} {c.formato === "eliminatoria" ? "(Eliminatorias)" : "(Liga)"}
                </option>
              ))}
            </Select>
          </div>

          {loading ? (
            <p className={styles.nota}>Cargando clasificación…</p>
          ) : !form.clasificacionData?.length ? (
            <p className={styles.nota}>No hay datos para esta categoría y competición.</p>
          ) : null}
        </>
      )}
      <div className={styles.acciones}>
        {modoManual ? (
          <Button size="sm" variant="ghost" onClick={() => setModoManual(false)}>
            Usar la de la federación
          </Button>
        ) : (
          <Button size="sm" variant="ghost" onClick={pasarAMano}>
            Hacerla a mano (copas y torneos)
          </Button>
        )}
      </div>
    </>
  );
};
