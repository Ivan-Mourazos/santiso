"use client";
import { useRef, useState } from "react";
import { useStudio, useUnsavedChanges } from "@/components/studio/StudioContext";
import { Button } from "@/components/ui/foundation/Button";
import { Dialog } from "@/components/ui/foundation/Dialog";
import { formularioDeAspecto } from "@/lib/equipos/modelo";
import { prepararImagen } from "@/lib/imagen-cliente";
import { guardarAspectoEquipo } from "@/lib/server/acciones/equipos";
import FotoFormulario from "../plantilla/FotoFormulario";
import styles from "../equipos/Equipos.module.css";

interface Props {
  equipo: {
    id: string;
    nombre: string;
    escudoUrl: string | null;
    escudo3d: boolean;
    color: string | null;
    color2: string | null;
  };
  onCerrar: () => void;
  onGuardado: () => void;
}

/**
 * «Editar» de la ficha de un equipo (el nuestro o un rival): escudo, 3D y colores de los
 * carteles. El nombre no se toca: lo manda la federación.
 */
export default function EditorAspectoEquipo({ equipo, onCerrar, onGuardado }: Props) {
  const { showConfirm } = useStudio();
  const [inicial] = useState(() => ({
    escudo3d: equipo.escudo3d,
    color: equipo.color ?? "",
    color2: equipo.color2 ?? "",
  }));
  const [foto, setFoto] = useState<File | null>(null);
  const [escudo3d, setEscudo3d] = useState(inicial.escudo3d);
  const [color, setColor] = useState(inicial.color);
  const [color2, setColor2] = useState(inicial.color2);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, setPendiente] = useState(false);
  const operacion = useRef(false);
  const sucio =
    foto !== null ||
    escudo3d !== inicial.escudo3d ||
    color !== inicial.color ||
    color2 !== inicial.color2;
  useUnsavedChanges(sucio);

  function cerrar() {
    if (operacion.current) return;
    if (sucio)
      return showConfirm("Hay cambios sin guardar. ¿Descartarlos?", onCerrar, { trasCerrar: true });
    onCerrar();
  }
  async function guardar() {
    if (operacion.current) return;
    operacion.current = true;
    setPendiente(true);
    setError(null);
    try {
      const imagen = foto ? await prepararImagen(foto) : null;
      const resultado = await guardarAspectoEquipo(
        formularioDeAspecto({ id: equipo.id, escudo3d, color, color2 }, imagen),
      );
      if (!resultado.ok) {
        setError(resultado.error);
        return;
      }
      onGuardado();
    } catch {
      setError("No se pudo guardar. Tus cambios siguen aquí.");
    } finally {
      operacion.current = false;
      setPendiente(false);
    }
  }

  return (
    <Dialog
      open
      onClose={cerrar}
      pending={pendiente}
      title={`Editar a ${equipo.nombre}`}
      footer={
        <>
          <Button variant="secondary" onClick={cerrar} disabled={pendiente}>
            Cancelar
          </Button>
          <Button type="submit" form="editor-aspecto" pending={pendiente}>
            Guardar cambios
          </Button>
        </>
      }
    >
      <form
        id="editor-aspecto"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void guardar();
        }}
      >
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
        <fieldset className={styles.editor} disabled={pendiente}>
          <legend>Escudo y colores</legend>
          <p className={styles.detalle}>
            El nombre lo pone la federación. Escudo y colores valen para todos los carteles.
          </p>
          <FotoFormulario
            actual={equipo.escudoUrl}
            archivo={foto}
            onCambiar={setFoto}
            etiqueta="Escudo del equipo"
            deshabilitado={pendiente}
          />
          <label className={styles.casilla}>
            <input
              className={styles.check}
              type="checkbox"
              checked={escudo3d}
              onChange={(e) => setEscudo3d(e.target.checked)}
            />
            Escudo ya en 3D (los carteles no le añaden relieve)
          </label>
          {/* Sin color elegido, los carteles lo sacan del escudo. */}
          <div className={styles.color}>
            <label className={styles.casilla}>
              <input
                className={styles.check}
                type="checkbox"
                checked={color !== ""}
                onChange={(e) => setColor(e.target.checked ? "#64748b" : "")}
              />
              Color del equipo en los carteles
            </label>
            {color ? (
              <input
                type="color"
                className={styles.muestra}
                aria-label="Color del equipo"
                value={color}
                onChange={(e) => setColor(e.target.value)}
              />
            ) : (
              <span className={styles.detalle}>Se saca del escudo</span>
            )}
          </div>
          {color && (
            <div className={styles.color}>
              <label className={styles.casilla}>
                <input
                  className={styles.check}
                  type="checkbox"
                  checked={color2 !== ""}
                  onChange={(e) => setColor2(e.target.checked ? "#ffffff" : "")}
                />
                Segundo color
              </label>
              {color2 ? (
                <input
                  type="color"
                  className={styles.muestra}
                  aria-label="Segundo color del equipo"
                  value={color2}
                  onChange={(e) => setColor2(e.target.value)}
                />
              ) : (
                <span className={styles.detalle}>Para equipos de dos colores</span>
              )}
            </div>
          )}
        </fieldset>
      </form>
    </Dialog>
  );
}
