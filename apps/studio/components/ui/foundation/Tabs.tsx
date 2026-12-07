"use client";

import { startTransition, useId, ViewTransition, type KeyboardEvent, type ReactNode } from "react";
import { usePildora } from "@/lib/usePildora";
import styles from "./Tabs.module.css";

export interface TabsProps {
  value: string;
  onValueChange: (value: string) => void;
  label: string;
  items: readonly { value: string; label: string; content: ReactNode; disabled?: boolean }[];
  /** «segmentado» para pestañas dentro de una pantalla que ya lleva las suyas arriba. */
  variant?: "linea" | "segmentado";
  /** Con false, el cambio es inmediato y la píldora se pinta con CSS. */
  transicionCompartida?: boolean;
}

export function Tabs({
  value,
  onValueChange,
  label,
  items,
  variant = "linea",
  transicionCompartida = true,
}: TabsProps) {
  const id = useId();
  const carril = usePildora('[aria-selected="true"]');
  const indicadorId = "tabs-" + id.replace(/[^a-zA-Z0-9_-]/g, "");
  const enabled = items.filter((item) => !item.disabled);
  const focusValue = enabled.some((item) => item.value === value) ? value : enabled[0]?.value;

  function cambiar(nextValue: string) {
    if (nextValue === value) return;
    if (transicionCompartida) startTransition(() => onValueChange(nextValue));
    else onValueChange(nextValue);
  }

  function navigate(event: KeyboardEvent<HTMLButtonElement>, current: string) {
    const index = enabled.findIndex((item) => item.value === current);
    let next: number;
    switch (event.key) {
      case "ArrowLeft":
        next = (index - 1 + enabled.length) % enabled.length;
        break;
      case "ArrowRight":
        next = (index + 1) % enabled.length;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = enabled.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    const target = enabled[next];
    if (!target) return;
    const targetIndex = items.findIndex((item) => item.value === target.value);
    event.currentTarget.ownerDocument.getElementById(id + "-tab-" + targetIndex)?.focus();
    cambiar(target.value);
  }

  return (
    <div className={styles.root}>
      <div
        ref={carril}
        role="tablist"
        aria-label={label}
        data-indicador-local={!transicionCompartida || undefined}
        className={variant === "segmentado" ? `${styles.list} ${styles.segmentado}` : styles.list}
      >
        {items.map((item, index) => (
          <button
            key={item.value}
            type="button"
            role="tab"
            id={id + "-tab-" + index}
            aria-controls={id + "-panel-" + index}
            aria-selected={item.value === value}
            tabIndex={item.value === focusValue ? 0 : -1}
            disabled={item.disabled}
            className={styles.tab}
            onClick={() => cambiar(item.value)}
            onKeyDown={(event) => navigate(event, item.value)}
          >
            {transicionCompartida && item.value === value && (
              <ViewTransition name={indicadorId} share="indicador-subnav" default="none">
                <span className={styles.indicador} aria-hidden="true" />
              </ViewTransition>
            )}
            <span className={styles.etiqueta} data-texto={item.label}>
              {item.label}
            </span>
          </button>
        ))}
      </div>
      {items.map((item, index) => (
        <div
          key={item.value}
          role="tabpanel"
          id={id + "-panel-" + index}
          aria-labelledby={id + "-tab-" + index}
          hidden={item.value !== value}
          tabIndex={0}
          className={styles.panel}
        >
          {item.content}
        </div>
      ))}
    </div>
  );
}
