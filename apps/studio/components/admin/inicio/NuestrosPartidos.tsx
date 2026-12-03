"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/foundation/Button";
import { EmptyState, ErrorState, StateLink } from "@/components/ui/foundation/States";
import { TITULARES } from "@/lib/alineacion/modelo";
import { iniciales } from "@/lib/iniciales";
import { fechaPartido } from "@/lib/jornada/fecha";
import { rotuloInterrupcion } from "@/lib/jornada/interrupcion";
import { hoyLocal } from "@/lib/jornada/semana";
import {
  accionInicioSenior,
  directoEnCurso,
  estadoVisiblePartido,
  marcador,
  momentoLocal,
  partidoEnMesa,
  preparaConvocatoria,
  trasPartido,
  urlPartidoLiga,
} from "@/lib/jornada/vestiario";
import { cargarPantallaJornada } from "@/lib/server/acciones/jornada";
import type {
  DescansoDeLaSemana,
  PantallaJornada,
  PartidoDeLaSemana,
} from "@/lib/server/consultas/jornada";
import { EstadoInterrupcion } from "../EstadoInterrupcion";
import styles from "./Inicio.module.css";

interface TarjetaCategoria {
  categoria: string;
  partido: PartidoDeLaSemana | null;
  descanso: DescansoDeLaSemana | null;
  /** El último partido jugado, en una sola línea bajo la ficha. */
  ultimo: PartidoDeLaSemana | null;
  interrumpidos: PartidoDeLaSemana[];
}

interface Datos {
  momento: string;
  tarjetas: TarjetaCategoria[];
}

function datosDe(pantalla: PantallaJornada): Datos {
  const tarjetas: TarjetaCategoria[] = [];
  const ordenadas = [...pantalla.categorias].sort((a, b) =>
    a.categoria === b.categoria ? 0 : a.categoria === "Senior" ? -1 : 1,
  );
  for (const c of ordenadas) {
    // Si descansa esta semana y no quedan próximos partidos, la tarjeta principal es el descanso.
    const soloDescanso = Boolean(c.descanso && !c.proximo);
    const elegido = soloDescanso
      ? null
      : (partidoEnMesa(c.proximo, c.ultimo, pantalla.momento) ??
        c.partidos.find((p) => Boolean(rotuloInterrupcion(p.estado, p.federacion))) ??
        null);
    if (!elegido && !c.descanso) continue;

    // El último jugado va aparte solo si la ficha no es ya ese partido.
    const ultimo =
      c.ultimo &&
      c.ultimo.id !== elegido?.id &&
      !rotuloInterrupcion(c.ultimo.estado, c.ultimo.federacion)
        ? c.ultimo
        : null;

    const interrumpidos = c.partidos.filter(
      (p) => p.id !== elegido?.id && Boolean(rotuloInterrupcion(p.estado, p.federacion)),
    );

    tarjetas.push({ categoria: c.categoria, partido: elegido, descanso: c.descanso, ultimo, interrumpidos });
  }
  return { momento: pantalla.momento, tarjetas };
}

interface Tarea {
  /** Lo que dice el aviso de arriba. */
  aviso: string;
  /** Lo que dice el botón de la ficha. */
  texto: string;
  href: string;
}

/**
 * La tarea que toca con el próximo partido del Senior: el directo el día de juego; antes, la
 * convocatoria y luego el once. Veteranos no convoca ni alinea: nunca tiene tarea.
 */
