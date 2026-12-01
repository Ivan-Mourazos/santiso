"use client";

import { useEffect, useRef, useState } from "react";
import { claveNombre } from "@santiso/domain";
import { Button } from "@/components/ui/foundation/Button";
import { Dialog } from "@/components/ui/foundation/Dialog";
import { Field } from "@/components/ui/foundation/Fields";
import { lineaDe } from "@/lib/cartel2/tactica";
import { iniciales } from "@/lib/iniciales";
import {
  ESTADOS_INFORME_MULTAS,
  NOMBRE_ESTADO_INFORME_MULTAS,
  euros,
  resumirMultas,
  type EstadoInformeMultas,
  type Multa,
  type PantallaMultas,
} from "@/lib/multas/modelo";
import { sinConexion } from "@/lib/resultado";
import {
  cambiarPagoMulta,
  cobrarPendientesPersona,
  deshacerCobroPendientes,
  deshacerPagoMulta,
  quitarMulta,
} from "@/lib/server/acciones/multas";
import plantilla from "../plantilla/Plantilla.module.css";
import { AltaMulta } from "./AltaMulta";
import { DetalleMulta } from "./DetalleMulta";
import { ExportarMultas } from "./ExportarMultas";
import styles from "./Multas.module.css";

export interface FeedbackMultas {
  showToast: (
    msg: string,
    type?: "success" | "error",
    action?: { label: string; onClick: () => void },
  ) => void;
  showConfirm: (msg: string, onConfirm: () => void | Promise<void>) => void;
}

type CobroVisto = {
  pendientes: Pick<Multa, "id" | "importeCentimos">[];
  importeCentimos: number;
};

const fechaCorta = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
const porPagar = (n: number) => `${n} ${n === 1 ? "multa" : "multas"}`;
const etiquetaCobro = ({ pendientes, importeCentimos }: CobroVisto) =>
  pendientes.length === 1
    ? `Cobrar ${euros(importeCentimos)}`
    : `Cobrar las ${pendientes.length} · ${euros(importeCentimos)}`;

