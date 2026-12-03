/**
 * Formulario de O Nadal do Santiso: la lotaría (sorteo, número, precio y puntos de venda) y,
 * si ese año lo hay, el sorteo do Baúl. Sin patrocinadores ni logos: solo el escudo del club.
 */
import React from "react";
import { ImagenFormularioCartel } from "./ImagenFormularioCartel";
import { Button } from "@/components/ui/foundation/Button";
import { Field, Select, Textarea } from "@/components/ui/foundation/Fields";
import { Deslizador, Toggle } from "./Common";
import styles from "./Formularios.module.css";
import {
  campanaLoteria,
  HUECO_BAUL,
  nombreCampanaLoteria,
  TEXTO_BAUL,
  type FormState,
  type FotoLoteria,
} from "./types";

interface Props {
  form: FormState;
  set: <K extends keyof FormState>(k: K, v: FormState[K]) => void;
  handleLoteriaFile: (campo: FotoLoteria, file: File | null) => Promise<boolean>;
}

/**
 * Número, precios y puntos de venda vienen de una campaña concreta. Al pasar a otra (otro año u
 * otro sorteo) no se borra nada: se avisa de que son de la anterior hasta que se den por revisados.
 */
function AvisoCampana({ form, set }: Pick<Props, "form" | "set">) {
  const campana = campanaLoteria(form);
  if (campana === form.loteriaCampanaRevisada) return null;
  return (
    <div className={styles.avisoCampana} role="status">
      <p>
        Campaña <b>{nombreCampanaLoteria(campana)}</b>: el número, los precios y los puntos de
        venda son de <b>{nombreCampanaLoteria(form.loteriaCampanaRevisada)}</b>. Revísalos antes de
        publicar; no se ha borrado nada.
      </p>
      <Button
        variant="secondary"
        size="sm"
        onClick={() => set("loteriaCampanaRevisada", campana)}
      >
        Ya están revisados
      </Button>
    </div>
  );
}

export const FormLoteria: React.FC<Props> = ({ form, set, handleLoteriaFile }) => (
  <div className={styles.formularioEditorial}>
    <Field
      label="Título"
      placeholder="Xa está dispoñible"
      value={form.loteriaTitulo}
      onChange={(e) => set("loteriaTitulo", e.target.value)}
    />
    <Field
      label="Subtítulo"
      hint="Vacío, sale el sorteo y su día: «Lotaría de Nadal 2026 · Sorteo do 22 de decembro»."
      value={form.loteriaSubtitulo}
      onChange={(e) => set("loteriaSubtitulo", e.target.value)}
    />
    <fieldset className={styles.grupoEditorial}>
      <legend>Datos del boleto</legend>
      <div className={styles.dosCampos}>
        <Select
          label="Sorteo"
          value={form.loteriaSorteo}
          onChange={(e) => set("loteriaSorteo", e.target.value as FormState["loteriaSorteo"])}
        >
          <option value="nadal">Nadal (22 de decembro)</option>
          <option value="neno">Neno (6 de xaneiro)</option>
        </Select>
        <Field
          label="Año de Nadal"
          type="number"
          inputMode="numeric"
          value={String(form.loteriaAnio)}
          onChange={(e) => {
            const anio = Number(e.target.value);
            if (anio >= 2000 && anio <= 2100) set("loteriaAnio", anio);
          }}
        />
      </div>
      <AvisoCampana form={form} set={set} />
      <Field
        label="Número"
        hint="Cinco cifras. Si el club juega dos, sepáralos con una coma."
        placeholder="14712"
        inputMode="numeric"
        value={form.loteriaNumeros}
        onChange={(e) => set("loteriaNumeros", e.target.value)}
      />
      <div className={styles.dosCampos}>
        <Field
          label="Precio total (€)"
          placeholder="22"
          inputMode="decimal"
          value={form.loteriaPrezo}
          onChange={(e) => set("loteriaPrezo", e.target.value)}
        />
        <Field
          label="Juega (€)"
          hint="El resto sale como donativo."
          placeholder="20"
          inputMode="decimal"
          value={form.loteriaXoga}
          onChange={(e) => set("loteriaXoga", e.target.value)}
        />
      </div>
      <ImagenFormularioCartel
        etiqueta="Foto del décimo"
        subir="Subir foto o escaneo del décimo"
        url={form.loteriaDecimoFoto}
        onQuitar={() => void handleLoteriaFile("loteriaDecimoFoto", null)}
        onFile={(f) => handleLoteriaFile("loteriaDecimoFoto", f)}
      />
    </fieldset>
    <Textarea
      label="Puntos de venda"
      hint="Un sitio por línea."
      placeholder={"A Barbería de Iago\nCafetaría Solaina\nCampo de fútbol (días de partido)"}
      rows={6}
      value={form.loteriaPuntos}
      onChange={(e) => set("loteriaPuntos", e.target.value)}
    />
    <Textarea
      label="Otras formas de comprarla"
      hint="Sale debajo de los puntos de venda."
      rows={2}
      value={form.loteriaNota}
      onChange={(e) => set("loteriaNota", e.target.value)}
    />
    <div className={styles.interruptores}>
      <Toggle
        label="Sorteo do Baúl"
        active={form.loteriaBaul}
        onClick={() => set("loteriaBaul", !form.loteriaBaul)}
      />
    </div>
    {form.loteriaBaul && (
      <>
        <ImagenFormularioCartel
          etiqueta="Foto del baúl"
          subir="Subir la foto del baúl"
          url={form.loteriaBaulFoto}
          onFile={(f) => handleLoteriaFile("loteriaBaulFoto", f)}
          onQuitar={() => void handleLoteriaFile("loteriaBaulFoto", null)}
        />
        {form.loteriaBaulFoto && (
          <div className={styles.encuadre}>
            <h5>Encuadre de la foto (sale cuadrada)</h5>
            <Deslizador
              label="Desplazamiento horizontal"
              min={0}
              max={1}
              step={0.01}
              value={form.loteriaBaulX}
              onChange={(v) => set("loteriaBaulX", v)}
              extremos={["Izquierda", "Derecha"]}
            />
            <Deslizador
              label="Desplazamiento vertical"
              min={0}
              max={1}
              step={0.01}
              value={form.loteriaBaulY}
              onChange={(v) => set("loteriaBaulY", v)}
              extremos={["Arriba", "Abajo"]}
            />
            <Deslizador
              label="Zoom"
              min={1}
              max={4}
              step={0.01}
              value={Math.max(1, form.loteriaBaulZoom)}
              onChange={(v) => set("loteriaBaulZoom", v)}
            />
          </div>
        )}
        <Textarea
          label="Cómo participar"
          hint={
            form.loteriaBaulTexto.includes(HUECO_BAUL)
              ? `Falta por cubrir: cambia «${HUECO_BAUL}» por los sitios donde se puede firmar.`
              : "Una línea por cosa. Si acaba en «:», sale como apartado en amarillo."
          }
          rows={7}
          value={form.loteriaBaulTexto}
          onChange={(e) => set("loteriaBaulTexto", e.target.value)}
        />
        {form.loteriaBaulTexto.trim() !== TEXTO_BAUL && (
          <div>
            <Button variant="secondary" onClick={() => set("loteriaBaulTexto", TEXTO_BAUL)}>
              Volver al texto de siempre
            </Button>
          </div>
        )}
      </>
    )}
  </div>
);
