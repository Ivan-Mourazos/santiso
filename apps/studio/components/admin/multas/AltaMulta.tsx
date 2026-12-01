"use client";

import { useState } from "react";
import { Button } from "@/components/ui/foundation/Button";
import { Field, Select } from "@/components/ui/foundation/Fields";
import { hoyLocal } from "@/lib/jornada/semana";
import {
  centimosDe,
  euros,
  GRUPOS_MULTA,
  importeDeMulta,
  NOMBRE_GRUPO,
  OTRO_MOTIVO,
  unidadesDe,
  type PantallaMultas,
} from "@/lib/multas/modelo";
import { ponerMulta } from "@/lib/server/acciones/multas";
import { sinConexion } from "@/lib/resultado";
import type { FeedbackMultas } from "./RegistroMultas";
import styles from "./Multas.module.css";

export function AltaMulta({
  pantalla,
  personaClave,
  setPersonaClave,
  guardada,
  showToast,
}: {
  pantalla: PantallaMultas;
  personaClave: string;
  setPersonaClave: (clave: string) => void;
  guardada: (clave: string) => Promise<void>;
  showToast: FeedbackMultas["showToast"];
}) {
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
  const [ocupada, setOcupada] = useState(false);
  const persona = pantalla.personas.find((p) => p.clave === personaClave);
  const concepto = pantalla.conceptos.find((c) => c.id === conceptoId);
  const segunNormas = concepto
    ? importeDeMulta(
        concepto,
        unidadesDe(concepto, Number(unidades), elegidas),
        Boolean(persona?.adestrador),
      )
    : null;

  const jugadores = pantalla.personas.filter((p) => p.tipo === "jugador");
  const tecnicos = pantalla.personas.filter((p) => p.tipo === "staff");
  const activos = pantalla.conceptos.filter((c) => c.activo);

  async function poner(e: React.FormEvent) {
    e.preventDefault();
    if (!personaClave) return showToast("Elige a quién.", "error");
    if (!conceptoId) return showToast("Elige el motivo de la multa.", "error");
    if (libre && !motivo.trim()) return showToast("Escribe el motivo de la multa.", "error");
    if (libre && aMano === null) return showToast("Escribe el importe de la multa.", "error");
    const importe = aMano === null ? null : centimosDe(aMano);
    if (aMano !== null && importe === null) return showToast("El importe no es válido.", "error");
    setOcupada(true);
    try {
      const r = await ponerMulta({
        personaClave,
        conceptoId,
        motivo,
        unidades: Number(unidades) || 1,
        opciones: elegidas,
        importeCentimos: importe,
        fecha,
        nota,
      }).catch(sinConexion);
      if (!r.ok) return showToast(r.error, "error");
      await guardada(personaClave);
      showToast("Multa apuntada");
      // Se queda el motivo y la fecha: lo normal es apuntar a varios seguidos por lo mismo.
      setElegidas([]);
      setAMano(null);
      setNota("");
    } finally {
      setOcupada(false);
    }
  }

  return (
    <form className={styles.alta} onSubmit={(e) => void poner(e)} aria-label="Nueva multa">
      <Select
        label="A quién"
        value={personaClave}
        onChange={(e) => {
          setPersonaClave(e.target.value);
          setAMano(null);
        }}
      >
        <option value="">Elegir…</option>
        {jugadores.length > 0 && (
          <optgroup label="Jugadores">
            {jugadores.map((p) => (
              <option key={p.clave} value={p.clave}>
                {p.nombre} · {p.detalle}
              </option>
            ))}
          </optgroup>
        )}
        {tecnicos.length > 0 && (
          <optgroup label="Cuerpo técnico (pagan el doble)">
            {tecnicos.map((p) => (
              <option key={p.clave} value={p.clave}>
                {p.nombre} · {p.detalle}
              </option>
            ))}
          </optgroup>
        )}
      </Select>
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
          label="Importe (€)"
          inputMode="decimal"
          value={aMano ?? (segunNormas === null ? "" : euros(segunNormas).replace(" €", ""))}
          onChange={(e) => setAMano(e.target.value)}
          hint={
            persona?.adestrador && aMano === null && concepto
              ? "Cuerpo técnico: el doble."
              : undefined
          }
        />
        <Field label="Fecha" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
      </div>
      <Field
        label="Nota (opcional)"
        value={nota}
        onChange={(e) => setNota(e.target.value)}
        placeholder="Partido contra…, detalle…"
      />
      <Button type="submit" pending={ocupada} pendingLabel="Apuntando…">
        Poner multa
      </Button>
    </form>
  );
}
