"use client";
import { activa, marcaBaja, precarga } from "@/lib/bajas/modelo";
import { MarcaBaja } from "../MarcaBaja";

import { useEffect, useMemo, useRef, useState } from "react";
import { useUnsavedChanges } from "@/components/studio/StudioContext";
import { Button } from "@/components/ui/foundation/Button";
import { Field } from "@/components/ui/foundation/Fields";
import {
  diferenciasConflicto,
  ordenarJugadoresLista,
  ordenarTecnicosLista,
  resumenBorrador,
  type Estado,
  type Marca,
  type MarcaPrevia,
  type PersonaLista,
} from "@/lib/adestramentos/modelo";
import { lineaDe } from "@/lib/cartel2/tactica";
import { iniciales } from "@/lib/iniciales";
import { hoyLocal } from "@/lib/jornada/semana";
import { CATEGORIA_MULTAS, euros, importeDeMulta } from "@/lib/multas/modelo";
import { sinConexion } from "@/lib/resultado";
import { guardarAdestramento, type cargarAdestramentos } from "@/lib/server/acciones/adestramentos";
import styles from "./Adestramentos.module.css";

type Carga = Extract<Awaited<ReturnType<typeof cargarAdestramentos>>, { ok: true }>["datos"];
type Entreno = Carga["entrenamientos"][number];
type ConflictoServidor = Extract<
  Awaited<ReturnType<typeof guardarAdestramento>>,
  { ok: false; actual: unknown }
>["actual"];
type VersionGuardada = NonNullable<ConflictoServidor>;
const claveAsistencia = (a: { jugadorId: string | null; staffId: string | null }) =>
  a.jugadorId ? `jugador:${a.jugadorId}` : `staff:${a.staffId}`;

function huellaDe(
  fecha: string,
  hora: string,
  nota: string,
  marcas: readonly Marca[],
  fuera: readonly string[],
) {
  return JSON.stringify({
    fecha,
    hora: hora.trim(),
    nota: nota.trim(),
    marcas: [...marcas]
      .sort((a, b) => a.personaClave.localeCompare(b.personaClave))
      .map((m) => ({
        c: m.personaClave,
        e: m.estado,
        j: m.estado === "presente" ? false : m.justificado,
        m: m.estado === "presente" ? "" : (m.motivo?.trim() ?? ""),
      })),
    fuera: [...fuera].sort(),
  });
}

function bajaEn(datos: Carga, clave: string, fecha: string) {
  return datos.bajas.find((b) => clave === "jugador:" + b.jugadorId && activa(b, fecha));
}

function estadoInicial(datos: Carga, modo: "crear" | "otro" | "editar", entreno?: Entreno) {
  const fecha = entreno ? entreno.fecha : modo === "otro" ? "" : hoyLocal();
  const hora = entreno?.hora ?? "";
  const nota = entreno?.nota ?? "";
  const previas = entreno
    ? datos.marcas.filter((a) => a.asistencia.entrenamientoId === entreno.id)
    : [];
  const porClave = new Map(
    previas.map((a) => [
      a.asistencia.jugadorId
        ? `jugador:${a.asistencia.jugadorId}`
        : `staff:${a.asistencia.staffId}`,
      a.asistencia,
    ]),
  );
  const apartadas = new Set(
    datos.previasFuera.filter((a) => a.entrenamientoId === entreno?.id).map((a) => a.personaClave),
  );
  const pendientes = datos.actuales.filter(
    (clave) => !apartadas.has(clave) && bajaEn(datos, clave, fecha)?.estado === "baja",
  );
  const clavesIniciales = entreno
    ? [...new Set([...porClave.keys(), ...pendientes])]
    : datos.actuales;
  const marcas: Marca[] = clavesIniciales.map((personaClave) => {
    const ant = porClave.get(personaClave) ?? precarga(bajaEn(datos, personaClave, fecha));
    return {
      personaClave,
      estado: ant?.estado ?? "presente",
      justificado: ant?.justificado ?? false,
      motivo: ant?.motivo ?? "",
    };
  });
  const fuera: string[] = [];
  return {
    id: entreno?.id,
    versionVista: entreno?.actualizadoEn,
    fecha,
    hora,
    nota,
    marcas,
    fuera,
    huella: huellaDe(fecha, hora, nota, marcas, fuera),
  };
}

