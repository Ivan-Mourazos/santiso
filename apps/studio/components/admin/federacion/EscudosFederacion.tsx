"use client";
/* eslint-disable @next/next/no-img-element -- las imágenes de media local requieren sesión */

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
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

function Miniatura({ clave, version }: { clave: string; version: string }) {
  return (
    <img src={urlMedia(clave)} alt={`Escudo ${version}`} width={44} height={44} loading="lazy" />
  );
}

function ImagenComparada({
  clave,
  titulo,
  alt,
}: {
  clave: string | null;
  titulo: string;
  alt: string;
}) {
  return (
    <figure>
      <div className={s.fondoEscudo}>
        {clave ? <img src={urlMedia(clave)} alt={alt} /> : <span aria-hidden="true">—</span>}
      </div>
      <figcaption>{titulo}</figcaption>
    </figure>
  );
}

function ImagenesEscudo({ ficha }: { ficha: EscudoParaRevisar }) {
  const { original, propuesto, hermano, club, generico, sustituyeGenerico } = ficha;
  return (
    <div className={s.imagenesEscudo}>
      <ImagenComparada
        clave={hermano ? propuesto : original}
        titulo={
          hermano
            ? `Escudo de ${hermano}`
            : original
              ? "Federación (original)"
              : "Sin escudo en la federación"
        }
        alt={hermano ? `Escudo de ${hermano}` : `Escudo de ${club} en la federación`}
      />
      <ImagenComparada
        clave={hermano ? original : propuesto}
        titulo={
          hermano
            ? `Para: ${club}`
            : sustituyeGenerico
              ? "Genérico actual"
              : generico
                ? "Genérico"
                : propuesto
                  ? "Propuesto"
                  : "Sin propuesta"
        }
        alt={
          hermano
            ? `Escudo de ${club} en la federación`
            : generico
              ? `Escudo genérico para ${club}`
              : `Escudo propuesto para ${club}`
        }
      />
    </div>
  );
}