function tareaDe(p: PartidoDeLaSemana, categoria: string, momento: string): Tarea | null {
  if (!preparaConvocatoria(categoria) || rotuloInterrupcion(p.estado, p.federacion)) return null;
  const directo = accionInicioSenior(p, categoria, momento);
  if (directo)
    return {
      ...directo,
      aviso: directo.texto === "Seguir directo" ? "Partido en juego" : "Hoy hay partido",
    };
  if (trasPartido(p, momento)) return null;
  const contexto = `categoria=${encodeURIComponent(categoria)}&partido=${encodeURIComponent(p.id)}`;
  const { convocatoria, titulares } = p.preparacion;
  if (!convocatoria)
    return {
      aviso: "Falta la convocatoria",
      texto: "Hacer la convocatoria",
      href: `/admin/convocatoria?${contexto}`,
    };
  if (titulares < TITULARES)
    return {
      aviso: `Falta el once inicial · ${titulares}/${TITULARES}`,
      texto: "Hacer el once inicial",
      href: `/admin/alineacion?${contexto}`,
    };
  return null;
}

/** «4.º · 22 pts», o nada si la competición no tiene tabla. */
function puestoDe(c: { posicion: number; puntos: number } | null) {
  if (!c) return null;
  return (
    <span className={styles.puesto} aria-label={`${c.posicion}.º con ${c.puntos} puntos`}>
      <span>{c.posicion}.º</span>
      <span>{c.puntos} pts</span>
    </span>
  );
}

/**
 * Portada del Studio: Senior primero y Veteranos después. Cada ficha abre su partido exacto; el
 * Senior avisa de la tarea pendiente y ofrece su botón.
 */
export default function NuestrosPartidos() {
  const [datos, setDatos] = useState<Datos | null>(null);
  const [fallo, setFallo] = useState(false);
  const [intento, setIntento] = useState(0);
  useEffect(() => {
    let vigente = true;
    void (async () => {
      const pantalla = await cargarPantallaJornada(hoyLocal(), momentoLocal());
      if (!vigente) return;
      if (!pantalla.ok) return setFallo(true);
      setDatos(datosDe(pantalla.datos));
    })().catch(() => vigente && setFallo(true));
    return () => {
      vigente = false;
    };
  }, [intento]);

  return (
    <>
      {fallo ? (
        <ErrorState
          title="No se pudieron cargar los partidos"
          detail="Comprueba la conexión y vuelve a intentarlo. El calendario entero está en Liga → Partidos."
          action={
            <Button
              onClick={() => {
                setFallo(false);
                setDatos(null);
                setIntento((n) => n + 1);
              }}
            >
              Reintentar
            </Button>
          }
        />
      ) : !datos ? (
        <div className={styles.partidos} role="status">
          <p className={styles.espera}>Cargando los partidos…</p>
          <span className={styles.esqueleto} aria-hidden="true" />
          <span className={styles.esqueleto} aria-hidden="true" />
        </div>
      ) : datos.tarjetas.length === 0 ? (
        <EmptyState
          title="Sin partidos del Santiso"
          detail="Consulta las próximas jornadas o revisa las anteriores en Liga."
          action={<StateLink href="/admin/partidos">Ver jornadas</StateLink>}
        />
      ) : (
        <TarjetasPartidos datos={datos} />
      )}
    </>
  );
}

