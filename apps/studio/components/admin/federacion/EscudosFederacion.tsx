"use client";
/* eslint-disable @next/next/no-img-element -- las imágenes de media local requieren sesión */

import Link from "next/link";
import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/foundation/Button";
import { Field } from "@/components/ui/foundation/Fields";
import { cargarEscudosRfgf, revisarEscudoRfgf } from "@/lib/server/acciones/escudos-rfgf";
import type { DecisionEscudo, EscudoParaRevisar } from "@/lib/server/rfgf/escudos";
import { urlMedia } from "@/lib/media";
import { sinConexion } from "@/lib/resultado";
import s from "./Federacion.module.css";

const GRUPOS = [
  { estado: "propuesto", titulo: "Por decidir", abierto: true },
  { estado: "generando", titulo: "Generando", abierto: false },
  { estado: "pendiente", titulo: "En cola", abierto: false },
  { estado: "sin-original", titulo: "En cola para genérico", abierto: false },
  { estado: "error", titulo: "Errores", abierto: false },
  { estado: "rechazado", titulo: "Rechazados", abierto: false },
  { estado: "aceptado", titulo: "Aceptados", abierto: false },
] as const;

function estadoFicha(ficha: EscudoParaRevisar) {
  return ficha.estado === "error" && ficha.sinOriginal ? "sin-original" : ficha.estado;
}

function Comparacion({ clave, titulo }: { clave: string; titulo: string }) {
  return (
    <figure>
      <img
        src={urlMedia(clave)}
        alt={`Escudo ${titulo.toLowerCase()}`}
        width={44}
        height={44}
        loading="lazy"
      />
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
  const cerrada = ficha.estado === "aceptado" || ficha.estado === "rechazado";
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
      else if (decision === "descartar")
        showToast(
          ficha.hermano
            ? "Coincidencia rechazada. Escudo puesto en cola."
            : "Propuesta descartada.",
        );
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
      <div className={s.resumenEscudo}>
        <div>
          <h4 id={id}>{ficha.club}</h4>
          <p className={s.nota}>
            {ficha.hermano
              ? ficha.estado === "aceptado"
                ? `Escudo de ${ficha.hermano}`
                : `¿Usar el escudo de ${ficha.hermano}?`
              : ficha.generico
                ? "Escudo genérico"
                : ficha.estado === "propuesto"
                  ? "Pendiente de revisión"
                  : GRUPOS.find(({ estado }) => estado === estadoFicha(ficha))?.titulo}
          </p>
          {ficha.error && !ficha.sinOriginal && <p className={s.nota}>{ficha.error}</p>}
        </div>
        {(ficha.original || ficha.propuesto) && (
          <div className={s.comparacionEscudos}>
            {ficha.original && <Comparacion clave={ficha.original} titulo="Original" />}
            {ficha.propuesto && <Comparacion clave={ficha.propuesto} titulo="Propuesto" />}
          </div>
        )}
      </div>
      {ficha.estado !== "generando" && (
        <div className={s.botonesEscudo}>
          {!cerrada && (
            <>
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
                  Usar original
                </Button>
              )}
              <Button
                variant="ghost"
                disabled={ocupado}
                pending={pendiente === "descartar"}
                onClick={() => void revisar("descartar")}
              >
                {ficha.hermano ? "Rechazar" : "Descartar"}
              </Button>
            </>
          )}
          <details className={s.opcionesEscudo}>
            <summary>Opciones</summary>
            {ficha.estado !== "aceptado" && !ficha.hermano && (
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
            )}
            {ficha.equipos.map(({ id, nombre, categoria }) => (
              <Link
                className={s.enlaceActa}
                key={id}
                href={`/admin/equipos?${new URLSearchParams({ categoria, editarEquipo: id })}`}
              >
                Subir imagen · {nombre} ({categoria})
              </Link>
            ))}
          </details>
        </div>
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
      {lista?.length === 0 && <p className={s.nota}>No hay escudos en la cola.</p>}
      {lista &&
        GRUPOS.map(({ estado, titulo, abierto }) => {
          const fichas = lista.filter((ficha) => estadoFicha(ficha) === estado);
          if (!fichas.length) return null;
          return (
            <details key={estado} className={s.bloque} open={abierto}>
              <summary>
                {titulo} ({fichas.length})
              </summary>
              {fichas.map((ficha) => (
                <FichaEscudo
                  key={`${ficha.clubCodigo}:${ficha.actualizadoEn}`}
                  ficha={ficha}
                  refrescar={refrescar}
                  showToast={showToast}
                />
              ))}
            </details>
          );
        })}
    </section>
  );
}
