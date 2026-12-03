"use client";

import { useEffect, useMemo, useState } from "react";
import { avisoTitulares, TITULARES } from "@/lib/alineacion/modelo";
import { LIMITE_INSTAGRAM, textoInstagram } from "@/lib/cartel/instagram";

// UI Components & Hooks
import { TEMAS_MULTIUSOS, TEMPLATES, type MultiusosTema, type TemplateId } from "./cartel/types";
import { useCartelForm } from "./cartel/useCartelForm";
import { useOptionalStudio } from "@/components/studio/StudioContext";
import { Button } from "@/components/ui/foundation/Button";
import { TraerPartidoRfgf } from "./federacion/TraerPartidoRfgf";
import { ErrorState, LoadingState } from "@/components/ui/foundation/States";
import styles from "./cartel/Cartel.module.css";
import { useCartelAssets } from "./cartel/useCartelAssets";
import { FormCronoloxia } from "./cartel/FormCronoloxia";
import { FormProximos } from "./cartel/FormProximos";
import PilotoCartel from "./cartel/PilotoCartel";
import { FormMultiusos, TEMAS } from "./cartel/FormMultiusos";
import { Toggle } from "./cartel/Common";
import { FormClasificacion } from "./cartel/FormClasificacion";
import { FormComunicado } from "./cartel/FormComunicado";
import { FormFichaxe } from "./cartel/FormFichaxe";
import { FormLoteria } from "./cartel/FormLoteria";
import { PaqueteAxenda, SelectorFormato } from "./cartel/PaqueteAxenda";
import { PaqueteDespues } from "./cartel/PaqueteDespues";
import { EditorTactico } from "./cartel/EditorTactico";
import { useDespues } from "./cartel/useDespues";
import { Flecha, Collapsible } from "@/components/ui/foundation/Collapsible";
import { EventosPartido } from "./cartel/EventosPartido";
import { Select } from "@/components/ui/foundation/Fields";
import type { FormatoCartel } from "@/lib/cartel2/modelo";

interface Props {
  /** Plantilla elegida en la cabecera del panel (`?plantilla=`). */
  templateId?: string;
  /** Partido que cargar al abrir, desde la pantalla «Jornada». */
  partidoInicial?: string | null;
  /** «Próximos encuentros» abierto desde «Jornada»: se rellena solo. */
  rellenarProximos?: boolean;
  /** Tema del anuncio con el que abrir (`?tema=`), desde el catálogo de carteles. */
  temaInicial?: string | null;
  showToast: (msg: string, type?: "success" | "error") => void;
}

/** Carteles del club, sin partido: no necesitan los partidos, actas ni campos de la temporada. */
const CARTELES_CLUB = ["clasificacion", "comunicado", "multiusos", "loteria"];