function AccionesEscudo({
  ficha,
  pendiente,
  revisar,
}: {
  ficha: EscudoParaRevisar;
  pendiente: DecisionEscudo | null;
  revisar: (decision: DecisionEscudo, nota?: string | null) => Promise<void>;
}) {
  const cerrada = ficha.estado === "aceptado" || ficha.estado === "rechazado";
  const ocupado = pendiente !== null;
  function repetir(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const nota = new FormData(evento.currentTarget).get("nota");
    void revisar("repetir", typeof nota === "string" ? nota : null);
  }

  if (ficha.estado === "generando") return null;
  return (
    <div className={s.botonesEscudo}>
      {!cerrada && (
        <>
          {ficha.estado === "propuesto" && !ficha.sustituyeGenerico && (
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
          {(!ficha.sustituyeGenerico || ficha.original) && (
            <Button
              variant="ghost"
              disabled={ocupado}
              pending={pendiente === "descartar"}
              onClick={() => void revisar("descartar")}
            >
              {ficha.sustituyeGenerico
                ? "Conservar genérico"
                : ficha.hermano
                  ? "Rechazar"
                  : "Descartar"}
            </Button>
          )}
        </>
      )}
      {ficha.estado !== "aceptado" && !ficha.hermano && !ficha.sustituyeGenerico && (
        <details className={s.opcionesEscudo}>
          <summary>Opciones</summary>
          <form className={s.botonesEscudo} onSubmit={repetir} aria-label="Repetir generación">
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
        </details>
      )}
      {ficha.equipos.map(({ id, nombre, categoria }) => (
        <Link
          className={s.subirEscudo}
          key={id}
          inert={ocupado}
          href={`/admin/equipos?${new URLSearchParams({ categoria, editarEquipo: id })}`}
        >
          Subir imagen · {nombre} ({categoria})
        </Link>
      ))}
    </div>
  );
}

function FichaEscudo({
  ficha,
  abierta,
  onAlternar,
  botonRef,
  errorRevision,
  pendiente,
  revisar,
  navegacion,
}: {
  ficha: EscudoParaRevisar;
  abierta: boolean;
  onAlternar: () => void;
  botonRef: (nodo: HTMLButtonElement | null) => void;
  errorRevision: string | null;
  pendiente: DecisionEscudo | null;
  revisar: (decision: DecisionEscudo, nota?: string | null) => Promise<void>;
  navegacion: {
    indice: number;
    total: number;
    onAnterior: () => void;
    onSiguiente: () => void;
  } | null;
}) {
  const id = useId();
  const panelId = useId();
  const nota = ficha.sustituyeGenerico
    ? ficha.original
      ? "Original disponible"
      : "Buscando original"
    : ficha.hermano
      ? ficha.estado === "aceptado"
        ? `Escudo de ${ficha.hermano}`
        : `¿Usar el escudo de ${ficha.hermano}?`
      : ficha.generico
        ? "Escudo genérico"
        : ficha.estado === "propuesto"
          ? "Pendiente de revisión"
          : GRUPOS.find(({ estado }) => estado === estadoFicha(ficha))?.titulo;

  return (
    <article
      className={s.fichaEscudo}
      aria-labelledby={id}
      data-abierta={abierta || undefined}
      onKeyDown={(evento) => {
        if (evento.key === "Escape" && abierta && pendiente === null) {
          evento.stopPropagation();
          onAlternar();
        }
      }}
    >
      <button
        ref={botonRef}
        type="button"
        className={s.resumenEscudo}
        aria-label={`Comparar escudos de ${ficha.club}`}
        aria-expanded={abierta}
        aria-controls={panelId}
        onClick={(evento) => {
          // WebKit no enfoca el botón al pulsarlo con el puntero.
          evento.currentTarget.focus({ preventScroll: true });
          onAlternar();
        }}
      >
        <span>
          <strong id={id}>{ficha.club}</strong>
          <span className={s.nota}>{nota}</span>
        </span>
        <span className={s.comparacionEscudos}>
          {ficha.original && <Miniatura clave={ficha.original} version="original" />}
          {ficha.propuesto && <Miniatura clave={ficha.propuesto} version="propuesto" />}
          <span className={s.chevronEscudo} aria-hidden="true" />
        </span>
      </button>
      {ficha.error && !ficha.sinOriginal && <p className={s.nota}>{ficha.error}</p>}
      {abierta && (
        <section
          id={panelId}
          className={s.contenidoEscudo}
          data-comparacion-escudo={ficha.clubCodigo}
          aria-label={ficha.club}
        >
          <ImagenesEscudo ficha={ficha} />
          {errorRevision && (
            <p className={s.aviso} role="alert">
              {errorRevision}
            </p>
          )}
          <AccionesEscudo
            key={ficha.clubCodigo}
            ficha={ficha}
            pendiente={pendiente}
            revisar={revisar}
          />
          {navegacion && (
            <nav className={s.navegacionEscudos} aria-label="Propuestas pendientes">
              <Button
                variant="secondary"
                disabled={pendiente !== null}
                aria-disabled={navegacion.indice === 0}
                onClick={navegacion.onAnterior}
              >
                Anterior
              </Button>
              <span aria-live="polite" className={s.nota}>
                {navegacion.indice + 1} de {navegacion.total}
              </span>
              <Button
                variant="secondary"
                disabled={pendiente !== null}
                aria-disabled={navegacion.indice === navegacion.total - 1}
                onClick={navegacion.onSiguiente}
              >
                Siguiente
              </Button>
            </nav>
          )}
        </section>
      )}
    </article>
  );
}

export default function EscudosFederacion({
  showToast,
}: {
  showToast: (mensaje: string, tipo?: "success" | "error") => void;
}) {
  const [lista, setLista] = useState<EscudoParaRevisar[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [seleccion, setSeleccion] = useState<string | null>(null);
  const [pendiente, setPendiente] = useState<DecisionEscudo | null>(null);
  const [errorRevision, setErrorRevision] = useState<string | null>(null);
  const botonesRef = useRef<Record<string, HTMLButtonElement | null>>({});
  const ficha = lista?.find(({ clubCodigo }) => clubCodigo === seleccion);
  const propuestas = lista?.filter(({ estado }) => estado === "propuesto") ?? [];
  const indice = propuestas.findIndex(({ clubCodigo }) => clubCodigo === seleccion);
  const refrescar = useCallback(async () => {
    const r = await cargarEscudosRfgf().catch(sinConexion);
    if (r.ok) setLista(r.datos);
    setError(r.ok ? null : r.error);
    return r.ok ? r.datos : null;
  }, []);
  useEffect(() => {
    const id = window.setTimeout(() => void refrescar(), 0);
    return () => window.clearTimeout(id);
  }, [refrescar]);

  function seleccionar(codigo: string | null, devolverFocoA?: string) {
    setErrorRevision(null);
    setSeleccion(codigo);
    if (codigo === null && devolverFocoA) {
      window.requestAnimationFrame(() => botonesRef.current[devolverFocoA]?.focus());
    }
  }

  async function revisar(decision: DecisionEscudo, nota: string | null = null) {
    if (!ficha || pendiente) return;
    setPendiente(decision);
    setErrorRevision(null);
    try {
      const r = await revisarEscudoRfgf({
        clubCodigo: ficha.clubCodigo,
        actualizadoEn: ficha.actualizadoEn,
        decision,
        nota,
      }).catch(sinConexion);
      const nueva = await refrescar();
      if (!r.ok) {
        if (nueva && !nueva.some(({ clubCodigo }) => clubCodigo === ficha.clubCodigo)) {
          seleccionar(null);
          showToast(r.error, "error");
        } else {
          setErrorRevision(r.error);
        }
        return;
      }
      if (decision === "repetir") showToast("Escudo puesto en cola.");
      else if (decision === "descartar")
        showToast(
          ficha.sustituyeGenerico
            ? "Escudo genérico conservado."
            : ficha.hermano
              ? "Coincidencia rechazada. Escudo puesto en cola."
              : "Propuesta descartada.",
        );
      else showToast("Escudo guardado.");

      const restantes = nueva?.filter(({ estado }) => estado === "propuesto") ?? [];
      const codigos = new Set(restantes.map(({ clubCodigo }) => clubCodigo));
      const siguiente = propuestas
        .slice(indice + 1)
        .find(({ clubCodigo }) => codigos.has(clubCodigo));
      seleccionar(siguiente?.clubCodigo ?? restantes[0]?.clubCodigo ?? null);
    } finally {
      setPendiente(null);
    }
  }

  return (
    <section className={s.revisionEscudos} aria-labelledby="titulo-escudos">
      <header className={s.cabeceraEscudos}>
        <h2 id="titulo-escudos">Escudos para revisar</h2>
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
          const fichas = lista.filter((item) => estadoFicha(item) === estado);
          if (!fichas.length) return null;
          return (
            <details key={estado} className={s.bloque} open={abierto}>
              <summary>
                {titulo} ({fichas.length})
              </summary>
              {fichas.map((item) => {
                const abierta = seleccion === item.clubCodigo;
                return (
                  <FichaEscudo
                    key={item.clubCodigo}
                    ficha={item}
                    abierta={abierta}
                    botonRef={(nodo) => {
                      botonesRef.current[item.clubCodigo] = nodo;
                    }}
                    onAlternar={() =>
                      abierta
                        ? seleccionar(null, item.clubCodigo)
                        : seleccionar(item.clubCodigo)
                    }
                    errorRevision={abierta ? errorRevision : null}
                    pendiente={abierta ? pendiente : null}
                    revisar={revisar}
                    navegacion={
                      abierta && indice >= 0
                        ? {
                            indice,
                            total: propuestas.length,
                            onAnterior: () => {
                              if (indice > 0) seleccionar(propuestas[indice - 1]!.clubCodigo);
                            },
                            onSiguiente: () => {
                              if (indice + 1 < propuestas.length)
                                seleccionar(propuestas[indice + 1]!.clubCodigo);
                            },
                          }
                        : null
                    }
                  />
                );
              })}
            </details>
          );
        })}
    </section>
  );
}
