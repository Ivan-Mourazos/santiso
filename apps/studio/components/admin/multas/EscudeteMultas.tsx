import { lineaDe } from "@/lib/cartel2/tactica";
import { iniciales } from "@/lib/iniciales";
import type { PersonaMulta } from "@/lib/multas/modelo";
import styles from "./EscudeteMultas.module.css";

export function EscudeteMultas({ persona, nombre }: { persona?: PersonaMulta; nombre: string }) {
  return (
    <span
      className={styles.escudete}
      data-escudete
      data-linea={lineaDe(persona?.posicion ?? null) ?? undefined}
      aria-hidden="true"
    >
      {persona?.fotoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- foto local de plantilla
        <img src={persona.fotoUrl} alt="" />
      ) : (
        (persona?.dorsal ?? iniciales(nombre))
      )}
    </span>
  );
}
