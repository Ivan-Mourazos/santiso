"use client";

import { useRef, useState } from "react";
import { compartirArchivos, descargarArchivos } from "@/components/admin/cartel/compartirArchivos";
import { Button } from "@/components/ui/foundation/Button";
import { Dialog } from "@/components/ui/foundation/Dialog";
import { Select } from "@/components/ui/foundation/Fields";
import {
  ESTADOS_INFORME_MULTAS,
  NOMBRE_ESTADO_INFORME_MULTAS,
  type EstadoInformeMultas,
} from "@/lib/multas/modelo";
import styles from "./Multas.module.css";

export function ExportarMultas({
  estadoInicial = "pendientes",
  boteInicial = false,
}: {
  estadoInicial?: EstadoInformeMultas;
  boteInicial?: boolean;
}) {
  const [abierto, setAbierto] = useState(false);
  const [estado, setEstado] = useState(estadoInicial);
  const [bote, setBote] = useState(boteInicial);
  const [ocupado, setOcupado] = useState(false);
  const [archivo, setArchivo] = useState<File | null>(null);
  const [error, setError] = useState("");
  const selector = useRef<HTMLSelectElement>(null);
  const puedeCompartir =
    archivo && typeof navigator.share === "function" && navigator.canShare?.({ files: [archivo] });

  function abrir() {
    setEstado(estadoInicial);
    setBote(boteInicial);
    setArchivo(null);
    setError("");
    setAbierto(true);
  }

  async function generar(evento: React.FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (ocupado || archivo) return;
    setError("");
    setOcupado(true);
    try {
      const respuesta = await fetch(`/api/multas/pdf?estado=${estado}&bote=${bote ? 1 : 0}`);
      if (respuesta.status === 401) {
        setError("La sesión ha caducado. Vuelve a entrar para generar el PDF.");
        return;
      }
      if (!respuesta.ok || respuesta.headers.get("Content-Type") !== "application/pdf") {
        setError("No se pudo generar el PDF. Vuelve a intentarlo.");
        return;
      }
      const nombre = respuesta.headers.get("Content-Disposition")?.match(/filename="([^"]+)"/)?.[1];
      setArchivo(
        new File([await respuesta.blob()], nombre ?? "santiso-multas.pdf", {
          type: "application/pdf",
        }),
      );
    } catch {
      setError("No se pudo conectar con el Studio para generar el PDF.");
    } finally {
      setOcupado(false);
    }
  }

  return (
    <>
      <Button variant="secondary" aria-haspopup="dialog" onClick={abrir}>
        PDF
      </Button>
      <Dialog
        open={abierto}
        onClose={() => setAbierto(false)}
        title="Informe de multas"
        initialFocusRef={selector}
        pending={ocupado}
        mobilePresentation="sheet"
      >
        <form className={styles.formularioPdf} onSubmit={generar}>
          <Select
            ref={selector}
            label="Estado"
            value={estado}
            disabled={ocupado}
            onChange={(evento) => {
              setEstado(evento.target.value as EstadoInformeMultas);
              setArchivo(null);
              setError("");
            }}
          >
            {ESTADOS_INFORME_MULTAS.map((valor) => (
              <option key={valor} value={valor}>
                {NOMBRE_ESTADO_INFORME_MULTAS[valor]}
              </option>
            ))}
          </Select>
          <label className={styles.casilla}>
            <input
              type="checkbox"
              checked={bote}
              disabled={ocupado}
              onChange={(evento) => {
                setBote(evento.target.checked);
                setArchivo(null);
                setError("");
              }}
            />
            Incluir bote
          </label>
          {error && (
            <p className={styles.negativo} role="alert">
              {error}
            </p>
          )}
          {archivo ? (
            <>
              <p className={styles.nota} role="status">
                PDF listo.
              </p>
              <div className={styles.filtros}>
                {puedeCompartir && (
                  <Button
                    onClick={() => void compartirArchivos([archivo], "Multas de la UD Santiso", "")}
                  >
                    Compartir
                  </Button>
                )}
                <Button
                  variant={puedeCompartir ? "secondary" : "primary"}
                  onClick={() => void descargarArchivos([archivo])}
                >
                  Descargar
                </Button>
              </div>
            </>
          ) : (
            <Button type="submit" pending={ocupado} pendingLabel="Generando PDF…">
              Generar PDF
            </Button>
          )}
        </form>
      </Dialog>
    </>
  );
}