export default function GeneradorCartel({
  templateId,
  partidoInicial,
  rellenarProximos = false,
  temaInicial = null,
  showToast,
}: Props) {
  const studio = useOptionalStudio();
  const tipo = templateId || "proximos";
  const {
    form,
    set,
    equipos,
    jugadores,
    elegirJugadorFichaxe,
    jugFileName,
    handleRivalSelect,
    handleRivalFile,
    handleJugadorFile,
    handleMultiusosFile,
    handleLoteriaFile,
    cargarApuntes,
    addEvent,
    updateEvent,
    removeEvent,
    updateMatch,
    handleMatchRivalFile,
    dbMatches,
    jugadoresPartidoId,
    errorPartido,
    loadMatchFromDb,
    refrescarPartido,
    resetForm,
    errorDatos,
    cargandoDatos,
    reintentarDatos,
  } = useCartelForm(partidoInicial, {
    // Desde el catálogo o Inicio el enlace trae la categoría: el formulario empieza por ella.
    categoria: studio?.params.get("categoria"),
    carga: tipo === "fichaxe" ? "fichaje" : CARTELES_CLUB.includes(tipo) ? "club" : "partidos",
  });

  // El partido elegido queda en la dirección: al ir a la ficha de un equipo y volver atrás,
  // la pantalla abre con el mismo partido.
  const elegirPartido: typeof loadMatchFromDb = (m) => {
    loadMatchFromDb(m);
    studio?.setParams({ partido: m.id }, true);
  };
  // Fichajes, comunicados y celebraciones son el anuncio con su tema ya puesto.
  useEffect(() => {
    if (tipo === "multiusos" && temaInicial && TEMAS_MULTIUSOS.includes(temaInicial))
      set("multiusosTema", temaInicial as MultiusosTema);
    // Solo al abrir: después el tema lo cambia quien hace el cartel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [copied, setCopied] = useState(false);
  const [formato, setFormato] = useState<FormatoCartel>("publicacion");

  const tipoForAssets: TemplateId = TEMPLATES.some((t) => t.id === tipo)
    ? (tipo as TemplateId)
    : "proximos";
  const assetUrls = useCartelAssets(tipoForAssets);

  // ── Texto de Instagram: se genera del formulario y se puede retocar antes de copiarlo. Lo
  // retocado vale mientras el texto generado no cambie; si cambian los datos, manda el nuevo.
  // «Después del partido»: el Resultado y O Noso 11, juntos en un carrusel.
  const partidoDelCartel =
    tipo === "despues" ? dbMatches.find((m) => m.id === form.partido_id) : undefined;
  const despues = useDespues({
    partido: partidoDelCartel,
    formato,
    form,
    jugadoresPartidoId,
    plantilla: jugadores
      .filter((j) => j.categoria === form.categoria)
      .map((j) => ({
        id: j.id,
        jugadorId: j.id,
        nome: j.apodo?.trim() || j.nombre,
        dorsal: j.dorsal == null ? "" : String(j.dorsal),
        eCapitan: Boolean(j.capitan),
        posicion: j.posicion ?? null,
      })),
    equipos,
    recursos: assetUrls,
  });

  const textoGenerado = useMemo(
    () => textoInstagram(tipoForAssets, tipo === "despues" ? despues.formulario : form),
    [tipoForAssets, form, tipo, despues.formulario],
  );
  const [edicion, setEdicion] = useState<{ base: string; texto: string } | null>(null);
  const instagramText = edicion && edicion.base === textoGenerado ? edicion.texto : textoGenerado;
  const retocado = instagramText !== textoGenerado;

  async function handleCopyInstagram() {
    if (!instagramText) return;
    try {
      await navigator.clipboard.writeText(instagramText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast("No se pudo copiar. Selecciona el texto y cópialo.", "error");
    }
  }

  const instagram = (
    <section className={styles.instagram} aria-label="Texto para Instagram">
      <div className={styles.instagramCabecera}>
        <div>
          <h4>Texto para Instagram</h4>
          <p>Sale de los datos del cartel. Puedes retocarlo aquí antes de copiarlo.</p>
        </div>
        <div className={styles.instagramAcciones}>
          {retocado && (
            <Button variant="secondary" size="sm" onClick={() => setEdicion(null)}>
              Restablecer
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={handleCopyInstagram}>
            {copied ? "Copiado" : "Copiar texto"}
          </Button>
        </div>
      </div>
      <textarea
        value={instagramText}
        onChange={(e) => setEdicion({ base: textoGenerado, texto: e.target.value })}
        aria-label="Texto para Instagram"
        rows={Math.min(18, instagramText.split("\n").length + 1)}
      />
      <p className={styles.instagramContador} data-excede={instagramText.length > LIMITE_INSTAGRAM}>
        {instagramText.length} / {LIMITE_INSTAGRAM} caracteres
      </p>
    </section>
  );

  if (tipo === "despues" && cargandoDatos)
    return <LoadingState title="Buscando los partidos de la temporada…" />;

  const errorPartidos = errorDatos && (
    <ErrorState
      title="No se pudieron cargar los partidos"
      detail="Vuelve a leer la temporada para poder elegir una jornada."
      action={<Button onClick={reintentarDatos}>Reintentar</Button>}
    />
  );

  if (tipo === "despues") {
    if (errorDatos) return errorPartidos;
    const partido = partidoDelCartel;
    const conPartido = Boolean(despues.partidoId);
    return (
      <div className={styles.pantalla}>
        <div className={styles.despues}>
          <FormCronoloxia
            form={form}
            set={set}
            equipos={equipos}
            jugadores={jugadores}
            handleRivalSelect={handleRivalSelect}
            handleRivalFile={handleRivalFile}
            addEvent={addEvent}
            updateEvent={updateEvent}
            removeEvent={removeEvent}
            dbMatches={dbMatches}
            loadMatchFromDb={elegirPartido}
            tipo="cronoloxia"
            conEventos={false}
          />
          {partido?.competicion_enlazada && partido.categoria !== "Veteranos" && (
            <TraerPartidoRfgf
              key={partido.id}
              partidoId={partido.id}
              competicionId={partido.competicion_id ?? null}
              onNovedades={() => refrescarPartido(partido.id)}
            />
          )}
          {errorPartido && (
            <ErrorState
              title={errorPartido}
              action={
                <Button onClick={() => partido && loadMatchFromDb(partido)}>Reintentar</Button>
              }
            />
          )}
          {conPartido && despues.sinMarcador && (
            <p role="status">Sin marcador. Podrás generar el resultado cuando se publique.</p>
          )}
          {conPartido && !despues.sinMarcador && !errorPartido && (
            <>
              <details className={styles.seccion} name="despues">
                <summary>
                  <span>Carteles</span>
                  <Flecha />
                </summary>
                <div className={styles.seccionContenido}>
                  <SelectorFormato formato={formato} onChange={setFormato} />
                  {despues.guardados ? (
                    <PaqueteDespues
                      key={despues.partidoId}
                      partidoId={despues.partidoId!}
                      guardados={despues.guardados}
                      preparar={despues.preparar}
                      firma={despues.firma}
                      antesDeGuardar={despues.guardarFinal}
                      formato={formato}
                      soloResultado={Boolean(form.actaPendiente)}
                      showToast={showToast}
                      previa={(paso) => (
                        <PilotoCartel
                          tipo={paso === "resultado" ? "despues" : "noso11"}
                          form={despues.formulario}
                          recursos={assetUrls}
                          equipos={equipos}
                          showToast={showToast}
                          formato={formato}
                          soloVista
                          colocacion={paso === "noso11" ? despues.colocacion : null}
                        />
                      )}
                    />
                  ) : (
                    <LoadingState title="Cargando carteles del partido…" />
                  )}
                  {despues.guardados && !form.actaPendiente && (
                    <>
                      {despues.faltan > 0 && (
                        <p role="status">{avisoTitulares(TITULARES - despues.faltan)}</p>
                      )}
                      <details className={styles.seccionInterior}>
                        <summary>
                          <span>Cambiar el once</span>
                          <Flecha />
                        </summary>
                        <p>
                          {despues.formulario.oncePrevisto
                            ? "Once propuesto para el cartel."
                            : "Titulares del acta."}
                        </p>
                        <EditorTactico
                          modoOnce
                          jugadores={despues.jugadores}
                          colocacion={despues.colocacion}
                          onCambio={despues.cambiarColocacion}
                        />
                      </details>
                    </>
                  )}
                  {despues.guardados && textoGenerado && instagram}
                </div>
              </details>
              {despues.guardados && !form.actaPendiente && (
                <details className={styles.seccion} name="despues">
                  <summary>
                    <span>
                      Eventos <small>{form.events.length}</small>
                    </span>
                    <Flecha />
                  </summary>
                  <div className={styles.seccionContenido}>
                    {partido?.categoria === "Senior" && (
                      <Button
                        variant="secondary"
                        onClick={async () => {
                          const aviso = await cargarApuntes();
                          if (aviso) showToast(aviso.mensaje, aviso.error ? "error" : "success");
                        }}
                      >
                        Cargar apuntes del Directo
                      </Button>
                    )}
                    <EventosPartido
                      eventos={form.events}
                      jugadores={jugadores.filter((j) => j.categoria === form.categoria)}
                      addEvent={addEvent}
                      updateEvent={updateEvent}
                      removeEvent={removeEvent}
                      titulo={false}
                    />
                  </div>
                </details>
              )}
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className={styles.pantalla}>
      {tipo === "proximos" ? errorPartidos : errorDatos && <ErrorState title={errorDatos} />}
      <div className={styles.columnas}>
        <section className={styles.formulario} aria-label="Datos del cartel">
          {/* Template-specific fields */}
          {tipo === "proximos" && <SelectorFormato formato={formato} onChange={setFormato} />}
          {tipo === "proximos" && (
            <FormProximos
              form={form}
              set={set}
              updateMatch={updateMatch}
              handleMatchRivalFile={handleMatchRivalFile}
              equipos={equipos}
              dbMatches={dbMatches}
              rellenarAlAbrir={rellenarProximos}
            />
          )}
          {tipo === "multiusos" && (
            <FormMultiusos form={form} set={set} handleMultiusosFile={handleMultiusosFile} />
          )}
          {tipo === "clasificacion" && <FormClasificacion form={form} set={set} />}
          {tipo === "fichaxe" && (
            <FormFichaxe
              form={form}
              set={set}
              jugFileName={jugFileName}
              handleJugadorFile={handleJugadorFile}
              jugadores={jugadores}
              onElegirJugador={elegirJugadorFichaxe}
            />
          )}
          {tipo === "comunicado" && <FormComunicado form={form} set={set} />}
          {tipo === "loteria" && (
            <FormLoteria form={form} set={set} handleLoteriaFile={handleLoteriaFile} />
          )}

          <Collapsible titulo="Más opciones">
            {tipo === "fichaxe" && (
              <div className={styles.acciones}>
                <Toggle
                  label="Escudo pequeño arriba"
                  active={form.fichaxeConEscudo}
                  onClick={() => set("fichaxeConEscudo", !form.fichaxeConEscudo)}
                />
              </div>
            )}
            {/* Celebración llega con su tema desde el catálogo; los demás, aquí. */}
            {tipo === "multiusos" && (
              <Select
                label="Tema visual"
                value={form.multiusosTema}
                onChange={(e) => set("multiusosTema", e.target.value as MultiusosTema)}
              >
                {TEMAS.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </Select>
            )}
            <div className={styles.acciones}>
              <Button variant="secondary" onClick={resetForm}>
                Limpiar datos
              </Button>
            </div>
          </Collapsible>

          {textoGenerado && <Collapsible titulo="Texto para Instagram">{instagram}</Collapsible>}
        </section>

        <div className={styles.previsualizacion}>
          {/* Próximos se publica en carrusel (Axenda): su vista previa son las propias láminas. */}
          {tipo === "proximos" ? (
            <PaqueteAxenda
              form={form}
              formato={formato}
              recursos={assetUrls}
              equipos={equipos}
              showToast={showToast}
            />
          ) : (
            <PilotoCartel
              tipo={tipoForAssets}
              form={form}
              recursos={assetUrls}
              equipos={equipos}
              showToast={showToast}
            />
          )}
        </div>
      </div>
    </div>
  );
}
