"use client";

import { useRef, useState, type FormEvent } from "react";
import { VincularNormaDialog } from "@/components/admin/adestramentos/VincularNormaDialog";
import { Button } from "@/components/ui/foundation/Button";
import { Dialog } from "@/components/ui/foundation/Dialog";
import { Field } from "@/components/ui/foundation/Fields";
import {
  centimosDe,
  euros,
  GRUPOS_MULTA,
  NOMBRE_GRUPO,
  opcionesDeTexto,
  type ConceptoMulta,
  type GrupoMulta,
  type PantallaMultas,
} from "@/lib/multas/modelo";
import { sinConexion } from "@/lib/resultado";
import { guardarConcepto } from "@/lib/server/acciones/multas";
import styles from "./Multas.module.css";

export function NormasMultas({
  conceptos,
  vinculos,
  onVinculos,
  recargar,
  showToast,
}: {
  conceptos: ConceptoMulta[];
  vinculos: PantallaMultas["vinculos"];
  onVinculos: (vinculos: PantallaMultas["vinculos"]) => void;
  recargar: () => Promise<void>;
  showToast: (mensaje: string) => void;
}) {
  const [edicion, setEdicion] = useState<{ grupo: GrupoMulta; concepto?: ConceptoMulta } | null>(
    null,
  );
  const [mostrarVinculos, setMostrarVinculos] = useState(false);
  const faltaVinculo = [vinculos.tardeId, vinculos.faltaId].some(
    (id) => !conceptos.some((c) => c.id === id && c.activo && c.grupo === "adestramento"),
  );
  const automatismosDe = (id?: string) =>
    (
      [vinculos.tardeId === id ? "tarde" : null, vinculos.faltaId === id ? "falta" : null] as const
    ).filter((tipo) => tipo !== null);

  return (
    <div className={styles.seccion}>
      <p className={styles.nota}>El cuerpo técnico paga el doble.</p>
      {GRUPOS_MULTA.map((grupo) => (
        <section key={grupo} aria-label={NOMBRE_GRUPO[grupo]}>
          <div className={styles.cabeceraNormas}>
            <h4 className={styles.tituloGrupo}>{NOMBRE_GRUPO[grupo]}</h4>
            <div className={styles.filtros}>
              {grupo === "adestramento" && (
                <Button
                  variant="secondary"
                  aria-haspopup="dialog"
                  onClick={() => setMostrarVinculos(true)}
                >
                  {faltaVinculo ? "Vincular norma" : "Gestionar vínculos"}
                </Button>
              )}
              <Button
                variant="secondary"
                aria-label={`Añadir norma de ${NOMBRE_GRUPO[grupo]}`}
                aria-haspopup="dialog"
                onClick={() => setEdicion({ grupo })}
              >
                Añadir norma
              </Button>
            </div>
          </div>
          <ul className={styles.normas}>
            {conceptos
              .filter((concepto) => concepto.grupo === grupo)
              .map((concepto) => {
                const automatismos = automatismosDe(concepto.id);
                return (
                  <li key={concepto.id}>
                    <button
                      type="button"
                      className={styles.normaFila}
                      aria-haspopup="dialog"
                      onClick={() => setEdicion({ grupo, concepto })}
                    >
                      <span className={styles.normaTexto}>
                        <strong>{concepto.nombre}</strong>
                        {concepto.porUnidad && concepto.opciones.length > 0 && (
                          <span className={styles.normaOpciones}>
                            {concepto.opciones.join(" · ")}
                          </span>
                        )}
                        {(concepto.porUnidad || !concepto.activo || automatismos.length > 0) && (
                          <span className={styles.normaChips}>
                            {automatismos.map((tipo) => (
                              <span key={tipo}>auto: {tipo}</span>
                            ))}
                            {concepto.porUnidad && <span>por unidad</span>}
                            {!concepto.activo && <span>inactiva</span>}
                          </span>
                        )}
                      </span>
                      <span className={styles.normaImporte}>{euros(concepto.importeCentimos)}</span>
                    </button>
                  </li>
                );
              })}
          </ul>
        </section>
      ))}
      {mostrarVinculos && (
        <VincularNormaDialog
          open
          onClose={() => setMostrarVinculos(false)}
          conceptos={conceptos}
          vinculos={vinculos}
          onVinculos={onVinculos}
          onGuardado={() => showToast("Vínculos guardados")}
          permitirDesvincular
        />
      )}
      {edicion && (
        <EditorNorma
          {...edicion}
          automatismos={automatismosDe(edicion.concepto?.id)}
          cerrar={() => setEdicion(null)}
          guardada={async () => {
            await recargar();
            setEdicion(null);
            showToast(edicion.concepto ? "Norma guardada" : "Concepto añadido");
          }}
        />
      )}
    </div>
  );
}

