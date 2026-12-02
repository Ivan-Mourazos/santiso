"use client";

import { sinConexion } from "@/lib/resultado";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/foundation/Button";
import { useStudio } from "@/components/studio/StudioContext";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/foundation/States";
import { Tabs } from "@/components/ui/foundation/Tabs";
import { CATEGORIA_MULTAS, type PantallaMultas } from "@/lib/multas/modelo";
import { cargarPantallaMultas } from "@/lib/server/acciones/multas";
import styles from "./Multas.module.css";
import { BoteMultas } from "./BoteMultas";
import { NormasMultas } from "./NormasMultas";
import { RegistroMultas, type FeedbackMultas } from "./RegistroMultas";

/**
 * Multas internas del club: se ponen desde el móvil en dos toques (quién y por qué; el importe
 * sale de las normas), se cobran y se ve el bote. Datos privados del vestuario.
 */
export default function AdminMultas({ showToast, showConfirm }: FeedbackMultas) {
  const { params } = useStudio();
  const persona = params.get("persona");
  const [pantalla, setPantalla] = useState<PantallaMultas | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pestana, setPestana] = useState("multas");

  const cargar = useCallback(async () => {
    const r = await cargarPantallaMultas().catch(sinConexion);
    if (!r.ok) return setError(r.error);
    setError(null);
    setPantalla(r.datos);
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => void cargar(), 0);
    return () => window.clearTimeout(id);
  }, [cargar]);

  if (error) {
    return (
      <ErrorState
        title="No se pudieron cargar las multas"
        detail={error}
        action={<Button onClick={() => void cargar()}>Reintentar</Button>}
      />
    );
  }
  if (!pantalla) return <LoadingState title="Cargando multas…" />;
  if (!pantalla.temporada) {
    return (
      <EmptyState
        title="No hay temporada activa."
        detail="Créala en Más › Club › Temporadas para empezar a apuntar multas."
      />
    );
  }

  return (
    <div className={styles.panel}>
      <header className={styles.cabecera}>
        <h3>
          Multas del {CATEGORIA_MULTAS} · {pantalla.temporada.nombre}
        </h3>
        <p>Registro interno del vestuario con informe descargable en PDF.</p>
      </header>
      {/* Cambiar de Bote a Normas con la animación compartida puede cerrar la página en WebKit. */}
      <Tabs
        label="Multas"
        value={pestana}
        onValueChange={setPestana}
        transicionCompartida={false}
        items={[
          {
            value: "multas",
            label: "Multas",
            content: (
              <RegistroMultas
                key={persona}
                personaEnlazada={persona}
                pantalla={pantalla}
                recargar={cargar}
                showToast={showToast}
                showConfirm={showConfirm}
              />
            ),
          },
          {
            value: "resumen",
            label: "Bote",
            content: <BoteMultas pantalla={pantalla} recargar={cargar} showToast={showToast} />,
          },
          {
            value: "normas",
            label: "Normas",
            content: (
              <NormasMultas
                conceptos={pantalla.conceptos}
                vinculos={pantalla.vinculos}
                onVinculos={(vinculos) =>
                  setPantalla((anterior) => anterior && { ...anterior, vinculos })
                }
                recargar={cargar}
                showToast={showToast}
              />
            ),
          },
        ]}
      />
    </div>
  );
}
