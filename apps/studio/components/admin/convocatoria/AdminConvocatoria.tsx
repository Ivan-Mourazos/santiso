"use client";
import { MarcaBaja } from "../MarcaBaja";
import { DisciplinaPendiente } from "@/components/admin/liga/AvisosPartido";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CartelEquipo } from "@/components/admin/cartel/CartelEquipo";
import { SelectorPildora } from "@/components/admin/cartel/PaqueteAxenda";
import { useCartelAssets } from "@/components/admin/cartel/useCartelAssets";
import { useStudio, useUnsavedChanges } from "@/components/studio/StudioContext";
import { Button } from "@/components/ui/foundation/Button";
import { Field, Select, Textarea } from "@/components/ui/foundation/Fields";
import { AvisosPartido, avisoDe, MarcaAviso } from "@/components/admin/liga/AvisosPartido";
import { EmptyState, ErrorState, LoadingState, StateLink } from "@/components/ui/foundation/States";
import { nombreDeCartel } from "@/lib/alineacion/modelo";
import { nombreDePuesto } from "@/lib/plantilla/modelo";
import { aHex, COLOR_RIVAL_RESERVA } from "@/lib/cartel2/color";
import { type FormatoCartel } from "@/lib/cartel2/modelo";
import { diaCorto } from "@/lib/jornada/fecha";
import {
  convocatoriaInicial,
  errorDeConvocatoria,
  peticionDeConvocatoria,
  textoInstagramConvocatoria,
  textoWhatsApp,
  type Convocatoria,
  type ModoConvocatoria,
  type PantallaConvocatoria,
} from "@/lib/convocatoria/modelo";
import {
  cargarPantallaConvocatoria,
  guardarConvocatoria,
} from "@/lib/server/acciones/convocatoria";
import s from "./Convocatoria.module.css";

