"use client";
import { etiquetaMinuto } from "@/lib/directo/reloj";
import type { EventoDirecto, PantallaDirecto } from "@/lib/directo/tipos";
import { ICONO_DIRECTO, NOMBRE_DIRECTO, agruparCierre, descripcion, marcador } from "./modelo";
import s from "./Directo.module.css";

/** Lo apuntado, agrupado por tipo, para repasarlo con el árbitro al cerrar el acta. */
export function CierreActa({
  pantalla,
  eventos,
}: {
  pantalla: PantallaDirecto;
  eventos: EventoDirecto[];
}) {
  const { partido, reloj, jugadores } = pantalla;
  const m = marcador(partido, eventos);
  return (
    <section className={s.cierre} aria-label="Para cerrar el acta">
      <h3>
        {partido.local} {m.local} – {m.visitante} {partido.visitante}
      </h3>
      {eventos.length === 0 && <p className={s.nota}>Todavía no hay nada apuntado.</p>}
      {agruparCierre(eventos).map(({ titulo, eventos: delBloque }) => (
        <section key={titulo}>
          <h4>
            {titulo} ({delBloque.length})
          </h4>
          <ol className={s.cierreLista} role="list" aria-label={titulo}>
            {delBloque.map((e) => (
              <li key={e.id} data-lado={e.lado}>
                <div className={s.cierreArriba}>
                  <span className={s.minuto}>
                    {etiquetaMinuto(e.parte, e.minuto, reloj.duracionParte) || "—"} · {e.parte}ª
                    parte
                  </span>
                  <span>
                    {ICONO_DIRECTO[e.tipo]} {NOMBRE_DIRECTO[e.tipo]}
                  </span>
                  {e.tipo !== "nota" && (
                    <span className={s.lado}>{e.lado === "propio" ? "Nosotros" : "Rival"}</span>
                  )}
                </div>
                <div className={s.cierreQuien}>{descripcion(e, jugadores)}</div>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </section>
  );
}