export interface EditorListaProps {
  datos: Carga;
  modo: "crear" | "otro" | "editar";
  entreno?: Entreno;
  onCancelar: () => void;
  onGuardado: (id: string, avisos: string[]) => Promise<void>;
  onVincularNorma: () => void;
}

export function EditorLista({
  datos,
  modo,
  entreno,
  onCancelar,
  onGuardado,
  onVincularNorma,
}: EditorListaProps) {
  // La versión vista pertenece al borrador y solo cambia al aceptar un conflicto.
  const [inicial] = useState(() => estadoInicial(datos, modo, entreno));
  const [versionCargada, setVersionCargada] = useState<VersionGuardada>();
  const idActual = versionCargada?.entrenamiento.id ?? inicial.id;
  const [fecha, setFecha] = useState(() => inicial.fecha);
  const [hora, setHora] = useState(() => inicial.hora);
  const [nota, setNota] = useState(() => inicial.nota);
  const [notaAbierta, setNotaAbierta] = useState(() => Boolean(inicial.nota.trim()));
  const [marcas, setMarcas] = useState<Marca[]>(() => inicial.marcas);
  const [fuera, setFuera] = useState<string[]>(() => inicial.fuera);
  const [huellaBase, setHuellaBase] = useState(() => inicial.huella);
  const [expandida, setExpandida] = useState<string | null>(
    () => inicial.marcas.find((m) => m.estado !== "presente")?.personaClave ?? null,
  );
  const [ocupado, setOcupado] = useState(false);
  const [guardado, setGuardado] = useState(false);
  const [error, setError] = useState("");
  const [errorFecha, setErrorFecha] = useState<string | undefined>();
  const [conflicto, setConflicto] = useState<{
    mensaje: string;
    actual: ConflictoServidor;
  } | null>(null);

  const fechaRef = useRef<HTMLInputElement>(null);
  const conflictoRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (modo === "otro") {
      fechaRef.current?.focus();
    }
  }, [modo]);

  const huellaActual = useMemo(
    () => huellaDe(fecha, hora, nota, marcas, fuera),
    [fecha, hora, nota, marcas, fuera],
  );
  const sucio = huellaActual !== huellaBase;
  useUnsavedChanges(sucio);

  const actualesSet = useMemo(() => new Set(datos.actuales), [datos.actuales]);
  const marcasPorClave = useMemo(() => new Map(marcas.map((m) => [m.personaClave, m])), [marcas]);

  const actual = conflicto?.actual;
  const versionPrevia = actual ?? versionCargada;
  const personas = useMemo(() => {
    const mapa = new Map(datos.personas.map((p) => [p.clave, p]));
    for (const a of versionPrevia?.marcas ?? []) {
      const clave = claveAsistencia(a);
      if (!mapa.has(clave))
        mapa.set(clave, {
          clave,
          id: (a.jugadorId ?? a.staffId)!,
          tipo: a.jugadorId ? "jugador" : "staff",
          nombre: a.nombre,
          detalle: "",
          dorsal: null,
          posicion: null,
          fotoUrl: null,
          orden: null,
          adestrador: Boolean(a.staffId),
        });
    }
    return [...mapa.values()];
  }, [datos.personas, versionPrevia]);
  const mapaNombres = useMemo(() => new Map(personas.map((p) => [p.clave, p.nombre])), [personas]);

  const anteriores: MarcaPrevia[] = useMemo(() => {
    const filas =
      versionPrevia?.marcas ??
      datos.marcas
        .filter((a) => a.asistencia.entrenamientoId === idActual)
        .map((a) => ({ ...a.asistencia, pagadaEn: a.pagadaEn, multaNota: a.multaNota }));
    return [
      ...(versionPrevia?.previasFuera ??
        datos.previasFuera.filter((a) => a.entrenamientoId === idActual)),
      ...filas.map((a) => ({ ...a, personaClave: claveAsistencia(a) })),
    ];
  }, [idActual, datos.marcas, datos.previasFuera, versionPrevia]);

  const normaTarde = useMemo(
    () => datos.conceptos.find((c) => c.activo && c.id === datos.vinculos.tardeId) ?? null,
    [datos.conceptos, datos.vinculos.tardeId],
  );
  const normaFalta = useMemo(
    () => datos.conceptos.find((c) => c.activo && c.id === datos.vinculos.faltaId) ?? null,
    [datos.conceptos, datos.vinculos.faltaId],
  );

  const fueraEfectiva = useMemo(
    () =>
      actual
        ? [
            ...new Set([
              ...fuera,
              ...actual.marcas.map(claveAsistencia).filter((c) => !marcasPorClave.has(c)),
            ]),
          ]
        : fuera,
    [actual, fuera, marcasPorClave],
  );
  const resumen = useMemo(
    () =>
      resumenBorrador({
        marcas,
        fuera: fueraEfectiva,
        anteriores,
        conceptos: datos.conceptos,
        vinculos: datos.vinculos,
      }),
    [marcas, fueraEfectiva, anteriores, datos.conceptos, datos.vinculos],
  );

  const jugadores = useMemo(
    () =>
      ordenarJugadoresLista(
        personas.filter((p) => p.tipo === "jugador" && marcasPorClave.has(p.clave)),
      ),
    [personas, marcasPorClave],
  );
  const tecnicos = useMemo(
    () =>
      ordenarTecnicosLista(
        personas.filter((p) => p.tipo === "staff" && marcasPorClave.has(p.clave)),
      ),
    [personas, marcasPorClave],
  );

  const personasFuera = useMemo(
    () => personas.filter((p) => fuera.includes(p.clave)),
    [personas, fuera],
  );
  const personasFaltaban = useMemo(
    () =>
      idActual
        ? datos.personas.filter(
            (p) =>
              actualesSet.has(p.clave) && !marcasPorClave.has(p.clave) && !fuera.includes(p.clave),
          )
        : [],
    [idActual, datos.personas, actualesSet, marcasPorClave, fuera],
  );

  const diferencias = useMemo(
    () =>
      conflicto?.actual
        ? diferenciasConflicto({ fecha, hora, nota, marcas }, conflicto.actual, mapaNombres)
        : [],
    [conflicto, fecha, hora, nota, marcas, mapaNombres],
  );

  function cambiar(clave: string, patch: Partial<Marca>) {
    setMarcas((prev) => prev.map((m) => (m.personaClave === clave ? { ...m, ...patch } : m)));
  }

  function cambiarEstado(clave: string, estado: Estado) {
    setExpandida(estado === "presente" ? null : clave);
    // Conserva el motivo y la justificación al alternar entre T y F (y si vuelve de P).
    cambiar(clave, { estado });
  }

  function sacarDeLista(clave: string) {
    setExpandida(null);
    setMarcas((prev) => prev.filter((m) => m.personaClave !== clave));
    setFuera((prev) => (prev.includes(clave) ? prev : [...prev, clave]));
  }

  function incluirEnLista(clave: string) {
    setFuera((prev) => prev.filter((c) => c !== clave));
    setMarcas((prev) =>
      prev.some((m) => m.personaClave === clave)
        ? prev
        : [...prev, { personaClave: clave, ...precarga(bajaEn(datos, clave, fecha)) }],
    );
  }

  async function enviar(version?: VersionGuardada) {
    if (ocupado || guardado || (conflicto && !version)) return;
    if (!fecha) {
      setErrorFecha("Elige la fecha del entrenamiento.");
      fechaRef.current?.focus();
      return;
    }
    setErrorFecha(undefined);
    setError("");
    setOcupado(true);
    try {
      const r = await guardarAdestramento({
        id: version?.entrenamiento.id ?? idActual,
        actualizadoEn:
          (version ?? versionCargada)?.entrenamiento.actualizadoEn ?? inicial.versionVista,
        categoria: CATEGORIA_MULTAS,
        fecha,
        hora,
        nota,
        marcas,
        fuera: fueraEfectiva,
      }).catch(sinConexion);

      if (!r.ok) {
        if ("actual" in r) {
          setConflicto({ mensaje: r.error, actual: r.actual });
          setTimeout(() => conflictoRef.current?.focus(), 0);
        } else {
          setError(r.error);
          if (r.error.includes("Elige otra fecha.") || r.error === "Fecha u hora no válida.") {
            setErrorFecha(r.error);
            fechaRef.current?.focus();
          }
        }
        return;
      }

      setConflicto(null);
      setGuardado(true);
      setHuellaBase(huellaActual);
      await onGuardado(r.datos.id, r.datos.avisos);
    } finally {
      setOcupado(false);
    }
  }

  function cargarVersionServidor() {
    if (!conflicto?.actual) return;
    const srv = conflicto.actual;
    const nuevasMarcas: Marca[] = srv.marcas.map((a) => ({
      personaClave: claveAsistencia(a),
      estado: a.estado,
      justificado: a.justificado,
      motivo: a.motivo ?? "",
    }));
    const nuevaFecha = srv.entrenamiento.fecha;
    const nuevaHora = srv.entrenamiento.hora ?? "";
    const nuevaNota = srv.entrenamiento.nota ?? "";
    setVersionCargada(srv);
    setFecha(nuevaFecha);
    setHora(nuevaHora);
    setNota(nuevaNota);
    setNotaAbierta(Boolean(nuevaNota.trim()));
    setMarcas(nuevasMarcas);
    setFuera([]);
    setHuellaBase(huellaDe(nuevaFecha, nuevaHora, nuevaNota, nuevasMarcas, []));
    setConflicto(null);
    setError("");
    setErrorFecha(undefined);
  }

  function renderFila(p: PersonaLista) {
    const baja = bajaEn(datos, p.clave, fecha);
    const m = marcasPorClave.get(p.clave)!;
    const abierta = expandida === p.clave;
    const norma = m.estado === "tarde" ? normaTarde : m.estado === "ausente" ? normaFalta : null;
    const importe = norma ? importeDeMulta(norma, 1, p.adestrador) : null;
    const linea = p.tipo === "jugador" ? lineaDe(p.posicion) : null;

    return (
      <div
        key={p.clave}
        role="group"
        aria-label={p.nombre}
        className={styles.filaLista}
        data-incidencia={m.estado !== "presente" || undefined}
      >
        <div className={styles.filaPrincipal}>
          <button
            type="button"
            className={styles.identidadFila}
            aria-expanded={abierta}
            onClick={() => setExpandida(expandida === p.clave ? null : p.clave)}
          >
            <span className={styles.escudete} data-linea={linea ?? undefined} aria-hidden="true">
              {p.fotoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- foto local de plantilla
                <img src={p.fotoUrl} alt="" />
              ) : p.tipo === "jugador" ? (
                (p.dorsal ?? iniciales(p.nombre))
              ) : (
                iniciales(p.nombre)
              )}
            </span>
            <span className={styles.textoPersona}>
              <span className={styles.lineaNombre}>
                <strong>{p.nombre}</strong>
                {baja && <MarcaBaja marca={marcaBaja(baja)} />}
                {p.adestrador && (
                  <span className={styles.marcaDoble} title="Cuerpo técnico: multa doble">
                    ×2
                  </span>
                )}
              </span>
              {!actualesSet.has(p.clave) && <small className={styles.etiquetaBaja}>Baja</small>}
            </span>
          </button>

          <div
            className={styles.botonesEstado}
            role="group"
            aria-label={`Asistencia de ${p.nombre}`}
          >
            {(
              [
                ["presente", "P", "P · Presente"],
                ["tarde", "T", "T · Tarde"],
                ["ausente", "F", "F · Falta"],
              ] as const
            ).map(([estado, corto, etiqueta]) => (
              <button
                key={estado}
                type="button"
                data-estado={estado}
                aria-label={etiqueta}
                aria-pressed={m.estado === estado}
                onClick={() => cambiarEstado(p.clave, estado)}
              >
                {corto}
              </button>
            ))}
          </div>
        </div>

        {abierta &&
          (m.estado !== "presente" ? (
            <div className={styles.subfila}>
              <div
                className={styles.carrilJustificacion}
                role="group"
                aria-label={`Justificación de ${p.nombre}`}
              >
                <button
                  type="button"
                  aria-pressed={!m.justificado}
                  onClick={() => cambiar(p.clave, { justificado: false })}
                >
                  Sin justificar · {importe === null ? "sin norma" : importe ? euros(importe) : "—"}
                </button>
                <button
                  type="button"
                  aria-pressed={m.justificado}
                  onClick={() => cambiar(p.clave, { justificado: true })}
                >
                  Justificada
                </button>
              </div>
              <div className={styles.subfilaMotivo}>
                <input
                  type="text"
                  className={styles.campoMotivo}
                  aria-label="Motivo (opcional)"
                  placeholder="Motivo (opcional)"
                  value={m.motivo ?? ""}
                  enterKeyHint="done"
                  onChange={(e) => cambiar(p.clave, { motivo: e.target.value })}
                />
                <button
                  type="button"
                  className={styles.botonFuera}
                  onClick={() => sacarDeLista(p.clave)}
                >
                  Fuera de lista
                </button>
              </div>
            </div>
          ) : (
            <div className={styles.subfilaPresente}>
              <button
                type="button"
                className={styles.botonFuera}
                onClick={() => sacarDeLista(p.clave)}
              >
                Fuera de lista
              </button>
            </div>
          ))}
      </div>
    );
  }

  const faltanNormas = !normaTarde || !normaFalta;
  const tituloPanel = idActual
    ? "Editar lista"
    : modo === "otro"
      ? "Pasar lista · Otro día"
      : "Pasar lista de hoy";

  return (
    <form
      aria-label="Pasar lista"
      noValidate
      className={styles.formLista}
      onSubmit={(e) => {
        e.preventDefault();
        void enviar();
      }}
    >
      <div className={styles.panelUnico}>
        <div className={styles.cabeceraEditor}>
          <div className={styles.tituloFilaEditor}>
            <h4>{tituloPanel}</h4>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={ocupado}
              onClick={onCancelar}
            >
              Cancelar
            </Button>
          </div>

          <fieldset disabled={ocupado || guardado} className={styles.camposCabecera}>
            <div className={styles.fechaHora}>
              <Field
                ref={fechaRef}
                label="Fecha"
                type="date"
                required
                value={fecha}
                error={errorFecha}
                onChange={(e) => {
                  const nueva = e.target.value;
                  setMarcas((prev) =>
                    prev.map((m) => {
                      if (anteriores.some((a) => a.personaClave === m.personaClave)) return m;
                      const base = precarga(bajaEn(datos, m.personaClave, fecha));
                      if (
                        m.estado !== base.estado ||
                        m.justificado !== base.justificado ||
                        m.motivo !== base.motivo
                      )
                        return m;
                      return { ...m, ...precarga(bajaEn(datos, m.personaClave, nueva)) };
                    }),
                  );
                  setFecha(nueva);
                  if (errorFecha) setErrorFecha(undefined);
                  if (actual && !idActual && e.target.value !== actual.entrenamiento.fecha)
                    setConflicto(null);
                }}
              />
              <Field
                label="Hora"
                type="time"
                value={hora}
                onChange={(e) => setHora(e.target.value)}
              />
            </div>

            <details
              className={styles.notaPlegada}
              open={notaAbierta}
              onToggle={(e) => setNotaAbierta(e.currentTarget.open)}
            >
              <summary>
                <span>{nota.trim() ? `Nota · ${nota.trim()}` : "Nota"}</span>
              </summary>
              <div className={styles.notaInterior}>
                <Field
                  label="Nota del entrenamiento"
                  value={nota}
                  placeholder="Opcional: campo, lluvia, físico…"
                  onChange={(e) => setNota(e.target.value)}
                />
              </div>
            </details>
          </fieldset>
        </div>

        {faltanNormas && (
          <div className={styles.avisoNorma} role="status">
            <span>
              {!normaTarde && !normaFalta
                ? "Normas automáticas de tarde y falta sin vincular: se guardará sin multa."
                : !normaTarde
                  ? "Norma automática de llegada tarde sin vincular."
                  : "Norma automática de falta sin vincular."}
            </span>
            <Button type="button" variant="secondary" size="sm" onClick={onVincularNorma}>
              Vincular norma
            </Button>
          </div>
        )}

        {error && !errorFecha && (
          <p role="alert" className={styles.alertaError}>
            {error}
          </p>
        )}

        {conflicto && (
          <section
            ref={conflictoRef}
            tabIndex={-1}
            role="alert"
            aria-label="Conflicto de versión"
            className={styles.conflicto}
          >
            <h4>{conflicto.mensaje}</h4>
            <p>Tu borrador local no se ha perdido.</p>
            {conflicto.actual ? (
              <>
                {diferencias.length > 0 ? (
                  <ul className={styles.listaDiferencias}>
                    {diferencias.map((d) => (
                      <li key={d.clave}>
                        <strong>{d.etiqueta}</strong>
                        <span>
                          Guardado: {d.servidor} · Tu borrador: {d.local}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>Las marcas, fecha y nota coinciden con la lista guardada.</p>
                )}
                <div className={styles.accionesConflicto}>
                  <Button
                    type="button"
                    pending={ocupado}
                    onClick={() => void enviar(conflicto.actual!)}
                  >
                    Guardar mi borrador
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={ocupado}
                    onClick={cargarVersionServidor}
                  >
                    Cargar versión guardada
                  </Button>
                </div>
              </>
            ) : (
              <p>La lista ya no se puede actualizar. Tu borrador sigue visible.</p>
            )}
          </section>
        )}

        <fieldset disabled={ocupado || guardado} className={styles.cuerpoLista}>
          {jugadores.length > 0 && (
            <section aria-label="Jugadores" className={styles.bloqueGrupo}>
              <header className={styles.cabeceraBloque}>
                <h4>Jugadores</h4>
                <span>{jugadores.length}</span>
              </header>
              <div className={styles.filasGrupo}>{jugadores.map(renderFila)}</div>
            </section>
          )}

          {tecnicos.length > 0 && (
            <section aria-label="Técnicos" className={styles.bloqueGrupo}>
              <header className={styles.cabeceraBloque}>
                <h4>
                  Técnicos <span className={styles.marcaDoble}>×2</span>
                </h4>
                <span>{tecnicos.length}</span>
              </header>
              <div className={styles.filasGrupo}>{tecnicos.map(renderFila)}</div>
            </section>
          )}

          {marcas.length === 0 && (
            <p className={styles.listaVacia}>
              Nadie en la lista. Añade personas desde abajo para anotar asistencia.
            </p>
          )}

          {personasFuera.length > 0 && (
            <section aria-label="Fuera de lista" className={styles.bloqueExtra}>
              <header className={styles.cabeceraBloque}>
                <h4>Fuera de lista · no cuenta en %</h4>
                <span>{personasFuera.length}</span>
              </header>
              <div className={styles.pildorasPersonas}>
                {personasFuera.map((p) => (
                  <button
                    key={p.clave}
                    type="button"
                    className={styles.pildoraAnadir}
                    onClick={() => incluirEnLista(p.clave)}
                  >
                    + {p.nombre}
                    {p.adestrador ? " ×2" : ""}
                  </button>
                ))}
              </div>
            </section>
          )}

          {Boolean(idActual) && personasFaltaban.length > 0 && (
            <details className={styles.anadirFaltaba}>
              <summary>
                <span>Añadir persona que faltaba ({personasFaltaban.length})</span>
              </summary>
              <div className={styles.pildorasPersonas}>
                {personasFaltaban.map((p) => (
                  <button
                    key={p.clave}
                    type="button"
                    className={styles.pildoraAnadir}
                    onClick={() => incluirEnLista(p.clave)}
                  >
                    + {p.nombre}
                    {p.adestrador ? " ×2" : ""}
                  </button>
                ))}
              </div>
            </details>
          )}
        </fieldset>
      </div>

      <div className={styles.barraFija} role="region" aria-label="Resumen y guardado">
        <div className={styles.resumenBarra}>
          <strong className={styles.recuentoBarra}>
            {resumen.presentes} P · {resumen.tardes} T · {resumen.faltas} F
          </strong>
          <span className={styles.previaBarra}>
            {resumen.avisosPrevia.length > 0
              ? resumen.avisosPrevia.join(" · ")
              : idActual
                ? "Sin cambios en multas"
                : "Sin multas nuevas"}
          </span>
        </div>
        <Button
          type="submit"
          pending={ocupado}
          disabled={Boolean(conflicto) || guardado}
          pendingLabel="Guardando…"
        >
          {guardado ? "Guardado" : "Guardar"}
        </Button>
      </div>
    </form>
  );
}
