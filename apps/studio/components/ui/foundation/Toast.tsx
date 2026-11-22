"use client";

import styles from "./Toast.module.css";

export type ToastKind = "success" | "error" | "warning";

export interface ToastProps {
  message: string | null;
  kind?: ToastKind;
  /** Acción del aviso, por ejemplo «Deshacer» tras borrar o cobrar. */
  action?: { label: string; onClick: () => void };
  onDismiss?: () => void;
}

export function Toast({ message, kind = "success", action, onDismiss }: ToastProps) {
  return (
    <div className={styles.root} data-kind={kind} data-visible={message !== null || undefined}>
      <div role="status" aria-live="polite" aria-atomic="true" className={styles.message}>
        {message}
      </div>
      {message !== null && action ? (
        <button
          type="button"
          className={styles.action}
          onClick={() => {
            action.onClick();
            onDismiss?.();
          }}
        >
          {action.label}
        </button>
      ) : null}
      {message !== null && onDismiss ? (
        <button
          type="button"
          className={styles.close}
          aria-label="Cerrar aviso"
          onClick={onDismiss}
        >
          <span aria-hidden="true">×</span>
        </button>
      ) : null}
    </div>
  );
}