function TarjetasPartidos({ datos }: { datos: Datos }) {
  const indiceDestacada = datos.tarjetas.findIndex(({ categoria }) => categoria === "Senior");
  const destacada = indiceDestacada >= 0 ? indiceDestacada : 0;
  const principal = datos.tarjetas[destacada];
  const tarea =
    principal?.partido ? tareaDe(principal.partido, principal.categoria, datos.momento) : null;

  return (
    <div className={styles.partidos}>
      {tarea && principal?.partido && (
        <p className={styles.avisoTarea} data-aviso-tarea>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M10.3 4 2.6 17.5A2 2 0 0 0 4.3 20.5h15.4a2 2 0 0 0 1.7-3L13.7 4a2 2 0 0 0-3.4 0zM12 9.5v4M12 17h.01" />
          </svg>
          <span>
            <strong>{tarea.aviso}</strong> · J{principal.partido.jornadaNumero}{" "}
            {principal.partido.santisoLocal ? "contra" : "en"} {principal.partido.rival.nombre}
          </span>
        </p>
      )}
      {datos.tarjetas.map((tarjeta, indice) => {
        const { categoria, partido: p, descanso, ultimo, interrumpidos } = tarjeta;
        const destacadaEsta = indice === destacada;
        const cat = encodeURIComponent(categoria);
        const pie = (
          <PieTarjeta
            categoria={categoria}
            momento={datos.momento}
            ultimo={ultimo}
            interrumpidos={interrumpidos}
          />
        );

        if (!p && descanso) {
          const urlJornada = `/admin/partidos?categoria=${cat}&competicion=${encodeURIComponent(descanso.competicionId)}&j=${descanso.jornadaNumero}`;
          return (
            <section
              key={`${categoria}-descanso`}
              className={styles.tarjeta}
              data-destacada={destacadaEsta || undefined}
              aria-label={`${categoria}: Descanso`}
            >
              <article className={styles.partido} data-partido-inicio data-descanso-inicio>
                <p className={styles.cabecera}>
                  <span className={styles.categoria}>{categoria} · Descanso</span>
                  <span className={styles.jornada}>J{descanso.jornadaNumero}</span>
                </p>
                <p className={styles.cuando}>
                  <Link
                    href={urlJornada}
                    transitionTypes={["nav-forward"]}
                    aria-label={`Ver jornada ${descanso.jornadaNumero} de ${categoria}`}
                    data-abrir-partido
                  >
                    Esta semana descansa en {descanso.competicion}.
                  </Link>
                </p>
              </article>
              {pie}
            </section>
          );
        }

        if (!p) return null;
        const despues = trasPartido(p, datos.momento);
        const enCurso = directoEnCurso(p, datos.momento);
        const tareaEsta = destacadaEsta ? tarea : null;
        const abrir = urlPartidoLiga(categoria, p);
        const cuando = fechaPartido(p.fecha);
        const rotulo = rotuloInterrupcion(p.estado, p.federacion);
        const resultado = marcador(p);
        const equipos = [
          {
            nombre: p.santiso,
            escudo: p.santisoEscudoUrl,
            goles: p.golesSantiso,
            puesto: p.clasificacion,
            propio: true,
          },
          {
            nombre: p.rival.nombre,
            escudo: p.rival.escudoUrl,
            goles: p.golesRival,
            puesto: p.clasificacionRival,
            propio: false,
          },
        ];
        if (!p.santisoLocal) equipos.reverse();
        const tipo = enCurso
          ? "En directo"
          : despues || (rotulo && p.fecha && p.fecha.slice(0, 10) < datos.momento.slice(0, 10))
            ? "Último partido"
            : "Próximo partido";
        const estadoJornada = rotulo ? null : estadoVisiblePartido(p, datos.momento);
        const urlDescanso = descanso
          ? `/admin/partidos?categoria=${cat}&competicion=${encodeURIComponent(descanso.competicionId)}&j=${descanso.jornadaNumero}`
          : null;

        return (
          <section
            key={`${categoria}-${p.id}`}
            className={styles.tarjeta}
            data-destacada={destacadaEsta || undefined}
            aria-label={`${categoria}: ${tipo}`}
          >
            {descanso && urlDescanso && (
              <Link
                href={urlDescanso}
                className={styles.avisoDescanso}
                data-descanso-inicio
                transitionTypes={["nav-forward"]}
              >
                <span>
                  <strong>Descanso esta semana</strong> · Jornada {descanso.jornadaNumero}
                </span>
                <span aria-hidden="true">→</span>
              </Link>
            )}
            <article className={styles.partido} data-partido-inicio>
              <p className={styles.cabecera}>
                <span className={styles.categoria}>
                  {categoria} · {tipo}
                </span>
                <span className={styles.jornada}>
                  J{p.jornadaNumero}
                  {estadoJornada ? ` · ${estadoJornada}` : ""}
                </span>
              </p>
              <ul
                className={styles.equipos}
                aria-label={resultado ? `Resultado ${resultado.cifras}` : undefined}
              >
                {equipos.map((e) => (
                  <li key={e.nombre} data-propio={e.propio || undefined}>
                    {e.escudo ? (
                      // eslint-disable-next-line @next/next/no-img-element -- escudo de la media local
                      <img src={e.escudo} alt="" width={28} height={28} />
                    ) : (
                      <span className={styles.sinEscudo} aria-hidden="true">
                        {iniciales(e.nombre)}
                      </span>
                    )}
                    <span className={styles.nombreEquipo}>{e.nombre}</span>
                    {resultado ? <span className={styles.gol}>{e.goles}</span> : puestoDe(e.puesto)}
                  </li>
                ))}
              </ul>
              {rotulo && <EstadoInterrupcion rotulo={rotulo} fecha={p.fecha} />}
              {p.cambioFederacion && (
                <p className={styles.cambioFederacion}>
                  Cambio federación: {p.cambioFederacion.texto}
                </p>
              )}
              <p className={styles.cuando}>
                <Link
                  href={abrir}
                  transitionTypes={["nav-forward"]}
                  aria-label={`Ver partido de ${categoria} contra ${p.rival.nombre}: ${rotulo ?? cuando.dia}${p.campo ? `, ${p.campo}` : ""}`}
                  data-abrir-partido
                >
                  {!rotulo && <span className={styles.dia}>{cuando.dia}</span>}
                  {!rotulo && !resultado && cuando.hora && (
                    <span className={styles.hora}>{cuando.hora}</span>
                  )}
                  {p.campo && <span className={styles.campo}>{p.campo}</span>}
                </Link>
              </p>
            </article>
            {tareaEsta && (
              <Link
                className={styles.accion}
                data-accion-principal
                href={tareaEsta.href}
                transitionTypes={["nav-forward"]}
              >
                {tareaEsta.texto}
              </Link>
            )}
            {pie}
          </section>
        );
      })}
    </div>
  );
}

