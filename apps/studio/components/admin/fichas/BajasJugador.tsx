"use client";
import { diaCorto } from "@/lib/jornada/fecha";
import { useEffect, useState } from "react";
import { useStudio } from "@/components/studio/StudioContext";
import { Button } from "@/components/ui/foundation/Button";
import { Field, Select } from "@/components/ui/foundation/Fields";
import {
  guardarBaja,
  eliminarBaja,
  historialBajas,
  justificarFaltas,
} from "@/lib/server/acciones/bajas";
import {
  activa,
  etiqueta,
  marcaBaja,
  tipos,
  zonas,
  inicioTemporada,
  resumenTemporadas,
} from "@/lib/bajas/modelo";
import { hoyLocal } from "@/lib/jornada/semana";
import { MarcaBaja } from "../MarcaBaja";
import styles from "./Fichas.module.css";
type Entrada = Parameters<typeof guardarBaja>[0];
export function BajasJugador({ jugadorId }: { jugadorId: string }) {
  const { showConfirm, showToast } = useStudio();
  const [datos, setDatos] = useState<Awaited<ReturnType<typeof historialBajas>>>();
  const [form, setForm] = useState<Entrada | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [mensaje, setMensaje] = useState("");
  const [revision, setRevision] = useState(0);
  const hoy = hoyLocal();
  useEffect(() => {
    let vivo = true;
    historialBajas(jugadorId)
      .then((r) => {
        if (vivo) setDatos(r);
      })
      .catch(() => {
        if (vivo) setMensaje("No se pudo cargar el historial.");
      });
    return () => {
      vivo = false;
    };
  }, [jugadorId, revision]);
  async function ejecutar(fn: () => Promise<void>) {
    if (ocupado) return;
    setOcupado(true);
    try {
      await fn();
      setRevision((n) => n + 1);
    } catch {
      setMensaje("No se pudo completar la operación. Vuelve a intentarlo.");
    } finally {
      setOcupado(false);
    }
  }
  function guardar(b: Entrada) {
    void ejecutar(async () => {
      const r = await guardarBaja(b);
      if (!r.ok) {
        setMensaje(r.error);
        return;
      }
      setForm(null);
      setMensaje("");
      showToast("Baja guardada", "success");
      if (r.datos.ofrecer)
        showConfirm(
          "¿Justificar las faltas de esos días?",
          () =>
            void ejecutar(async () => {
              const res = await justificarFaltas(r.datos.id);
              setMensaje(
                res.ok
                  ? [res.datos.total + " faltas justificadas.", ...res.datos.avisos].join(" ")
                  : res.error,
              );
            }),
        );
    });
  }
  return (
    <section aria-label="Bajas" className={styles.cabeceraJugador}>
      <h3>Bajas</h3>
      {mensaje && <p role="status">{mensaje}</p>}
      {datos?.bajas.map((b) => (
        <div key={b.id}>
          <h4>
            {activa(b, hoy) ? "Baja activa" : b.desde > hoy ? "Baja programada" : "Historial"} ·{" "}
            {inicioTemporada(b.desde)}/{String(inicioTemporada(b.desde) + 1).slice(-2)}
          </h4>
          <p>
            {activa(b, hoy) ? <MarcaBaja marca={marcaBaja(b)} /> : <strong>{etiqueta(b)}</strong>} ·
            Desde {diaCorto(b.desde, "fecha")}
            {b.hasta && (
              <>
                {" "}
                · {b.tipo === "lesion" ? "Vuelta prevista" : "Hasta"} {diaCorto(b.hasta, "fecha")}
              </>
            )}{" "}
            {b.altaEn && <> · Alta {diaCorto(b.altaEn, "fecha")}</>}
            {activa(b, hoy) &&
              b.tipo === "lesion" &&
              b.hasta &&
              b.hasta < hoy &&
              " · Vuelta prevista superada"}{" "}
            {b.nota && <> · {b.nota}</>}
          </p>
          <div className={styles.acciones}>
            {activa(b, hoy) && (
              <>
                {b.tipo === "lesion" && b.estado === "baja" && (
                  <Button
                    variant="secondary"
                    disabled={ocupado}
                    onClick={() => guardar({ ...b, estado: "recuperacion" })}
                  >
                    Pasar a recuperación
                  </Button>
                )}
                <Button disabled={ocupado} onClick={() => guardar({ ...b, altaEn: hoy })}>
                  Dar el alta
                </Button>
              </>
            )}
            <Button variant="secondary" disabled={ocupado} onClick={() => setForm(b)}>
              Editar baja
            </Button>
            <Button
              variant="danger"
              disabled={ocupado}
              onClick={() =>
                showConfirm(
                  "¿Eliminar esta baja del historial?",
                  () =>
                    void ejecutar(async () => {
                      await eliminarBaja(b.id);
                      setForm(null);
                    }),
                )
              }
            >
              Eliminar baja
            </Button>
          </div>
        </div>
      ))}
      {datos &&
        resumenTemporadas(datos.bajas, datos.faltas, hoy).map((r) => (
          <p key={r.inicio}>
            Temporada {r.inicio}/{String(r.inicio + 1).slice(-2)} · {r.dias}{" "}
            {r.dias === 1 ? "día de baja" : "días de baja"} · {r.faltas}{" "}
            {r.faltas === 1 ? "entrenamiento perdido" : "entrenamientos perdidos"}
          </p>
        ))}
      {form ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            guardar(form);
          }}
        >
          <fieldset className={styles.formBaja} disabled={ocupado}>
            <legend>{form.id ? "Editar baja" : "Poner baja"}</legend>
            <div className={styles.acciones}>
              {(Object.keys(tipos) as Entrada["tipo"][]).map((tipo) => (
                <Button
                  type="button"
                  variant={form.tipo === tipo ? "primary" : "secondary"}
                  key={tipo}
                  aria-pressed={form.tipo === tipo}
                  onClick={() =>
                    setForm({
                      ...form,
                      tipo,
                      zona: tipo === "lesion" ? form.zona : null,
                      estado: tipo === "lesion" ? form.estado : "baja",
                    })
                  }
                >
                  {tipos[tipo]}
                </Button>
              ))}
            </div>
            {form.tipo === "lesion" && (
              <Select
                required
                label="Zona"
                value={form.zona ?? ""}
                onChange={(e) => setForm({ ...form, zona: e.target.value as Entrada["zona"] })}
              >
                <option value="">Elige una zona</option>
                {Object.entries(zonas).map(([v, n]) => (
                  <option key={v} value={v}>
                    {n}
                  </option>
                ))}
              </Select>
            )}
            <Field
              label="Desde"
              type="date"
              required
              value={form.desde}
              onChange={(e) => setForm({ ...form, desde: e.target.value })}
            />
            <Field
              label={form.tipo === "lesion" ? "Vuelta prevista" : "Hasta"}
              type="date"
              min={form.desde}
              value={form.hasta ?? ""}
              onChange={(e) => setForm({ ...form, hasta: e.target.value || null })}
            />
            <Field
              label="Nota"
              hint="No anotar datos médicos"
              maxLength={120}
              value={form.nota ?? ""}
              onChange={(e) => setForm({ ...form, nota: e.target.value })}
            />
            <div className={styles.acciones}>
              <Button type="submit">Guardar baja</Button>
              <Button type="button" variant="secondary" onClick={() => setForm(null)}>
                Cancelar
              </Button>
            </div>
          </fieldset>
        </form>
      ) : (
        datos &&
        !datos.bajas.some((b) => activa(b, hoy)) && (
          <Button
            disabled={ocupado}
            onClick={() =>
              setForm({
                jugadorId,
                tipo: "lesion",
                zona: null,
                estado: "baja",
                desde: hoy,
                hasta: null,
                altaEn: null,
                nota: null,
              })
            }
          >
            Poner baja
          </Button>
        )
      )}
    </section>
  );
}
