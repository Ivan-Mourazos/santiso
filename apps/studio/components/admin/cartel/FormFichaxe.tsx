/**
 * Formulario del cartel de fichaje, renovación o vuelta: foto completa (la que se quiera) y
 * texto. Sin logos. Se puede partir de un jugador inscrito (nombre, apodo, demarcación y foto de
 * su ficha) o escribirlo todo a mano, si aún no tiene ficha.
 */
import React from "react";
import { Field, Select, Textarea } from "@/components/ui/foundation/Fields";
import { Deslizador } from "./Common";
import { ImagenFormularioCartel } from "./ImagenFormularioCartel";
import styles from "./Formularios.module.css";
import type { FormState } from "./types";

/** Jugador inscrito que se puede elegir para rellenar el cartel. */
export interface JugadorParaFichaxe {
  id: string;
  nombre: string;
  apodo?: string | null;
  dorsal?: number | null;
  categoria?: string | null;
}

interface Props {
  form: FormState;
  set: <K extends keyof FormState>(k: K, v: FormState[K]) => void;
  jugFileName: string;
  handleJugadorFile: (file: File) => Promise<boolean>;
  jugadores: JugadorParaFichaxe[];
  /** Vacío: escribirlo a mano (no borra lo escrito). */
  onElegirJugador: (jugadorId: string) => void;
}

const etiquetaJugador = (j: JugadorParaFichaxe) =>
  [j.dorsal == null ? "" : String(j.dorsal), j.apodo?.trim() || j.nombre]
    .filter(Boolean)
    .join(" · ");

export const FormFichaxe: React.FC<Props> = ({
  form,
  set,
  jugFileName,
  handleJugadorFile,
  jugadores,
  onElegirJugador,
}) => (
  <div className={styles.formularioEditorial}>
    {jugadores.length > 0 && (
      <Select
        label="Jugador de la plantilla (opcional)"
        hint="Rellena nombre, demarcación y foto de su ficha. Después puedes cambiar lo que quieras."
        value={form.fichaxeJugadorId}
        onChange={(e) => onElegirJugador(e.target.value)}
      >
        <option value="">Escribirlo a mano</option>
        {/* Primero la categoría del cartel; luego la otra. */}
        {[...new Set([form.categoria, "Senior", "Veteranos"])].map((categoria) => {
          const deCategoria = jugadores.filter((j) => j.categoria === categoria);
          return deCategoria.length ? (
            <optgroup key={categoria} label={categoria === "Senior" ? "Sénior" : categoria}>
              {deCategoria.map((j) => (
                <option key={j.id} value={j.id}>
                  {etiquetaJugador(j)}
                </option>
              ))}
            </optgroup>
          ) : null;
        })}
      </Select>
    )}
    <Select
      label="Qué es"
      value={form.fichaxeTipo}
      onChange={(e) => set("fichaxeTipo", e.target.value as FormState["fichaxeTipo"])}
    >
      <option value="fichaxe">Nova incorporación</option>
      <option value="renovacion">Renovación</option>
      <option value="volta">Volve a casa</option>
    </Select>
    <div className={styles.dosCampos}>
      <Field
        label="Nombre"
        placeholder="Hugo"
        value={form.fichaxeNombre}
        onChange={(e) => set("fichaxeNombre", e.target.value)}
      />
      <Field
        label="En grande"
        placeholder="Apellidos o apodo: Cea Amor"
        value={form.fichaxeApellido}
        onChange={(e) => set("fichaxeApellido", e.target.value)}
      />
    </div>
    <Field
      label="Detalle"
      placeholder="Centrocampista · chega do C.D. Arzúa"
      value={form.fichaxeDetalle}
      onChange={(e) => set("fichaxeDetalle", e.target.value)}
    />
    <Textarea
      label="Frase (opcional)"
      rows={2}
      value={form.fichaxeFrase}
      onChange={(e) => set("fichaxeFrase", e.target.value)}
    />

    <ImagenFormularioCartel
      etiqueta="Foto"
      subir="Subir la foto del jugador"
      url={form.jugadorFotoUrl}
      nombre={jugFileName}
      onFile={handleJugadorFile}
    />
    {form.jugadorFotoUrl && (
      <div className={styles.encuadre}>
        <h5>Encuadre de la foto</h5>
        <Deslizador
          label="Desplazamiento horizontal"
          min={0}
          max={1}
          step={0.01}
          value={form.jugadorXOffset}
          onChange={(v) => set("jugadorXOffset", v)}
          extremos={["Izquierda", "Derecha"]}
        />
        <Deslizador
          label="Desplazamiento vertical"
          min={0}
          max={1}
          step={0.01}
          value={form.jugadorYOffset}
          onChange={(v) => set("jugadorYOffset", v)}
          extremos={["Arriba", "Abajo"]}
        />
        <Deslizador
          label="Zoom"
          min={1}
          max={4}
          step={0.01}
          value={Math.max(1, form.jugadorZoom)}
          onChange={(v) => set("jugadorZoom", v)}
        />
      </div>
    )}
  </div>
);
