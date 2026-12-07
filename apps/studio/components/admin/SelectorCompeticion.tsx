"use client";

import { useState } from "react";
import { useStudio } from "@/components/studio/StudioContext";
import { Select } from "@/components/ui/foundation/Fields";
import { fijarCompeticionPorDefecto } from "@/lib/server/acciones/competiciones";
import s from "./SelectorCompeticion.module.css";

interface Props {
  /** Ya ordenadas: la primera es la que abre cada pantalla. */
  competiciones: readonly { id: string; nombre: string }[];
  value: string;
  onChange: (id: string) => void;
  /** Tras fijar la de por defecto, para releer el orden. */
  onFijada?: () => void | Promise<unknown>;
  disabled?: boolean;
  className?: string;
}

/**
 * Selector de competición con la estrella de «abrir siempre en esta». Solo el administrador la
 * cambia; el técnico ve cuál es, sin botón.
 */
export default function SelectorCompeticion({
  competiciones,
  value,
  onChange,
  onFijada,
  disabled,
  className,
}: Props) {
  const { acceso, showToast } = useStudio();
  const [guardando, setGuardando] = useState(false);
  const porDefecto = competiciones[0]?.id ?? "";
  const esLaDeSiempre = value !== "" && value === porDefecto;
  const puedeFijar = acceso?.rol !== "tecnico" && competiciones.length > 1;
  const nombre = competiciones.find((c) => c.id === value)?.nombre ?? "";

  async function fijar() {
    if (esLaDeSiempre || !value) return;
    setGuardando(true);
    const resultado = await fijarCompeticionPorDefecto(value);
    setGuardando(false);
    if (!resultado.ok) {
      showToast(resultado.error, "error");
      return;
    }
    showToast(`Studio abrirá siempre en ${nombre}`);
    await onFijada?.();
  }

  return (
    <div className={className ? `${s.fila} ${className}` : s.fila}>
      <Select
        label="Competición"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
      >
        {competiciones.map((c) => (
          <option key={c.id} value={c.id}>
            {c.nombre}
          </option>
        ))}
      </Select>
      {puedeFijar && (
        <button
          type="button"
          className={s.estrella}
          aria-pressed={esLaDeSiempre}
          aria-label={
            esLaDeSiempre
              ? `${nombre} es la competición por defecto`
              : `Abrir siempre en ${nombre}`
          }
          title={esLaDeSiempre ? "Competición por defecto" : "Abrir siempre en esta"}
          disabled={guardando || disabled}
          onClick={() => void fijar()}
        >
          <span aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