export default function AdminConvocatoria({
  categoria,
  partidoInicial,
  showToast,
}: {
  categoria: string;
  partidoInicial?: string | null;
  showToast: (msg: string, type?: "success" | "error") => void;
}) {
  const router = useRouter();
  const recursos = useCartelAssets("noso11");
  const [pantalla, setPantalla] = useState<PantallaConvocatoria | null>(null);
  const [c, setC] = useState<Convocatoria>(convocatoriaInicial([]));
  const [guardada, setGuardada] = useState<Convocatoria>(convocatoriaInicial([]));
  const [persistida, setPersistida] = useState(false);
  const [ocupada, setOcupada] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // El cartel no se guarda: se elige para quién y en qué formato, y se comparte al momento.
  const [modo, setModo] = useState<ModoConvocatoria>("vestuario");
  const [formato, setFormato] = useState<FormatoCartel>("publicacion");
  const generacion = useRef(0);
  const sucio = JSON.stringify(c) !== JSON.stringify(guardada);
  useUnsavedChanges(sucio);
  const { showConfirm } = useStudio();
  const cargar = useCallback(
    async (id: string | null) => {
      const turno = ++generacion.current;
      setOcupada(true);
      try {
        const r = await cargarPantallaConvocatoria(categoria, id);
        if (turno !== generacion.current) return;
        if (!r.ok) {
          setError(r.error);
          return;
        }
        setError(null);
        setPantalla(r.datos);
        setC(r.datos.convocatoria);
        setGuardada(r.datos.convocatoria);
        setPersistida(r.datos.guardada);
      } catch {
        if (turno === generacion.current) setError("No se pudo cargar la convocatoria.");
      } finally {
        if (turno === generacion.current) setOcupada(false);
      }
    },
    [categoria],
  );
  const invalidarCarga = useCallback(() => {
    ++generacion.current;
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => void cargar(partidoInicial ?? null), 0);
    return () => {
      window.clearTimeout(timer);
      invalidarCarga();
    };
  }, [cargar, partidoInicial, invalidarCarga]);

  const partido = pantalla?.partidos.find((p) => p.id === pantalla.partidoId);
  const bloqueada = Boolean(partido?.finalizado);
  const invalid = errorDeConvocatoria(c);
  function cambiar(patch: Partial<Convocatoria>) {
    setC((antes) => ({ ...antes, ...patch }));
  }
  async function guardar() {
    if (!partido) return false;
    const turno = generacion.current;
    const r = await guardarConvocatoria(partido.id, c);
    if (turno !== generacion.current) return false;
    if (!r.ok) {
      showToast(r.error, "error");
      return false;
    }
    setGuardada(c);
    setPersistida(true);
    return true;
  }
  async function ejecutar(accion: () => Promise<void>) {
    const turno = generacion.current;
    setOcupada(true);
    try {
      await accion();
    } catch {
      if (turno === generacion.current)
        showToast("No se pudo completar la operación. Vuelve a intentarlo.", "error");
    } finally {
      if (turno === generacion.current) setOcupada(false);
    }
  }
  /** El cartel en vivo con lo que hay en pantalla; se comparte solo cuando ya está guardado. */
  const peticion = useMemo(
    () =>
      partido && pantalla
        ? peticionDeConvocatoria(
            categoria,
            partido,
            pantalla.jugadores,
            c,
            {
              institucionales: (recursos.xuntaIsLeft
                ? [recursos.xunta, recursos.rfgf]
                : [recursos.rfgf, recursos.xunta]
              ).filter(Boolean),
              patrocinadores: recursos.sponsors,
              colorRival: aHex(COLOR_RIVAL_RESERVA),
            },
            { formato, modo },
          )
        : null,
    [partido, pantalla, categoria, c, recursos, formato, modo],
  );
  if (error)
    return (
      <ErrorState
        title="No se pudo cargar la convocatoria"
        detail={error}
        action={<Button onClick={() => void cargar(null)}>Reintentar</Button>}
      />
    );
  if (!pantalla) return <LoadingState title="Cargando convocatoria…" />;
  if (!partido)
    return (
      <EmptyState
        title={`${categoria} no tiene partidos por jugar.`}
        detail="Necesitas un partido pendiente para escoger quién va. Consulta en Liga la jornada de esta categoría."
        action={
          <StateLink href={`/admin/partidos?categoria=${encodeURIComponent(categoria)}`}>
            Ver jornadas
          </StateLink>
        }
      />
    );
  const texto = textoWhatsApp(partido, pantalla.jugadores, c);
  const bajas = new Set(
    pantalla.avisos.filter((a) => a.situacion !== "apercibido").map((a) => a.jugadorId),
  );
  for (const [id, b] of Object.entries(pantalla.bajas ?? {})) if (!b.duda) bajas.add(id);
  const noGuardar = ocupada || bloqueada || pantalla.migracionPendiente || Boolean(invalid);
  const sinGuardar = !bloqueada && (!persistida || sucio);
  const bloqueoCartel =
    invalid ??
    (pantalla.migracionPendiente
      ? "Falta aplicar la migración."
      : bloqueada && !persistida
        ? "Partido ya jugado sin convocatoria guardada: no hay cartel que compartir."
        : sinGuardar
          ? "Guarda la convocatoria para compartir el cartel."
          : null);

  return (
    <div className={s.panel}>
      <header className={s.partido}>
        <Select
          label="Partido"
          value={partido.id}
          disabled={ocupada}
          onChange={(e) => {
            const id = e.target.value;
            if (sucio) showConfirm("Hay cambios sin guardar. ¿Descartarlos?", () => cargar(id));
            else void cargar(id);
          }}
        >
          {pantalla.partidos.map((p) => (
            <option key={p.id} value={p.id}>
              J{p.jornada} · {p.rival.nombre}
              {p.finalizado ? " (jugado)" : ""}
            </option>
          ))}
        </Select>
        <h3>
          {partido.santisoLocal
            ? `${partido.santiso.nombre} – ${partido.rival.nombre}`
            : `${partido.rival.nombre} – ${partido.santiso.nombre}`}
        </h3>
        <p>
          {[diaCorto(partido.fecha), partido.fecha?.slice(11), partido.campo]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </header>
      {pantalla.migracionPendiente && (
        <p role="status">Migración de convocatorias pendiente de aplicar.</p>
      )}
      {bloqueada && (
        <p role="status">
          {persistida || c.jugadores.length > 0
            ? "Partido ya jugado: convocatoria de solo lectura."
            : "Partido ya jugado: no se guardó convocatoria."}
        </p>
      )}
      {pantalla.disciplinaPendiente && <DisciplinaPendiente />}
      <AvisosPartido avisos={pantalla.avisos.filter((a) => a.jugadorId === null)} />
      {/* Estado y cuenta en una sola línea: la lista empieza antes. */}
      <p className={s.contador} role="status">
        <span>{persistida && !sucio ? "Guardada" : sucio ? "Cambios sin guardar" : "Propuesta"}</span>
        {" · "}
        <b>{c.jugadores.length}</b> de {pantalla.jugadores.length} convocados
      </p>
      {[false, true].map((baja) => {
        const grupo = pantalla.jugadores.filter((j) => bajas.has(j.id) === baja);
        if (!grupo.length) return null;
        return (
          <section key={String(baja)}>
            {baja && <h4>No disponibles</h4>}
            <ul
              className={s.jugadores}
              aria-label={baja ? "No disponibles" : `Plantilla ${categoria}`}
            >
              {grupo.map((j) => {
                const aviso = avisoDe(pantalla.avisos, j.id);
                const seleccionado = c.jugadores.includes(j.id);
                const marca = pantalla.bajas?.[j.id];
                return (
                  <li key={j.id}>
                    <button
                      type="button"
                      aria-pressed={seleccionado}
                      aria-label={`Convocar: ${nombreDeCartel(j)}${aviso ? `, ${aviso.situacion}` : ""}${marca ? `, ${marca.duda ? "Duda · " : ""}${marca.texto}` : ""}`}
                      disabled={ocupada || bloqueada}
                      onClick={() =>
                        cambiar({
                          jugadores: seleccionado
                            ? c.jugadores.filter((id) => id !== j.id)
                            : [...c.jugadores, j.id],
                        })
                      }
                    >
                      <b>{j.dorsal ?? "—"}</b>
                      <span className={s.identidad}>
                        <span className={s.nombre}>{nombreDeCartel(j)}</span>
                        <small className={s.puesto}>{nombreDePuesto(j.posicion)}</small>
                        <MarcaAviso aviso={aviso} />
                        <MarcaBaja marca={marca} />
                      </span>
                      <span className={s.marcaSeleccion} aria-hidden="true">
                        {seleccionado ? "✓" : ""}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      {invalid && <p role="status">{invalid}</p>}
      <details className={s.detalles} open>
        <summary>Datos de la quedada</summary>
        <fieldset disabled={ocupada || bloqueada} className={s.campos}>
          <Field
            label="Hora de quedada"
            type="time"
            value={c.horaQuedada}
            onChange={(e) => cambiar({ horaQuedada: e.target.value })}
          />
          <Field
            label="Lugar de quedada"
            maxLength={200}
            value={c.lugarQuedada}
            onChange={(e) => cambiar({ lugarQuedada: e.target.value })}
          />
          <Field
            label="Equipación"
            maxLength={120}
            value={c.equipacion}
            onChange={(e) => cambiar({ equipacion: e.target.value })}
          />
          <Textarea
            label="Nota"
            rows={2}
            maxLength={400}
            value={c.nota}
            onChange={(e) => cambiar({ nota: e.target.value })}
          />
        </fieldset>
      </details>
      <details className={s.detalles}>
        <summary>Texto para WhatsApp</summary>
        <Textarea label="Convocatoria para WhatsApp" value={texto} readOnly rows={6} />
      </details>
      <div className={s.acciones}>
        <Button
          variant="secondary"
          disabled={ocupada || Boolean(invalid)}
          onClick={() =>
            void ejecutar(async () => {
              await navigator.clipboard.writeText(texto);
              showToast("Texto copiado");
            })
          }
        >
          Copiar texto
        </Button>
        <Button
          variant={!persistida || sucio ? "primary" : "secondary"}
          disabled={noGuardar}
          onClick={() =>
            void ejecutar(async () => {
              if ((!persistida || sucio) && !(await guardar())) return;
              router.push(
                `/admin/alineacion?categoria=${encodeURIComponent(categoria)}&partido=${partido.id}`,
              );
            })
          }
        >
          {!persistida || sucio ? "Guardar y pasar al once inicial" : "Pasar al once inicial"}
        </Button>
      </div>
      {peticion && (
        <CartelEquipo
          key={partido.id}
          nombre="Convocatoria"
          peticion={peticion}
          nombrePng={`convocatoria-${modo}-${formato === "historia" ? "9x16" : "4x5"}.png`}
          formato={formato}
          onFormato={setFormato}
          bloqueo={bloqueoCartel}
          accion={
            sinGuardar && !(bloqueada || pantalla.migracionPendiente || invalid)
              ? {
                  etiqueta: "Guardar convocatoria",
                  pendiente: ocupada,
                  onClick: () =>
                    void ejecutar(async () => {
                      if (await guardar()) showToast("Convocatoria guardada");
                    }),
                }
              : null
          }
          opciones={
            <>
              <SelectorPildora
                etiqueta="Para quién es el cartel"
                opciones={[
                  { id: "vestuario", nombre: "Vestuario", detalle: "WhatsApp" },
                  { id: "publica", nombre: "Pública", detalle: "Instagram" },
                ]}
                valor={modo}
                onChange={setModo}
              />
              {modo === "publica" && (
                <Button
                  variant="secondary"
                  aria-label="Copiar texto para Instagram"
                  onClick={() =>
                    void navigator.clipboard.writeText(textoInstagramConvocatoria(partido)).then(
                      () => showToast("Texto copiado"),
                      () => showToast("No se pudo copiar el texto.", "error"),
                    )
                  }
                >
                  Copiar texto
                </Button>
              )}
            </>
          }
          showToast={showToast}
        />
      )}
    </div>
  );
}