/** Bajo la ficha: el último resultado en una línea y, si los hay, los partidos interrumpidos. */
function PieTarjeta({
  categoria,
  momento,
  ultimo,
  interrumpidos,
}: {
  categoria: string;
  momento: string;
  ultimo: PartidoDeLaSemana | null;
  interrumpidos: PartidoDeLaSemana[];
}) {
  if (!ultimo && interrumpidos.length === 0) return null;
  const res = ultimo ? marcador(ultimo) : null;
  const letra = res ? res.desenlace[0] : null;
  return (
    <div className={styles.secundarios}>
      {ultimo && (
        <Link
          href={urlPartidoLiga(categoria, ultimo)}
          className={styles.resultadoSecundario}
          data-secundario-inicio
          transitionTypes={["nav-forward"]}
        >
          <span className={styles.secundarioJornada}>J{ultimo.jornadaNumero}</span>
          <span className={styles.secundarioTexto}>
            {ultimo.santisoLocal ? ultimo.rival.nombre : `en ${ultimo.rival.nombre}`}
          </span>
          <strong className={styles.secundarioMarcador}>
            {res ? res.cifras : estadoVisiblePartido(ultimo, momento)}
          </strong>
          {res && letra && (
            <span className={styles.desenlace} data-desenlace={letra} aria-label={res.desenlace}>
              {letra === "V" ? "G" : letra === "D" ? "P" : "E"}
            </span>
          )}
        </Link>
      )}
      {interrumpidos.map((s) => {
        const rotulo = rotuloInterrupcion(s.estado, s.federacion);
        return (
          <Link
            key={s.id}
            href={urlPartidoLiga(categoria, s)}
            className={styles.resultadoSecundario}
            data-interrumpido-inicio
            transitionTypes={["nav-forward"]}
          >
            <span className={styles.secundarioJornada}>J{s.jornadaNumero}</span>
            <span className={styles.secundarioTexto}>
              {s.santisoLocal ? s.rival.nombre : `en ${s.rival.nombre}`}
            </span>
            <strong className={styles.secundarioAviso}>{rotulo}</strong>
          </Link>
        );
      })}
    </div>
  );
}
