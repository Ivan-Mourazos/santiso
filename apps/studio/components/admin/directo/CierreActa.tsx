"use client";
import { useState } from "react";
import { Button } from "@/components/ui/foundation/Button";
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
  const [aviso, setAviso] = useState("");
  async function copiar() {
    const lineas = [partido.local + " " + m.local + " – " + m.visitante + " " + partido.visitante];
    for (const { titulo, eventos: grupo } of agruparCierre(eventos)) {
      lineas.push(titulo);
      for (const e of grupo)
        lineas.push(
          [
            e.parte + "ª parte",
            etiquetaMinuto(e.parte, e.minuto, reloj.duracionParte),
            NOMBRE_DIRECTO[e.tipo],
            e.tipo === "nota" ? "" : e.lado,
            descripcion(e, jugadores),
          ]
            .filter(Boolean)
            .join(" · "),
        );
    }
    try {
      await navigator.clipboard.writeText(lineas.join("\n"));
      setAviso("Resumen copiado");
    } catch {
      setAviso(lineas.join("\n"));
    }
  }
  return (
    <section className={s.cierre} aria-label="Para cerrar el acta">
      <h3>
        {partido.local} {m.local} – {m.visitante} {partido.visitante}
      </h3>
      <Button onClick={copiar}>Copiar resumen</Button>
      {aviso && (
        <p role="status" style={{ whiteSpace: "pre-line" }}>
          {aviso}
        </p>
      )}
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
