"use client";

import { useCallback, useEffect, useState } from "react";
import { useStudio } from "@/components/studio/StudioContext";
import { Button } from "@/components/ui/foundation/Button";
import { ErrorState, LoadingState } from "@/components/ui/foundation/States";
import { hoyLocal } from "@/lib/jornada/semana";
import { CATEGORIA_MULTAS } from "@/lib/multas/modelo";
import { sinConexion } from "@/lib/resultado";
import { borrarAdestramento, cargarAdestramentos } from "@/lib/server/acciones/adestramentos";
import { EditorLista } from "./EditorLista";
import { VincularNormaDialog } from "./VincularNormaDialog";
import VistaAdestramentos from "./VistaAdestramentos";
import styles from "./Adestramentos.module.css";

type Carga = Extract<Awaited<ReturnType<typeof cargarAdestramentos>>, { ok: true }>["datos"];

export default function AdminAdestramentos({
  showConfirm: showConfirmProp,
}: {
  showConfirm?: (msg: string, fn: () => void) => void;
}) {
  const {
    params,
    setParams: setParamsStudio,
    navigate,
    showToast,
    showConfirm: showConfirmContext,
  } = useStudio();
  const confirmar = showConfirmProp ?? showConfirmContext;
  const setParams = useCallback(
    (patch: Record<string, string | null>, replace?: boolean) =>
      setParamsStudio(patch, replace, true),
    [setParamsStudio],
  );

  const [datos, setDatos] = useState<Carga | null>(null);
  const [error, setError] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [dialogoNorma, setDialogoNorma] = useState(false);
  const [guardadoId, setGuardadoId] = useState<string | null>(null);

  const vista = params.get("vista") === "asistencia" ? "asistencia" : "entrenos";
  const entrenoId = params.get("entreno");
  const modoRaw = params.get("modo");
  const modo = modoRaw === "crear" || modoRaw === "otro" || modoRaw === "editar" ? modoRaw : null;

  const cargar = useCallback(async (alCargar?: () => void) => {
    const r = await cargarAdestramentos(CATEGORIA_MULTAS).catch(sinConexion);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    alCargar?.();
    setDatos(r.datos);
    setError("");
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void cargar(), 0);
    return () => clearTimeout(t);
  }, [cargar]);

  const entrenoSeleccionado = datos?.entrenamientos.find((e) => e.id === entrenoId);
  const entrenoHoy = datos?.entrenamientos.find((e) => e.fecha === hoyLocal());

  useEffect(() => {
    if (!datos) return;
    if (modo === "editar" && !entrenoSeleccionado) {
      setParams({ entreno: null, modo: null }, true);
      return;
    }
    if (!modo && entrenoId && !entrenoSeleccionado) {
      setParams({ entreno: null }, true);
      return;
    }
    if (modo === "crear" && entrenoHoy) {
      setParams({ entreno: entrenoHoy.id, modo: "editar" }, true);
    }
  }, [datos, modo, entrenoId, entrenoSeleccionado, entrenoHoy, setParams]);

  if (!datos) {
    return error ? (
      <ErrorState
        title={error}
        action={<Button onClick={() => void cargar()}>Reintentar</Button>}
      />
    ) : (
      <LoadingState title="Cargando entrenamientos…" />
    );
  }

  async function borrar(id: string) {
    setOcupado(true);
    const r = await borrarAdestramento(id).catch(sinConexion);
    if (!r.ok) {
      setError(r.error);
    } else {
      setParams({ entreno: null, modo: null }, true);
      await cargar();
      showToast(
        ["Entrenamiento borrado.", ...r.datos.avisos].join(" "),
        r.datos.avisos.length > 0 ? "warning" : "success",
      );
    }
    setOcupado(false);
  }

  const mostrarEditor =
    (modo === "crear" && !entrenoHoy) ||
    modo === "otro" ||
    (modo === "editar" && Boolean(entrenoSeleccionado));
  const claveEditor =
    modo === "editar" && entrenoSeleccionado ? `editar:${entrenoSeleccionado.id}` : (modo ?? "");

  function abrirGuardado(id: string) {
    return cargar(() => {
      setParams({ vista: null, entreno: id, modo: null }, true);
      setGuardadoId(null);
    });
  }

  return (
    <div className={styles.panel}>
      <header className={styles.cabecera}>
        <h3>Adestramentos · {CATEGORIA_MULTAS}</h3>
        <p>{datos.temporada.nombre} · Asistencia y multas automáticas</p>
      </header>

      {error && (
        <div role="alert" className={styles.alertaError}>
          {error}{" "}
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void (guardadoId ? abrirGuardado(guardadoId) : cargar())}
          >
            Actualizar lista
          </Button>
        </div>
      )}

      {mostrarEditor && modo ? (
        <EditorLista
          key={claveEditor}
          datos={datos}
          modo={modo}
          entreno={modo === "editar" ? entrenoSeleccionado : undefined}
          onCancelar={() => {
            setParams({
              modo: null,
              entreno: modo === "editar" && entrenoSeleccionado ? entrenoSeleccionado.id : null,
            });
          }}
          onGuardado={async (nuevoId, avisos) => {
            setGuardadoId(nuevoId);
            await abrirGuardado(nuevoId);
            showToast(
              ["Asistencia guardada.", ...avisos].join(" "),
              avisos.length > 0 ? "warning" : "success",
              {
                label: "Ver multas",
                onClick: () => {
                  navigate("/admin/multas", "nav-forward");
                },
              },
            );
          }}
          onVincularNorma={() => setDialogoNorma(true)}
        />
      ) : (
        <VistaAdestramentos
          datos={datos}
          vista={vista}
          periodo={
            params.get("periodo") === "mes"
              ? "mes"
              : params.get("periodo") === "diez"
                ? "diez"
                : "temporada"
          }
          orden={params.get("orden") === "nombre" ? "nombre" : "asistencia"}
          onPeriodo={(periodo) =>
            setParams({ periodo: periodo === "temporada" ? null : periodo }, true)
          }
          onOrden={(orden) => setParams({ orden: orden === "asistencia" ? null : orden }, true)}
          detalleId={vista === "entrenos" ? entrenoId : null}
          onCambiarVista={(nuevaVista) => {
            setParams({
              vista: nuevaVista === "asistencia" ? "asistencia" : null,
              entreno: null,
              modo: null,
            });
          }}
          onDetalle={(id) => {
            setError("");
            setParams({ entreno: id, modo: null });
          }}
          onPasarHoy={() => {
            setError("");
            setParams({ vista: null, entreno: null, modo: "crear" });
          }}
          onOtroDia={() => {
            setError("");
            setParams({ vista: null, entreno: null, modo: "otro" });
          }}
          onEditar={(e) => {
            setError("");
            setParams({ vista: null, entreno: e.id, modo: "editar" });
          }}
          ocupado={ocupado}
          onVincularNorma={() => setDialogoNorma(true)}
          onBorrar={(id) =>
            confirmar(
              "¿Borrar entrenamiento y sus multas pendientes? Las pagadas se conservan.",
              () => {
                void borrar(id);
              },
            )
          }
        />
      )}

      {dialogoNorma && (
        <VincularNormaDialog
          open={dialogoNorma}
          onClose={() => setDialogoNorma(false)}
          conceptos={datos.conceptos}
          vinculos={datos.vinculos}
          onVinculos={(nuevos) => {
            setDatos((prev) => (prev ? { ...prev, vinculos: nuevos } : prev));
          }}
          onGuardado={() => {
            showToast("Normas de asistencia actualizadas.");
          }}
          onIrAMultas={() => {
            navigate("/admin/multas", "nav-forward");
          }}
        />
      )}
    </div>
  );
}
