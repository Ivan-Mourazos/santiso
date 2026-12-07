import s from "./Chevron.module.css";

/** Flecha decorativa: abajo (desplegable), izquierda o derecha (anterior/siguiente). */
export function Chevron({ dir = "abajo", className }: { dir?: "abajo" | "izq" | "der"; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={className ? `${s.chevron} ${className}` : s.chevron}
      data-dir={dir}
    />
  );
}
