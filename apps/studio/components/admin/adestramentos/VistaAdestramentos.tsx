"use client";

import Link from "next/link";
import { Fragment, useEffect, useId, useMemo, useRef, useState, ViewTransition } from "react";
import { Button } from "@/components/ui/foundation/Button";
import { Tabs } from "@/components/ui/foundation/Tabs";
import {
  cuadrante,
  descripcion,
  fechaCorta,
  letra,
  textoTabla,
  textoWhatsapp,
  type Orden,
  type Periodo,
} from "@/lib/adestramentos/asistencia";
import { ordenarJugadoresLista, ordenarTecnicosLista } from "@/lib/adestramentos/modelo";
import { hoyLocal } from "@/lib/jornada/semana";
import { CATEGORIA_MULTAS, euros } from "@/lib/multas/modelo";
import type { cargarAdestramentos } from "@/lib/server/acciones/adestramentos";
import styles from "./Adestramentos.module.css";

type Carga = Extract<Awaited<ReturnType<typeof cargarAdestramentos>>, { ok: true }>["datos"];
type Entreno = Carga["entrenamientos"][number];

const FECHA = new Intl.DateTimeFormat("es-ES", {
  weekday: "short",
  day: "numeric",
  month: "numeric",
  year: "numeric",
});
const fechaLocal = (fecha: string) => FECHA.format(new Date(`${fecha}T12:00:00`)).replace(",", "");

const PERIODOS: readonly { value: Periodo; label: string }[] = [
  { value: "mes", label: "Último mes" },
  { value: "diez", label: "Últimos 10" },
  { value: "temporada", label: "Temporada" },
];

const ORDENES: readonly { value: Orden; label: string }[] = [
  { value: "asistencia", label: "Asistencia" },
  { value: "nombre", label: "Nombre" },
];

function Copiar({ texto, children = "Copiar" }: { texto: string; children?: React.ReactNode }) {
  const [estado, setEstado] = useState<"" | "copiado" | "manual">("");
  async function copiar() {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Sin portapapeles");
      await navigator.clipboard.writeText(texto);
      setEstado("copiado");
    } catch {
      setEstado("manual");
    }
  }
  return (
    <div className={styles.copiar}>
      <Button variant="secondary" size="sm" onClick={() => void copiar()}>
        {children}
      </Button>
      {estado === "copiado" && <span role="status">Copiado.</span>}
      {estado === "manual" && (
        <label>
          Copia el texto seleccionado
          <textarea
            aria-label="Texto para copiar"
            readOnly
            value={texto}
            onFocus={(e) => e.currentTarget.select()}
            ref={(e) => {
              if (e) {
                e.focus();
                e.select();
              }
            }}
          />
        </label>
      )}
    </div>
  );
}

