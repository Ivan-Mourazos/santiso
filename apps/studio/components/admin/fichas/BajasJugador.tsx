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
  dias,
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
              if (!res.ok) {
                setMensaje(res.error);
                return;
              }
              const { total, avisos } = res.datos;
              const hecho =
                total === 0
                  ? "No había faltas sin justificar en esos días."
                  : total === 1
                    ? "1 falta justificada."
                    : `${total} faltas justificadas.`;
              // Las multas pagadas que no se tocan se quedan a la vista; lo demás, aviso breve.
              setMensaje(avisos.join(" "));
              showToast(hecho, "success");
            }),
        );
    });
  }
  function eliminar(id: string) {
    showConfirm("¿Eliminar esta baja del historial?", () =>
      ejecutar(async () => {
        await eliminarBaja(id);
        setForm(null);
      }),
    );
  }

  const actual = datos?.bajas.find((b) => activa(b, hoy));
  const resto = datos?.bajas.filter((b) => b !== actual) ?? [];
  const resumen = datos ? resumenTemporadas(datos.bajas, datos.faltas, hoy) : [];
  const editando = form?.id;

  return (
    <section aria-label="Bajas" className={styles.bajas}>
      <header className={styles.bajasCabecera}>
        <h3>Bajas</h3>
        {datos && !actual && !form && (
          <Button
            variant="secondary"
            size="sm"
            disabled={ocupado}
            onClick={() => setForm(nuevaBaja(jugadorId, hoy))}
          >
            Poner baja
          </Button>
        )}
      </header>
      {mensaje && (
        <p role="status" className={styles.bajasMensaje}>
          {mensaje}
        </p>
      )}

      {actual && editando !== actual.id && (
        <div className={styles.bajaActual}>
          <div className={styles.bajaTitulo}>
            <MarcaBaja marca={marcaBaja(actual)} />
            <span className={styles.bajaCifra}>{diasTexto(dias(actual.desde, hoy))}</span>
          </div>
          {actual.nota && <p className={styles.bajaDetalle}>{actual.nota}</p>}
          <dl className={styles.bajaDatos}>
            <div>
              <dt>Desde</dt>
              <dd>{diaCorto(actual.desde, "fecha")}</dd>
            </div>
            <div>
              <dt>{actual.tipo === "lesion" ? "Vuelta prevista" : "Hasta"}</dt>
              <dd>
                {actual.hasta ? diaCorto(actual.hasta, "fecha") : "—"}
                {actual.tipo === "lesion" && actual.hasta && actual.hasta < hoy && (
                  <small className={styles.bajaSuperada}>superada</small>
                )}
              </dd>
            </div>
            <div>
              <dt>Entrenos perdidos</dt>
              <dd>{faltasEn(datos!.faltas, actual.desde, hoy)}</dd>
            </div>
          </dl>
          <div className={styles.bajaAcciones}>
            {actual.tipo === "lesion" && actual.estado === "baja" && (
              <Button
                variant="secondary"
                disabled={ocupado}
                onClick={() => guardar({ ...actual, estado: "recuperacion" })}
              >
                En recuperación
              </Button>
            )}
            <Button disabled={ocupado} onClick={() => guardar({ ...actual, altaEn: hoy })}>
              Dar el alta
            </Button>
          </div>
          <Button
            variant="ghost"
            size="sm"
            className={styles.bajaEditar}
            disabled={ocupado}
            onClick={() => setForm(actual)}
          >
            Editar baja
          </Button>
        </div>
      )}

      {form && (
        <form
          className={styles.bajaFormulario}
          onSubmit={(e) => {
            e.preventDefault();
            guardar(form);
          }}
        >
          <fieldset className={styles.formBaja} disabled={ocupado}>
            <legend>{form.id ? "Editar baja" : "Poner baja"}</legend>
            <div className={styles.bajaTipos} role="group" aria-label="Tipo de baja">
              {(Object.keys(tipos) as Entrada["tipo"][]).map((tipo) => (
                <Button
                  type="button"
                  size="sm"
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
              label={form.tipo === "lesion" ? "Qué lesión es (opcional)" : "Nota (opcional)"}
              placeholder={form.tipo === "lesion" ? "Ej.: ligamento cruzado" : ""}
              maxLength={120}
              value={form.nota ?? ""}
              onChange={(e) => setForm({ ...form, nota: e.target.value })}
            />
            <div className={styles.bajaFechas}>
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
            </div>
            <div className={styles.bajaAcciones}>
              <Button type="button" variant="secondary" onClick={() => setForm(null)}>
                Cancelar
              </Button>
              <Button type="submit">Guardar baja</Button>
            </div>
            {form.id && (
              <Button
                type="button"
                variant="danger"
                size="sm"
                className={styles.bajaEditar}
                onClick={() => eliminar(form.id!)}
              >
                Eliminar baja
              </Button>
            )}
          </fieldset>
        </form>
      )}

      {datos && !actual && !resto.length && !form && (
        <p className={styles.bajasVacio}>Sin bajas.</p>
      )}

      {resto.length > 0 && (
        <>
          <h4 className={styles.bajasSub}>Historial</h4>
          <ul className={styles.bajasHistorial}>
            {resto.map((b) => {
              const fin = b.altaEn ?? (b.tipo === "lesion" ? null : b.hasta);
              const programada = b.desde > hoy;
              return (
                <li key={b.id}>
                  <button
                    type="button"
                    disabled={ocupado || !!form}
                    onClick={() => setForm(b)}
                    aria-label={`Editar baja: ${etiqueta(b)}, desde ${diaCorto(b.desde, "fecha")}`}
                  >
                    <span>
                      <strong>{etiqueta(b)}</strong>
                      {b.nota && <small>{b.nota}</small>}
                    </span>
                    <span className={styles.bajaRango}>
                      {diaCorto(b.desde, "fecha")} – {fin ? diaCorto(fin, "fecha") : "…"}
                      <small>
                        {programada
                          ? "programada"
                          : fin
                            ? diasTexto(Math.max(1, dias(b.desde, fin) - (b.altaEn ? 1 : 0)))
                            : ""}
                      </small>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {resto.length > 0 && resumen.length > 0 && (
        <>
          <h4 className={styles.bajasSub}>Por temporada</h4>
          <dl className={styles.bajaDatos}>
            {resumen.map((r) => (
              <div key={r.inicio}>
                <dt>
                  {r.inicio}/{String(r.inicio + 1).slice(-2)}
                </dt>
                <dd>
                  {diasTexto(r.dias)} · {r.faltas} {r.faltas === 1 ? "entreno" : "entrenos"}
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </section>
  );
}

function nuevaBaja(jugadorId: string, hoy: string): Entrada {
  return {
    jugadorId,
    tipo: "lesion",
    zona: null,
    estado: "baja",
    desde: hoy,
    hasta: null,
    altaEn: null,
    nota: null,
  };
}
function diasTexto(n: number) {
  return n === 1 ? "1 día" : `${n} días`;
}
function faltasEn(faltas: string[], desde: string, hasta: string) {
  return faltas.filter((f) => desde <= f && f <= hasta).length;
}
