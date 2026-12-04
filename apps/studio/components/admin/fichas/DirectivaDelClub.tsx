"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useStudio } from "@/components/studio/StudioContext";
import { Button } from "@/components/ui/foundation/Button";
import type { StaffDto } from "@/lib/dto";
import { cargarStaff, quitarMiembroStaffDeTemporada } from "@/lib/server/acciones/staff";
import { useCompeticiones } from "@/lib/useCompeticiones";
import EditorStaff from "../plantilla/EditorStaff";
import styles from "./Fichas.module.css";

type EstadoEditor = { clave: number; miembro: StaffDto | null } | null;

/**
 * La Directiva de la temporada en la ficha «UD Santiso». Es del club, no de una categoría: se
 * edita desde el Senior y solo el administrador, y solo la temporada activa. En Veteranos y en
 * temporadas pasadas es de consulta. El servidor vuelve a exigir administrador al guardar.
 */
export default function DirectivaDelClub({ categoria }: { categoria: string }) {
  const { acceso, showToast, showConfirm } = useStudio();
  const { temporadas, selectedSeasonId: temporadaId } = useCompeticiones(undefined, true);
  const temporada = temporadas.find((t) => t.id === temporadaId);
  const temporadaNombre = temporada?.nombre ?? "";
  const editable = acceso?.rol !== "tecnico" && categoria === "Senior" && !!temporada?.activa;

  const [miembros, setMiembros] = useState<StaffDto[] | null>(null);
  const [error, setError] = useState(false);
  const [editor, setEditor] = useState<EstadoEditor>(null);
  const generacion = useRef(0);

  const cargar = useCallback(async () => {
    if (!temporadaId) return;
    const esta = ++generacion.current;
    try {
      const lista = await cargarStaff("directiva", undefined, temporadaId);
      if (esta !== generacion.current) return;
      setMiembros(lista);
      setError(false);
    } catch {
      if (esta === generacion.current) setError(true);
    }
  }, [temporadaId]);

  useEffect(() => {
    const id = window.setTimeout(() => void cargar(), 0);
    return () => window.clearTimeout(id);
  }, [cargar]);

  function quitar(miembro: StaffDto) {
    showConfirm(
      `¿Quitar a ${miembro.nombre} (${miembro.cargo}) de la directiva de ${temporadaNombre}? Sus otras temporadas no se tocan.`,
      async () => {
        const resultado = await quitarMiembroStaffDeTemporada(miembro.inscripcion_id);
        if (!resultado.ok) {
          showToast(resultado.error, "error");
          return;
        }
        showToast(`${miembro.nombre} ya no está en la directiva`);
        void cargar();
      },
    );
  }

  return (
    <section className={styles.bloque} aria-label="Directiva">
      <div className={styles.bloqueCabecera}>
        <h3>Directiva{temporadaNombre ? ` · ${temporadaNombre}` : ""}</h3>
        {editable && (
          <Button size="sm" variant="secondary" onClick={() => setEditor({ clave: Date.now(), miembro: null })}>
            Añadir
          </Button>
        )}
      </div>
      {error ? (
        <p className={styles.nota}>No se pudo cargar la directiva.</p>
      ) : miembros === null ? (
        <p className={styles.nota}>Cargando…</p>
      ) : miembros.length === 0 ? (
        <p className={styles.nota}>Sin directiva apuntada en {temporadaNombre || "esta temporada"}.</p>
      ) : (
        <ul className={styles.lista}>
          {miembros.map((m) => (
            <li key={m.inscripcion_id}>
              {editable ? (
                <button
                  type="button"
                  className={styles.filaBoton}
                  onClick={() => setEditor({ clave: Date.now(), miembro: m })}
                  aria-label={`Editar a ${m.nombre}, ${m.cargo}`}
                >
                  <span>{m.nombre}</span>
                  <small>{m.cargo}</small>
                </button>
              ) : (
                <span>
                  {m.nombre}
                  <small>{m.cargo}</small>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {!editable && categoria !== "Senior" && (
        <p className={styles.nota}>La directiva es del club: se edita desde la ficha del Senior.</p>
      )}
      {editor && temporadaId && (
        <EditorStaff
          key={editor.clave}
          miembro={editor.miembro}
          destino={{ temporadaId, temporadaNombre, tipo: "Directiva" }}
          onCerrar={() => setEditor(null)}
          onQuitar={
            editor.miembro
              ? () => {
                  const m = editor.miembro!;
                  setEditor(null);
                  quitar(m);
                }
              : undefined
          }
          onGuardado={(guardado, alta) => {
            setEditor(null);
            showToast(alta ? `${guardado.nombre} añadido a la directiva` : "Cambios guardados");
            void cargar();
          }}
        />
      )}
    </section>
  );
}
