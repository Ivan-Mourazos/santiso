"use client";
/* eslint-disable @next/next/no-img-element -- las imágenes de media local requieren sesión */

import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/foundation/Button";
import { Field } from "@/components/ui/foundation/Fields";
import { cargarEscudosRfgf, revisarEscudoRfgf } from "@/lib/server/acciones/escudos-rfgf";
import type { DecisionEscudo, EscudoParaRevisar } from "@/lib/server/rfgf/escudos";
import { urlMedia } from "@/lib/media";
import { sinConexion } from "@/lib/resultado";
import s from "./Federacion.module.css";

const ESTADOS = {
  generando: "Generando",
  propuesto: "Pendiente de revisión",
  error: "Error",
};

function Comparacion({ clave, titulo }: { clave: string; titulo: string }) {
  return (
    <figure>
      <img src={urlMedia(clave)} alt={`Escudo ${titulo.toLowerCase()}`} width={200} height={200} />
      <figcaption>{titulo}</figcaption>
    </figure>
  );
}

function FichaEscudo({
  ficha,
  refrescar,
  showToast,
}: {
  ficha: EscudoParaRevisar;
  refrescar: () => Promise<void>;
  showToast: (mensaje: string, tipo?: "success" | "error") => void;
}) {
  const id = useId();
  const [pendiente, setPendiente] = useState<DecisionEscudo | null>(null);
  const ocupado = pendiente !== null || ficha.estado === "generando";
  const revisar = async (decision: DecisionEscudo, nota: string | null = null) => {
    if (ocupado) return;
    setPendiente(decision);
    try {
      const r = await revisarEscudoRfgf({
        clubCodigo: ficha.clubCodigo,
        actualizadoEn: ficha.actualizadoEn,
        decision,
        nota,
      }).catch(sinConexion);
      if (!r.ok) showToast(r.error, "error");
      else if (decision === "repetir") showToast("Escudo puesto en cola.");
      else if (decision === "descartar") showToast("Propuesta descartada.");
      else showToast("Escudo guardado.");
      await refrescar();
    } finally {
      setPendiente(null);
    }
  };
  function repetir(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const nota = new FormData(evento.currentTarget).get("nota");
    void revisar("repetir", typeof nota === "string" ? nota : null);
  }

  return (
    <article className={s.fichaEscudo} aria-labelledby={id}>
      <h4 id={id}>{ficha.club}</h4>
      <p className={s.nota}>
        {ficha.equipos.map(({ nombre, categoria }) => `${nombre} (${categoria})`).join(" · ")}
      </p>
      <p className={s.nota}>
        {ficha.estado === "pendiente"
          ? ficha.original
            ? "En cola para generar"
            : "En cola para descargar el original"
          : ESTADOS[ficha.estado]}
        {ficha.intentos > 0 && ` · ${ficha.intentos} de 3 intentos fallidos`}
      </p>
      {ficha.error && <p className={s.aviso}>{ficha.error}</p>}
      {(ficha.original || ficha.propuesto) && (
        <div className={s.comparacionEscudos}>
          {ficha.original && <Comparacion clave={ficha.original} titulo="Original" />}
          {ficha.propuesto && <Comparacion clave={ficha.propuesto} titulo="Propuesto" />}
        </div>
      )}
      {ficha.estado !== "generando" && (
        <>
          <div className={s.botonesEscudo}>
            {ficha.estado === "propuesto" && (
              <Button
                disabled={ocupado}
                pending={pendiente === "aceptar"}
                onClick={() => void revisar("aceptar")}
              >
                Aceptar
              </Button>
            )}
            {ficha.original && (
              <Button
                variant="secondary"
                disabled={ocupado}
                pending={pendiente === "federacion"}
                onClick={() => void revisar("federacion")}
              >
                Usar el de la federación
              </Button>
            )}
            <Button
              variant="ghost"
              disabled={ocupado}
              pending={pendiente === "descartar"}
              onClick={() => void revisar("descartar")}
            >
              Descartar
            </Button>
          </div>
          <form className={s.botonesEscudo} onSubmit={repetir} aria-labelledby={id}>
            {ficha.original && (
              <Field
                label="Nota para corregir el escudo (opcional)"
                name="nota"
                maxLength={500}
                defaultValue={ficha.nota ?? ""}
                disabled={ocupado}
              />
            )}
            <Button
              type="submit"
              variant="secondary"
              disabled={ocupado}
              pending={pendiente === "repetir"}
            >
              {ficha.estado === "propuesto" ? "Repetir" : "Reintentar"}
            </Button>
          </form>
        </>
      )}
    </article>
  );
}

export function EscudosFederacion({
  showToast,
}: {
  showToast: (mensaje: string, tipo?: "success" | "error") => void;
}) {
  const [lista, setLista] = useState<EscudoParaRevisar[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refrescar = useCallback(async () => {
    const r = await cargarEscudosRfgf().catch(sinConexion);
    if (r.ok) setLista(r.datos);
    setError(r.ok ? null : r.error);
  }, []);
  useEffect(() => {
    const id = window.setTimeout(() => void refrescar(), 0);
    return () => window.clearTimeout(id);
  }, [refrescar]);

  return (
    <section className={s.revisionEscudos} id="escudos" aria-labelledby="titulo-escudos">
      <header className={s.botonesEscudo}>
        <h3 id="titulo-escudos">Escudos para revisar</h3>
        <Button variant="secondary" onClick={() => void refrescar()}>
          Actualizar lista
        </Button>
      </header>
      {error && (
        <p className={s.aviso} role="alert">
          {error}
        </p>
      )}
      {!error && !lista && (
        <p role="status" className={s.nota}>
          Cargando escudos…
        </p>
      )}
      {lista?.length === 0 && <p className={s.nota}>No hay escudos pendientes.</p>}
      {lista?.map((ficha) => (
        <FichaEscudo
          key={`${ficha.clubCodigo}:${ficha.actualizadoEn}`}
          ficha={ficha}
          refrescar={refrescar}
          showToast={showToast}
        />
      ))}
    </section>
  );
}