export function RegistroMultas({
  pantalla,
  personaEnlazada,
  recargar,
  showToast,
  showConfirm,
}: {
  pantalla: PantallaMultas;
  personaEnlazada: string | null;
  recargar: () => Promise<void>;
} & FeedbackMultas) {
  const [filtro, setFiltro] = useState<EstadoInformeMultas>(() =>
    pantalla.multas.some((m) => m.personaClave === personaEnlazada && m.pagadaEn)
      ? "todas"
      : "pendientes",
  );
  const [busqueda, setBusqueda] = useState("");
  const [desplegada, setDesplegada] = useState(personaEnlazada);
  const [alta, setAlta] = useState<string | null>(null);
  const [personaAlta, setPersonaAlta] = useState("");
  const [abiertaId, setAbiertaId] = useState<string | null>(null);
  const [ocupada, setOcupada] = useState<string | null>(null);
  const [revision, setRevision] = useState<({ clave: string; nombre: string } & CobroVisto) | null>(
    null,
  );
  const destino = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    destino.current?.focus({ preventScroll: true });
    destino.current?.scrollIntoView({ block: "nearest" });
  }, []);

  const abierta = pantalla.multas.find((m) => m.id === abiertaId);
  const resumen = resumirMultas(pantalla.multas);
  const cantidadPendientes = pantalla.multas.filter((m) => !m.pagadaEn).length;
  const personas = new Map(pantalla.personas.map((p) => [p.clave, p]));
  const multasPorPersona = new Map<string, Multa[]>();
  for (const multa of pantalla.multas) {
    const grupo = multasPorPersona.get(multa.personaClave);
    if (grupo) grupo.push(multa);
    else multasPorPersona.set(multa.personaClave, [multa]);
  }
  // La ficha también enlaza a quien aún no tiene multas.
  const claves = new Set(resumen.personas.map((p) => p.personaClave));
  const saldos = new Map(resumen.personas.map((p) => [p.personaClave, p]));
  if (personaEnlazada && personas.has(personaEnlazada)) claves.add(personaEnlazada);
  if (revision) claves.add(revision.clave);
  const consulta = claveNombre(busqueda);
  const filas = [...claves].flatMap((clave) => {
    const persona = personas.get(clave);
    const multas = multasPorPersona.get(clave) ?? [];
    const nombre = persona?.nombre ?? multas[0]?.persona ?? revision?.nombre ?? "—";
    if (consulta && !claveNombre(nombre).includes(consulta) && String(persona?.dorsal) !== consulta)
      return [];
    const visibles = multas.filter(
      (m) => filtro === "todas" || (filtro === "pagadas" ? m.pagadaEn : !m.pagadaEn),
    );
    if (!visibles.length && clave !== personaEnlazada && clave !== revision?.clave) return [];
    const pendientes = multas.filter((m) => !m.pagadaEn);
    return [
      {
        clave,
        persona,
        nombre,
        visibles,
        cobro: {
          pendientes,
          importeCentimos: saldos.get(clave)?.pendienteCentimos ?? 0,
        },
        cobrado: saldos.get(clave)?.pagadoCentimos ?? 0,
      },
    ];
  });

  function abrirAlta(clave: string) {
    setPersonaAlta(clave);
    setAlta(clave);
  }

  async function cambiarPago(multa: Multa, pagar: boolean) {
    setOcupada(multa.id);
    try {
      const { id, actualizadoEn, pagadaEn } = multa;
      const r = await cambiarPagoMulta({ id, actualizadoEn, pagadaEn }, pagar).catch(sinConexion);
      if (!r.ok) {
        if ("actual" in r) await recargar();
        return showToast(r.error, "error");
      }
      if (pagar) setAbiertaId(null);
      await recargar();
      showToast(
        pagar ? `Cobrada · ${euros(multa.importeCentimos)}` : "Multa otra vez pendiente",
        "success",
        {
          label: "Deshacer",
          onClick: () =>
            void deshacerPagoMulta(r.datos)
              .catch(sinConexion)
              .then(async (x) => {
                await recargar();
                if (!x.ok) showToast(x.error, "error");
              }),
        },
      );
    } finally {
      setOcupada(null);
    }
  }

  async function cobrarGrupo(clave: string, nombre: string, cobro: CobroVisto) {
    setOcupada(clave);
    try {
      const r = await cobrarPendientesPersona(
        clave,
        cobro.pendientes.map(({ id, importeCentimos }) => ({ id, importeCentimos })),
      ).catch(sinConexion);
      if (!r.ok) {
        if ("actual" in r) {
          setRevision({ clave, nombre, ...r.actual });
          await recargar();
        } else showToast(r.error, "error");
        return;
      }
      setRevision(null);
      await recargar();
      showToast(`Cobrado a ${nombre} · ${euros(r.datos.importeCentimos)}`, "success", {
        label: "Deshacer",
        onClick: () =>
          void deshacerCobroPendientes(r.datos)
            .catch(sinConexion)
            .then(async (x) => {
              await recargar();
              if (!x.ok) showToast(x.error, "error");
            }),
      });
    } finally {
      setOcupada(null);
    }
  }

  function quitar(multa: Multa) {
    showConfirm(`¿Quitar la multa de ${multa.persona} (${multa.concepto})?`, async () => {
      const r = await quitarMulta(multa.id).catch(sinConexion);
      if (r.ok) setAbiertaId(null);
      await recargar();
      showToast(r.ok ? "Multa quitada" : r.error, r.ok ? "success" : "error");
    });
  }

  return (
    <div className={styles.seccion}>
      <div className={styles.multasListado}>
        {cantidadPendientes > 0 && (
          <p className={styles.cifra}>
            <strong>{euros(resumen.pendienteCentimos)}</strong>
            <span>pendiente de cobrar · {porPagar(cantidadPendientes)}</span>
          </p>
        )}
        <div className={styles.filtros}>
          <div className={styles.segmento} role="group" aria-label="Qué multas se ven">
            {ESTADOS_INFORME_MULTAS.map((estado) => (
              <button
                key={estado}
                type="button"
                aria-pressed={filtro === estado}
                onClick={() => setFiltro(estado)}
              >
                {NOMBRE_ESTADO_INFORME_MULTAS[estado]}
              </button>
            ))}
          </div>
          <ExportarMultas estadoInicial={filtro} />
        </div>
        <div className={styles.buscarYAlta}>
          <Field
            label="Buscar por apodo o dorsal"
            type="search"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
          />
          <Button
            className={styles.altaGeneral}
            aria-haspopup="dialog"
            onClick={() => abrirAlta("")}
          >
            Nueva multa
          </Button>
        </div>
        {filas.length ? (
          <ul className={styles.grupos} aria-label="Multas por persona">
            {filas.map(({ clave, persona, nombre, visibles, cobro, cobrado }) => {
              const abierta = desplegada === clave;
              const revisar = revision?.clave === clave ? revision : null;
              const controles = `multas-${clave}`;
              return (
                <li key={clave}>
                  <button
                    ref={clave === personaEnlazada ? destino : undefined}
                    type="button"
                    className={styles.cabeceraGrupo}
                    aria-expanded={abierta}
                    aria-controls={abierta ? controles : undefined}
                    onClick={() => setDesplegada(abierta ? null : clave)}
                  >
                    <span
                      className={plantilla.escudete}
                      data-linea={lineaDe(persona?.posicion ?? null) ?? undefined}
                      aria-hidden="true"
                    >
                      {persona?.fotoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element -- foto local de plantilla
                        <img src={persona.fotoUrl} alt="" />
                      ) : (
                        (persona?.dorsal ?? iniciales(nombre))
                      )}
                    </span>
                    <span className={styles.quien}>
                      <strong>{nombre}</strong>
                      <span>{visibles.length ? porPagar(visibles.length) : "—"}</span>
                    </span>
                    <span className={styles.saldo}>
                      <strong>
                        {cobro.importeCentimos
                          ? euros(cobro.importeCentimos)
                          : visibles.length || cobrado
                            ? "Al día"
                            : "—"}
                      </strong>
                      {cobro.importeCentimos > 0 && <small>Pendiente</small>}
                      {filtro !== "pendientes" && cobrado > 0 && (
                        <small>Cobrado {euros(cobrado)}</small>
                      )}
                    </span>
                  </button>
                  {abierta && (
                    <div id={controles}>
                      {(persona ||
                        revisar ||
                        (filtro !== "pagadas" && cobro.pendientes.length > 1)) && (
                        <div className={styles.accionesGrupo}>
                          {revisar && (
                            <p className={styles.aviso} role="status">
                              Las pendientes cambiaron. Nuevo total:{" "}
                              <strong>{euros(revisar.importeCentimos)}</strong>.
                            </p>
                          )}
                          {persona && (
                            <Button
                              size="sm"
                              variant="secondary"
                              aria-haspopup="dialog"
                              onClick={() => abrirAlta(clave)}
                            >
                              + Multa
                            </Button>
                          )}
                          {revisar && (
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={ocupada !== null}
                              onClick={() => setRevision(null)}
                            >
                              Cerrar aviso
                            </Button>
                          )}
                          {((revisar && revisar.pendientes.length > 0) ||
                            (!revisar && filtro !== "pagadas" && cobro.pendientes.length > 1)) && (
                            <Button
                              size="sm"
                              disabled={ocupada !== null}
                              pending={ocupada === clave}
                              pendingLabel="Cobrando…"
                              onClick={() => void cobrarGrupo(clave, nombre, revisar ?? cobro)}
                            >
                              {etiquetaCobro(revisar ?? cobro)}
                            </Button>
                          )}
                        </div>
                      )}
                      {visibles.length ? (
                        <ul className={styles.lista} aria-label={`Multas de ${nombre}`}>
                          {visibles.map((m) => (
                            <li key={m.id} data-pagada={Boolean(m.pagadaEn)}>
                              <button
                                type="button"
                                className={styles.quien}
                                aria-haspopup="dialog"
                                aria-label={`Ver la multa de ${nombre}: ${m.concepto}`}
                                onClick={() => setAbiertaId(m.id)}
                              >
                                <strong>{m.concepto}</strong>
                                <span>
                                  {fechaCorta(m.fecha)}
                                  {m.pagadaEn
                                    ? ` · Pagada ${fechaCorta(m.pagadaEn)}`
                                    : m.nota
                                      ? ` · ${m.nota}`
                                      : ""}
                                </span>
                              </button>
                              {m.pagadaEn ? (
                                <span className={styles.importe}>{euros(m.importeCentimos)}</span>
                              ) : (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  className={styles.cobrarFila}
                                  disabled={ocupada !== null || Boolean(revisar)}
                                  pending={ocupada === m.id}
                                  pendingLabel="Cobrando…"
                                  onClick={() => void cambiarPago(m, true)}
                                >
                                  Cobrar {euros(m.importeCentimos)}
                                </Button>
                              )}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className={styles.sinFilas}>Sin multas en este carril.</p>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className={styles.vacio}>
            {pantalla.multas.length
              ? "No hay multas con ese filtro."
              : "Todavía no hay multas esta temporada."}
          </p>
        )}
      </div>
      <Dialog
        open={alta !== null}
        onClose={() => setAlta(null)}
        title="Nueva multa"
        mobilePresentation="sheet"
      >
        <AltaMulta
          pantalla={pantalla}
          personaClave={personaAlta}
          setPersonaClave={setPersonaAlta}
          showToast={showToast}
          guardada={async (clave) => {
            await recargar();
            setFiltro("pendientes");
            setBusqueda("");
            setDesplegada(clave);
            setPersonaAlta(alta ?? "");
          }}
        />
      </Dialog>
      <Dialog
        open={Boolean(abierta)}
        onClose={() => setAbiertaId(null)}
        title={abierta?.persona ?? "Multa"}
        closeLabel="Cerrar multa"
        pending={ocupada !== null}
        mobilePresentation="sheet"
      >
        {abierta && (
          <DetalleMulta
            key={abierta.id}
            multa={abierta}
            ocupada={ocupada !== null}
            recargar={recargar}
            alGuardar={() => {
              setAbiertaId((id) => (id === abierta.id ? null : id));
              showToast("Multa actualizada");
            }}
            cobrar={() => void cambiarPago(abierta, true)}
            volverAPendiente={() => void cambiarPago(abierta, false)}
            quitar={() => quitar(abierta)}
          />
        )}
      </Dialog>
    </div>
  );
}
