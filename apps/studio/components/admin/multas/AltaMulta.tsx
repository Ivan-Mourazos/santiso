"use client";

import { useId, useState, type FormEvent } from "react";
import { claveNombre } from "@santiso/domain";
import { Button } from "@/components/ui/foundation/Button";
import { Dialog } from "@/components/ui/foundation/Dialog";
import { Field, Select } from "@/components/ui/foundation/Fields";
import { hoyLocal } from "@/lib/jornada/semana";
import {
  centimosDe,
  euros,
  FACTOR_ADESTRADOR,
  GRUPOS_MULTA,
  importeDeMulta,
  NOMBRE_GRUPO,
  OTRO_MOTIVO,
  unidadesDe,
  type PantallaMultas,
  type PersonaMulta,
} from "@/lib/multas/modelo";
import { ponerMultas, type ReciboAltaMultas } from "@/lib/server/acciones/multas";
import { sinConexion } from "@/lib/resultado";
import { EscudeteMultas } from "./EscudeteMultas";
import styles from "./Multas.module.css";

export function AltaMulta({
  pantalla,
  personaInicial,
  cerrar,
  guardada,
}: {
  pantalla: PantallaMultas;
  personaInicial: string;
  cerrar: () => void;
  guardada: (recibo: ReciboAltaMultas, claves: string[], seguir: boolean) => Promise<void>;
}) {
  const formId = useId();
  const selectorId = useId();
  const [claves, setClaves] = useState(personaInicial ? [personaInicial] : []);
  const [selectorAbierto, setSelectorAbierto] = useState(!personaInicial);
  const [busqueda, setBusqueda] = useState("");
  const [conceptoId, setConceptoId] = useState("");
  /** Motivo escrito a mano, cuando no está en las normas. */
  const [motivo, setMotivo] = useState("");
  const libre = conceptoId === OTRO_MOTIVO;
  const [unidades, setUnidades] = useState("1");
  /** Opciones marcadas del concepto («Medias 1ª», «Peto»…): cada una es una unidad. */
  const [elegidas, setElegidas] = useState<string[]>([]);
  /** Importe escrito a mano; `null` = el de las normas. */
  const [aMano, setAMano] = useState<string | null>(null);
  const [fecha, setFecha] = useState(() => hoyLocal());
  const [nota, setNota] = useState("");
  const [ocupada, setOcupada] = useState<"cerrar" | "seguir" | null>(null);
  const [error, setError] = useState("");
  const seleccion = new Set(claves);
  const seleccionadas = pantalla.personas.filter((persona) => seleccion.has(persona.clave));
  const activos = pantalla.conceptos.filter((c) => c.activo);
  const concepto = activos.find((c) => c.id === conceptoId);
  const tecnicoSolo = seleccionadas.length === 1 && Boolean(seleccionadas[0]?.adestrador);
  const segunNormas = concepto
    ? importeDeMulta(concepto, unidadesDe(concepto, Number(unidades), elegidas), false)
    : null;
  const manual = aMano === null ? null : centimosDe(aMano);
  const base = aMano === null ? segunNormas : manual;
  const importes = seleccionadas.map((persona) => {
    const factor = persona.adestrador && !(tecnicoSolo && aMano !== null) ? FACTOR_ADESTRADOR : 1;
    const importe = base === null ? null : base * factor;
    return { persona, importe: Number.isSafeInteger(importe) ? importe : null };
  });
  const total = importes.reduce((suma, { importe }) => suma + (importe ?? 0), 0);
  const totalVisible =
    Number.isSafeInteger(total) && total > 0 && importes.every(({ importe }) => importe !== null);
  const consulta = claveNombre(busqueda);
  const visibles = pantalla.personas.filter(
    (persona) =>
      !consulta ||
      claveNombre(persona.nombre).includes(consulta) ||
      String(persona.dorsal) === consulta ||
      (persona.adestrador && claveNombre(detalleTecnico(persona)).includes(consulta)),
  );
  const grupos = [
    { tipo: "jugador", titulo: "Jugadores" },
    { tipo: "staff", titulo: "Cuerpo técnico ×2" },
  ] as const;

  function alternar(persona: PersonaMulta) {
    const nuevas = seleccion.has(persona.clave)
      ? claves.filter((clave) => clave !== persona.clave)
      : [...claves, persona.clave];
    const soloTecnicoDespues =
      nuevas.length === 1 && pantalla.personas.some((p) => p.clave === nuevas[0] && p.adestrador);
    if (tecnicoSolo !== soloTecnicoDespues) setAMano(null);
    setClaves(nuevas);
    setError("");
  }

  async function poner(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (ocupada) return;
    if (!claves.length) return setError("Elige a quién.");
    if (!libre && !concepto) return setError("Elige el motivo de la multa.");
    if (libre && !motivo.trim()) return setError("Escribe el motivo de la multa.");
    if (libre && aMano === null) return setError("Escribe el importe de la multa.");
    if (!totalVisible) return setError("El importe no es válido.");
    if (!pantalla.temporada) return setError("No hay temporada activa.");
    const boton = (e.nativeEvent as SubmitEvent).submitter;
    const seguir = boton instanceof HTMLButtonElement && boton.value === "seguir";
    setError("");
    setOcupada(seguir ? "seguir" : "cerrar");
    try {
      const r = await ponerMultas({
        temporadaId: pantalla.temporada.id,
        personasClaves: claves,
        conceptoId,
        motivo,
        unidades: Number(unidades) || 1,
        opciones: elegidas,
        importeCentimos: manual,
        fecha,
        nota,
      }).catch(sinConexion);
      if (!r.ok) return setError(r.error);
      if (seguir) {
        setClaves([]);
        setSelectorAbierto(true);
        setBusqueda("");
        setAMano(null);
        setNota("");
      }
      await guardada(r.datos, claves, seguir);
    } finally {
      setOcupada(null);
    }
  }

  return (
    <Dialog
      open
      onClose={cerrar}
      title="Nueva multa"
      pending={ocupada !== null}
      mobilePresentation="sheet"
      footer={
        <div className={styles.accionesAlta}>
          {error && (
            <p className={styles.errorAlta} role="alert">
              {error}
            </p>
          )}
          <Button
            type="submit"
            form={formId}
            disabled={ocupada === "seguir"}
            pending={ocupada === "cerrar"}
            pendingLabel="Apuntando…"
          >
            {claves.length > 1
              ? `Poner ${claves.length} multas${totalVisible ? ` · ${euros(total)}` : ""}`
              : "Poner multa"}
          </Button>
          <Button
            type="submit"
            form={formId}
            value="seguir"
            variant="secondary"
            disabled={ocupada === "cerrar"}
            pending={ocupada === "seguir"}
            pendingLabel="Apuntando…"
          >
            Poner y seguir
          </Button>
        </div>
      }
    >
      <form id={formId} onSubmit={(e) => void poner(e)} aria-label="Nueva multa">
        <fieldset className={styles.alta} disabled={ocupada !== null}>
          <fieldset className={styles.selectorPersonas}>
            <legend>A quién</legend>
            {importes.length > 0 && (
              <ul className={styles.chipsAlta} aria-label="Personas seleccionadas">
                {importes.map(({ persona, importe }) => (
                  <li key={persona.clave}>
                    <button
                      className={styles.chipAlta}
                      type="button"
                      aria-label={`Quitar a ${persona.nombre}${importe !== null ? `, ${euros(importe)}` : ""}`}
                      onClick={() => alternar(persona)}
                    >
                      <span>{persona.nombre}</span>
                      {importe !== null && <strong>{euros(importe)}</strong>}
                      <span aria-hidden="true">×</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <Button
              variant="secondary"
              aria-expanded={selectorAbierto}
              aria-controls={selectorAbierto ? selectorId : undefined}
              onClick={() => setSelectorAbierto(!selectorAbierto)}
            >
              {selectorAbierto
                ? "Cerrar selector"
                : claves.length
                  ? "Cambiar selección"
                  : "Elegir personas"}
            </Button>
            {selectorAbierto && (
              <div className={styles.selectorAbierto} id={selectorId}>
                <Field
                  label="Buscar personas"
                  placeholder="Nombre o dorsal"
                  type="search"
                  value={busqueda}
                  onChange={(e) => setBusqueda(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.preventDefault();
                  }}
                />
                {visibles.length ? (
                  <div className={styles.personasAlta}>
                    {grupos.map(({ tipo, titulo }) => {
                      const gente = visibles.filter((persona) => persona.tipo === tipo);
                      return (
                        gente.length > 0 && (
                          <fieldset key={tipo} className={styles.grupoAlta}>
                            <legend>{titulo}</legend>
                            {gente.map((persona) => (
                              <button
                                key={persona.clave}
                                type="button"
                                className={styles.personaAlta}
                                aria-pressed={seleccion.has(persona.clave)}
                                onClick={() => alternar(persona)}
                              >
                                <EscudeteMultas persona={persona} nombre={persona.nombre} />
                                <span className={styles.nombreAlta}>
                                  <strong>{persona.nombre}</strong>
                                  {persona.adestrador && <small>{detalleTecnico(persona)}</small>}
                                </span>
                                <span className={styles.marcaAlta} aria-hidden="true">
                                  ✓
                                </span>
                              </button>
                            ))}
                          </fieldset>
                        )
                      );
                    })}
                  </div>
                ) : (
                  <p className={styles.vacio}>No hay personas con esa búsqueda.</p>
                )}
              </div>
            )}
          </fieldset>
          <Select
            label="Motivo"
            value={conceptoId}
            onChange={(e) => {
              setConceptoId(e.target.value);
              setAMano(null);
              setUnidades("1");
              setElegidas([]);
            }}
          >
            <option value="">Elegir…</option>
            {GRUPOS_MULTA.map((grupo) => (
              <optgroup key={grupo} label={NOMBRE_GRUPO[grupo]}>
                {activos
                  .filter((c) => c.grupo === grupo)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre} — {euros(c.importeCentimos)}
                    </option>
                  ))}
              </optgroup>
            ))}
            <option value={OTRO_MOTIVO}>Otro motivo (escribirlo)…</option>
          </Select>
          {libre && (
            <Field
              label="Motivo de la multa"
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Non poñer bote no bar…"
            />
          )}
          {concepto?.porUnidad && concepto.opciones.length > 0 && (
            <fieldset className={styles.opciones}>
              <legend>Qué falta ({euros(concepto.importeCentimos)} cada una)</legend>
              {concepto.opciones.map((opcion) => {
                const marcada = elegidas.includes(opcion);
                return (
                  <Button
                    key={opcion}
                    size="sm"
                    variant={marcada ? "primary" : "secondary"}
                    aria-pressed={marcada}
                    onClick={() => {
                      setAMano(null);
                      setElegidas(
                        marcada ? elegidas.filter((o) => o !== opcion) : [...elegidas, opcion],
                      );
                    }}
                  >
                    {opcion}
                  </Button>
                );
              })}
            </fieldset>
          )}
          <div className={styles.importes}>
            {concepto?.porUnidad && concepto.opciones.length === 0 && (
              <Field
                label="Unidades"
                type="number"
                min={1}
                inputMode="numeric"
                value={unidades}
                onChange={(e) => {
                  setUnidades(e.target.value);
                  setAMano(null);
                }}
              />
            )}
            <Field
              label={claves.length > 1 ? "Importe base (€)" : "Importe (€)"}
              inputMode="decimal"
              value={
                aMano ??
                (segunNormas === null
                  ? ""
                  : euros(segunNormas * (tecnicoSolo ? FACTOR_ADESTRADOR : 1)).replace(" €", ""))
              }
              onChange={(e) => setAMano(e.target.value)}
              hint={
                claves.length > 1
                  ? "El cuerpo técnico paga el doble de la base."
                  : tecnicoSolo && aMano === null && concepto
                    ? "Cuerpo técnico: el doble."
                    : undefined
              }
            />
            <Field
              label="Fecha"
              type="date"
              value={fecha}
              onChange={(e) => setFecha(e.target.value)}
            />
          </div>
          <Field
            label="Nota (opcional)"
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            placeholder="Partido contra…, detalle…"
          />
        </fieldset>
      </form>
    </Dialog>
  );
}

function detalleTecnico(persona: PersonaMulta) {
  return persona.detalle.replace(/^Senior(?: · )?/, "");
}