function EditorNorma({
  grupo,
  concepto,
  automatismos,
  cerrar,
  guardada,
}: {
  grupo: GrupoMulta;
  concepto?: ConceptoMulta;
  automatismos: ("tarde" | "falta")[];
  cerrar: () => void;
  guardada: () => Promise<void>;
}) {
  const [borrador, setBorrador] = useState({
    nombre: concepto?.nombre ?? "",
    importe: concepto ? euros(concepto.importeCentimos).replace(" €", "") : "",
    porUnidad: concepto?.porUnidad ?? false,
    opciones: concepto?.opciones.join(", ") ?? "",
    activo: concepto?.activo ?? true,
  });
  const [ocupada, setOcupada] = useState(false);
  const [error, setError] = useState("");
  const nombre = useRef<HTMLInputElement>(null);

  async function guardar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const importeCentimos = centimosDe(borrador.importe);
    if (!borrador.nombre.trim()) return setError("Escribe el nombre de la norma.");
    if (importeCentimos === null) return setError("Escribe un importe válido.");
    setError("");
    setOcupada(true);
    try {
      const r = await guardarConcepto({
        id: concepto?.id,
        nombre: borrador.nombre,
        grupo,
        importeCentimos,
        porUnidad: borrador.porUnidad,
        opciones: opcionesDeTexto(borrador.opciones),
        activo: borrador.activo,
      }).catch(sinConexion);
      if (!r.ok) return setError(r.error);
      await guardada();
    } finally {
      setOcupada(false);
    }
  }

  return (
    <Dialog
      open
      onClose={cerrar}
      title={concepto ? "Editar norma" : "Añadir norma"}
      description={
        concepto
          ? `${NOMBRE_GRUPO[grupo]}. Los cambios se aplican a futuras multas.`
          : NOMBRE_GRUPO[grupo]
      }
      initialFocusRef={nombre}
      pending={ocupada}
      mobilePresentation="sheet"
    >
      <form onSubmit={guardar}>
        <fieldset disabled={ocupada} className={styles.camposNorma}>
          <Field
            ref={nombre}
            label="Nombre"
            value={borrador.nombre}
            onChange={(e) => setBorrador({ ...borrador, nombre: e.target.value })}
          />
          <Field
            label="Importe (€)"
            inputMode="decimal"
            value={borrador.importe}
            onChange={(e) => setBorrador({ ...borrador, importe: e.target.value })}
          />
          <label className={styles.casilla}>
            <input
              type="checkbox"
              checked={borrador.porUnidad}
              onChange={(e) => setBorrador({ ...borrador, porUnidad: e.target.checked })}
            />
            Por unidad
          </label>
          {borrador.porUnidad && (
            <Field
              label="Opciones"
              hint="Sepáralas con comas. Si lo dejas vacío, se pedirá la cantidad."
              value={borrador.opciones}
              onChange={(e) => setBorrador({ ...borrador, opciones: e.target.value })}
            />
          )}
          {concepto && (
            <label className={styles.casilla}>
              <input
                type="checkbox"
                checked={borrador.activo}
                onChange={(e) => setBorrador({ ...borrador, activo: e.target.checked })}
              />
              En uso
            </label>
          )}
          {automatismos.length > 0 && !borrador.activo && (
            <p className={styles.aviso} role="status">
              Con esta norma inactiva, dejarán de generarse multas automáticas por{" "}
              {automatismos.join(" y ")}.
            </p>
          )}
          {error && (
            <p className={styles.negativo} role="alert">
              {error}
            </p>
          )}
          <Button type="submit" pending={ocupada} pendingLabel="Guardando…">
            {concepto ? "Guardar norma" : "Añadir norma"}
          </Button>
        </fieldset>
      </form>
    </Dialog>
  );
}