export default function VistaAdestramentos({
  datos,
  vista,
  periodo,
  orden,
  onPeriodo,
  onOrden,
  detalleId,
  onCambiarVista,
  onDetalle,
  onPasarHoy,
  onOtroDia,
  onEditar,
  onBorrar,
  onVincularNorma,
  ocupado,
}: {
  datos: Carga;
  vista: "entrenos" | "asistencia";
  periodo: Periodo;
  orden: Orden;
  onPeriodo: (periodo: Periodo) => void;
  onOrden: (orden: Orden) => void;
  detalleId: string | null;
  onCambiarVista: (vista: "entrenos" | "asistencia") => void;
  onDetalle: (id: string | null) => void;
  onPasarHoy: () => void;
  onOtroDia: () => void;
  onEditar: (e: Entreno) => void;
  onBorrar: (id: string) => void;
  onVincularNorma: () => void;
  ocupado: boolean;
}) {
  const [abierta, setAbierta] = useState<string | null>(null);

  const hoy = hoyLocal();
  const entrenoHoy = useMemo(
    () => datos.entrenamientos.find((e) => e.fecha === hoy) ?? null,
    [datos.entrenamientos, hoy],
  );

  const faltanNormas = useMemo(() => {
    const okTarde = datos.conceptos.some((c) => c.activo && c.id === datos.vinculos.tardeId);
    const okFalta = datos.conceptos.some((c) => c.activo && c.id === datos.vinculos.faltaId);
    return !okTarde || !okFalta;
  }, [datos.conceptos, datos.vinculos]);

  const personasOrdenadas = useMemo(() => {
    const jug = ordenarJugadoresLista(datos.personas.filter((p) => p.tipo === "jugador"));
    const tec = ordenarTecnicosLista(datos.personas.filter((p) => p.tipo === "staff"));
    return [...jug, ...tec];
  }, [datos.personas]);
  const ordenIndice = useMemo(
    () => new Map(personasOrdenadas.map((p, i) => [p.clave, i])),
    [personasOrdenadas],
  );
  const mapaPersonas = useMemo(
    () => new Map(datos.personas.map((p) => [p.clave, p])),
    [datos.personas],
  );

  const registros = useMemo(
    () =>
      datos.marcas.map(({ asistencia: a }) => ({
        ...a,
        personaClave: a.jugadorId ? `jugador:${a.jugadorId}` : `staff:${a.staffId}`,
      })),
    [datos.marcas],
  );
  const porEntreno = useMemo(() => {
    const grupos = new Map<string, Carga["marcas"]>();
    for (const marca of datos.marcas) {
      const id = marca.asistencia.entrenamientoId;
      const grupo = grupos.get(id);
      if (grupo) grupo.push(marca);
      else grupos.set(id, [marca]);
    }
    return grupos;
  }, [datos.marcas]);

  const tabla = useMemo(
    () => cuadrante(datos.entrenamientos, datos.personas, registros, periodo, orden, hoy),
    [datos.entrenamientos, datos.personas, registros, periodo, orden, hoy],
  );

  const cuadro = useRef<HTMLDivElement>(null);
  const leyendaId = useId();
  const pistaId = useId();
  const [pista, setPista] = useState<"fechas" | "totales" | "final" | null>(null);

  useEffect(() => {
    const region = cuadro.current;
    const tablaVisible = region?.querySelector("table");
    if (!region || !tablaVisible) return;
    const ultimaFecha = tablaVisible.querySelector("[data-ultima-fecha]");
    const actualizar = () => {
      const recorrido = region.scrollWidth - region.clientWidth;
      const borde = region.getBoundingClientRect().left + region.clientWidth;
      if (recorrido <= 1) setPista(null);
      else if (recorrido - region.scrollLeft <= 1) setPista("final");
      else
        setPista(
          ultimaFecha && ultimaFecha.getBoundingClientRect().right > borde + 1
            ? "fechas"
            : "totales",
        );
    };
    const observador = new ResizeObserver(actualizar);
    observador.observe(region);
    observador.observe(tablaVisible);
    region.addEventListener("scroll", actualizar, { passive: true });
    actualizar();
    return () => {
      observador.disconnect();
      region.removeEventListener("scroll", actualizar);
    };
  }, [vista, tabla.columnas.length]);

  const detalle = datos.entrenamientos.find((e) => e.id === detalleId);
  const nombre = (clave: string) => mapaPersonas.get(clave)?.nombre ?? clave;

  const avisoNorma = faltanNormas && (
    <div className={styles.avisoNorma} role="status">
      <span>Hay una norma automática de asistencia sin vincular.</span>
      <Button type="button" variant="secondary" size="sm" onClick={onVincularNorma}>
        Vincular norma
      </Button>
    </div>
  );

  const listado = (
    <div className={styles.listadoEntrenos}>
      {avisoNorma}
      <div className={styles.accionesEntrada}>
        <Button onClick={() => (entrenoHoy ? onEditar(entrenoHoy) : onPasarHoy())}>
          {entrenoHoy ? "Abrir lista de hoy" : "Pasar lista de hoy"}
        </Button>
        <Button variant="secondary" onClick={onOtroDia}>
          Otro día
        </Button>
      </div>
      {datos.entrenamientos.length === 0 ? (
        <div className={styles.vacioEntrenos}>
          <p className={styles.vacioTitulo}>Todavía no hay entrenamientos.</p>
          <p>Pasa la lista de hoy o elige otro día para estrenar el registro.</p>
        </div>
      ) : (
        <ul className={styles.lista} aria-label="Entrenamientos">
          {datos.entrenamientos.map((e) => {
            const marcas = porEntreno.get(e.id) ?? [];
            const cuenta = (estado: string) =>
              marcas.filter((a) => a.asistencia.estado === estado).length;
            const cuando = `${fechaLocal(e.fecha)}${e.hora ? ` · ${e.hora}` : ""}`;
            const totalCentimos = marcas.reduce((s, a) => s + (a.importeCentimos ?? 0), 0);
            const importe = totalCentimos > 0 ? euros(totalCentimos) : "—";
            return (
              <li key={e.id} className={styles.entreno}>
                <button
                  type="button"
                  className={styles.abrirEntreno}
                  onClick={() => onDetalle(e.id)}
                >
                  <strong>{cuando}</strong>
                  <span>
                    {cuenta("presente")} {cuenta("presente") === 1 ? "va" : "van"} ·{" "}
                    {cuenta("tarde")} tarde · {cuenta("ausente")}{" "}
                    {cuenta("ausente") === 1 ? "falta" : "faltan"} · {importe}
                  </span>
                </button>
                <span className={styles.chevron} aria-hidden="true">
                  ›
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );

  const contenidoDetalle = detalle && (
    <section aria-label="Detalle del entrenamiento" className={styles.detalle}>
      <Link
        className={styles.volver}
        href="/admin/adestramentos"
        onNavigate={(e) => {
          e.preventDefault();
          onDetalle(null);
        }}
      >
        <span aria-hidden="true">← </span>Volver a entrenos
      </Link>
      {avisoNorma}
      <div className={styles.cabeceraDetalle}>
        <div>
          <h3>
            {fechaLocal(detalle.fecha)} · {CATEGORIA_MULTAS}
          </h3>
          {(detalle.hora || detalle.nota) && (
            <p className={styles.metaDetalle}>
              {[detalle.hora, detalle.nota].filter(Boolean).join(" · ")}
            </p>
          )}
        </div>
        <div className={styles.controles}>
          <Button variant="secondary" size="sm" onClick={() => onEditar(detalle)}>
            Editar lista
          </Button>
          <Copiar texto={textoWhatsapp(detalle, CATEGORIA_MULTAS, datos.personas, registros)} />
          <Link
            href="/admin/multas"
            className={styles.enlaceMultas}
            transitionTypes={["nav-forward"]}
          >
            Ver multas
          </Link>
        </div>
      </div>

      {(
        [
          ["tarde", "Tarde"],
          ["ausente", "Faltas"],
          ["presente", "Presentes"],
        ] as const
      ).map(([estado, titulo]) => {
        const grupo = registros
          .filter((m) => m.entrenamientoId === detalle.id && m.estado === estado)
          .sort(
            (a, b) =>
              (ordenIndice.get(a.personaClave) ?? 999) - (ordenIndice.get(b.personaClave) ?? 999),
          );
        return (
          grupo.length > 0 && (
            <section key={estado} className={styles.seccionDetalle}>
              <h4>
                {titulo} ({grupo.length})
              </h4>
              <ul className={styles.lista}>
                {grupo.map((m) => {
                  const a = datos.marcas.find((a) => a.asistencia.id === m.id)!;
                  const persona = mapaPersonas.get(m.personaClave);
                  return (
                    <li key={m.personaClave}>
                      <div className={styles.lineaDetallePersona}>
                        <strong>{nombre(m.personaClave)}</strong>
                        {persona?.adestrador && <span className={styles.marcaDoble}>×2</span>}
                        <span> · {descripcion(m)}</span>
                      </div>
                      {a.importeCentimos !== null ? (
                        <p>
                          {a.multaConcepto} · {a.importeCentimos ? euros(a.importeCentimos) : "—"} ·{" "}
                          {a.pagadaEn ? "Pagada" : "Pendiente"}
                        </p>
                      ) : (
                        m.estado !== "presente" &&
                        !m.justificado && (
                          <p>Sin multa vinculada · Quitada en Multas o no generada</p>
                        )
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )
        );
      })}
      <div className={styles.peligro}>
        <Button variant="danger" disabled={ocupado} onClick={() => onBorrar(detalle.id)}>
          Borrar
        </Button>
      </div>
    </section>
  );

  const asistencia = (
    <div className={styles.vistaCuadrante}>
      <div className={styles.barraCuadrante}>
        <div className={styles.carrilPildoras} role="group" aria-label="Periodo">
          {PERIODOS.map((item) => (
            <button
              key={item.value}
              type="button"
              aria-pressed={periodo === item.value}
              onClick={() => onPeriodo(item.value)}
            >
              {periodo === item.value && (
                <ViewTransition
                  name="adestramentos-periodo"
                  share="indicador-subnav"
                  default="none"
                >
                  <span className={styles.pildoraActiva} aria-hidden="true" />
                </ViewTransition>
              )}
              <span>{item.label}</span>
            </button>
          ))}
        </div>

        <div className={styles.filaOrdenCopiar}>
          <div className={styles.carrilPildoras} role="group" aria-label="Orden">
            {ORDENES.map((item) => (
              <button
                key={item.value}
                type="button"
                aria-pressed={orden === item.value}
                onClick={() => onOrden(item.value)}
              >
                {orden === item.value && (
                  <ViewTransition
                    name="adestramentos-orden"
                    share="indicador-subnav"
                    default="none"
                  >
                    <span className={styles.pildoraActiva} aria-hidden="true" />
                  </ViewTransition>
                )}
                <span>{item.label}</span>
              </button>
            ))}
          </div>
          <Copiar texto={textoTabla(tabla)}>Copiar tabla</Copiar>
        </div>
      </div>

      {pista && (
        <p id={pistaId} className={styles.pistaFechas} data-final={pista === "final"}>
          Desliza para ver {pista === "fechas" ? "más fechas" : "los totales"}{" "}
          <span aria-hidden="true">→</span>
        </p>
      )}
      <div
        ref={cuadro}
        className={styles.cuadrante}
        data-desplazable={Boolean(pista && pista !== "final")}
        role="region"
        aria-label="Cuadrante desplazable"
        aria-describedby={pista && pista !== "final" ? pistaId : undefined}
        tabIndex={0}
      >
        <table aria-label="Cuadrante de asistencia" aria-describedby={leyendaId}>
          <thead>
            <tr>
              <th scope="col">Persona</th>
              {tabla.columnas.map((e, i) => (
                <th
                  scope="col"
                  key={e.id}
                  data-ultima-fecha={i === tabla.columnas.length - 1 || undefined}
                >
                  <time dateTime={e.fecha}>{fechaCorta(e.fecha)}</time>
                  <small>
                    {tabla.totales[i].presentes}/{tabla.totales[i].total}
                  </small>
                </th>
              ))}
              <th scope="col" title="Presentes y tardes sobre entrenamientos en los que figura">
                Asistencia
              </th>
              <th scope="col" title="Tardes y faltas sin justificar">
                Sin just.
              </th>
            </tr>
          </thead>
          <tbody>
            {tabla.filas.map((f) => {
              const esJugador = f.clave.startsWith("jugador:");
              const jugadorId = esJugador ? f.clave.slice(8) : null;
              const persona = mapaPersonas.get(f.clave);
              const textoSinJust =
                f.tardes === 0 && f.faltas === 0 ? "—" : `${f.tardes} T / ${f.faltas} F`;

              return (
                <Fragment key={f.clave}>
                  <tr>
                    <th scope="row">
                      {esJugador && jugadorId ? (
                        <Link
                          href={`/admin/jugador?id=${encodeURIComponent(jugadorId)}&origen=equipo`}
                          className={styles.enlacePersona}
                          title={`Ver ficha de ${f.nombre}`}
                          transitionTypes={["nav-forward"]}
                        >
                          <span className={styles.nombrePersona}>{f.nombre}</span>
                        </Link>
                      ) : (
                        <span className={styles.staffCelda} title={f.nombre}>
                          <span className={styles.nombrePersona}>{f.nombre}</span>
                          {persona?.adestrador && <span className={styles.marcaDoble}>×2</span>}
                        </span>
                      )}
                    </th>
                    {f.celdas.map((m, i) => (
                      <td key={tabla.columnas[i].id}>
                        <span
                          className={styles.marca}
                          data-estado={m?.estado}
                          data-justificado={m?.justificado}
                          title={descripcion(m)}
                          aria-hidden="true"
                        >
                          {m?.estado === "presente" ? "✓" : letra(m).toUpperCase()}
                        </span>
                        <span className={styles.soloLectura}>{descripcion(m)}</span>
                      </td>
                    ))}
                    <td>{f.porcentaje === null ? "—" : `${f.porcentaje}%`}</td>
                    <td>
                      <button
                        type="button"
                        className={styles.botonMotivos}
                        aria-expanded={abierta === f.clave}
                        aria-label={`Motivos de ${f.nombre}`}
                        onClick={() => setAbierta(abierta === f.clave ? null : f.clave)}
                      >
                        {textoSinJust}
                      </button>
                    </td>
                  </tr>
                  {abierta === f.clave && (
                    <tr className={styles.filaMotivos}>
                      <td colSpan={tabla.columnas.length + 3}>
                        <ul className={styles.motivos}>
                          {f.celdas.flatMap((m, i) =>
                            m?.motivo
                              ? [
                                  <li key={tabla.columnas[i].id}>
                                    {fechaCorta(tabla.columnas[i].fecha)} · {descripcion(m)}
                                  </li>,
                                ]
                              : [],
                          )}
                        </ul>
                        {!f.celdas.some((m) => m?.motivo) && "Sin motivos registrados."}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <p id={leyendaId} className={styles.leyenda}>
        ✓ Presente · T Tarde · F Falta · · Sin marca · Borde punteado: justificado
      </p>
    </div>
  );

  return (
    <Tabs
      label="Vista de entrenamientos"
      variant="segmentado"
      value={vista}
      onValueChange={(v) => onCambiarVista(v === "asistencia" ? "asistencia" : "entrenos")}
      items={[
        { value: "entrenos", label: "Entrenos", content: detalle ? contenidoDetalle : listado },
        { value: "asistencia", label: "Asistencia", content: asistencia },
      ]}
    />
  );
}
