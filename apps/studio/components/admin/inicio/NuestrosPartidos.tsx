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
  secundarios: PartidoDeLaSemana[];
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
    // Si descansa esta semana y no quedan próximos partidos, la tarjeta principal es el descanso y
    // el último jugado pasa a resultado secundario.
    const soloDescanso = Boolean(c.descanso && !c.proximo);
    const elegido = soloDescanso
      ? null
      : (partidoEnMesa(c.proximo, c.ultimo, pantalla.momento) ??
        c.partidos.find((p) => Boolean(rotuloInterrupcion(p.estado, p.federacion))) ??
        null);
    if (!elegido && !c.descanso) continue;

    const secundarios = soloDescanso
      ? c.ultimo
        ? [c.ultimo]
        : []
      : c.partidos
          .filter(
            (p) =>
              p.id !== elegido?.id &&
              !rotuloInterrupcion(p.estado, p.federacion) &&
              trasPartido(p, pantalla.momento),
          )
          .sort(
            (a, b) =>
              (b.fecha ?? "").localeCompare(a.fecha ?? "") || b.jornadaNumero - a.jornadaNumero,
          );

    const interrumpidos = c.partidos.filter(
      (p) => p.id !== elegido?.id && Boolean(rotuloInterrupcion(p.estado, p.federacion)),
    );

    tarjetas.push({
      categoria: c.categoria,
      partido: elegido,
      descanso: c.descanso,
      secundarios,
      interrumpidos,
    });
  }
  return { momento: pantalla.momento, tarjetas };
}

function preparacionSenior(p: PartidoDeLaSemana, categoria: string, despues: boolean) {
  if (despues || !preparaConvocatoria(categoria)) return null;
  const { titulares, convocatoria } = p.preparacion;
  if (titulares > 0 && convocatoria)
    return `${convocatoria} convocados · Once ${titulares}/${TITULARES}`;
  if (titulares > 0) return `Once inicial · ${titulares}/${TITULARES}`;
  if (convocatoria !== null) return convocatoria > 0 ? `${convocatoria} convocados` : null;
  return null;
}

/**
 * Portada del Studio: Senior primero y Veteranos después. Cada tarjeta abre su partido exacto con
 * el contexto completo en la dirección; en Senior ofrece abrir o seguir la libreta el día de juego.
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

  return (
    <div className={styles.partidos}>
      {datos.tarjetas.map((tarjeta, indice) => {
        const { categoria, partido: p, descanso, secundarios, interrumpidos } = tarjeta;
        const destacadaEsta = indice === destacada;
        const cat = encodeURIComponent(categoria);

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
                <p className={styles.partidoContexto}>
                  <span className={styles.categoria}>{categoria} · Descanso</span>
                  <span className={styles.jornada}>J{descanso.jornadaNumero}</span>
                </p>
                <div className={styles.cruce}>
                  <p className={styles.descansoTitulo}>
                    Esta semana descansa en {descanso.competicion}.
                  </p>
                </div>
                <p className={styles.partidoCuando} data-con-accion>
                  <Link
                    href={urlJornada}
                    transitionTypes={["nav-forward"]}
                    aria-label={`Ver jornada ${descanso.jornadaNumero} de ${categoria}`}
                    data-abrir-partido
                  >
                    <span className={styles.cuandoMeta}>
                      <span>Jornada {descanso.jornadaNumero}</span>
                    </span>
                    <span className={styles.accion}>
                      Ver jornada <span aria-hidden="true">→</span>
                    </span>
                  </Link>
                </p>
              </article>
              <EnlacesSecundarios
                categoria={categoria}
                momento={datos.momento}
                secundarios={secundarios}
                interrumpidos={interrumpidos}
              />
            </section>
          );
        }

        if (!p) return null;
        const despues = trasPartido(p, datos.momento);
        const enCurso = directoEnCurso(p, datos.momento);
        const principal = destacadaEsta ? accionInicioSenior(p, categoria, datos.momento) : null;
        const abrir = urlPartidoLiga(categoria, p);
        const cuando = fechaPartido(p.fecha);
        const equipos = [
          {
            nombre: p.santiso,
            escudo: p.santisoEscudoUrl,
            goles: p.golesSantiso,
            propio: true,
          },
          { nombre: p.rival.nombre, escudo: p.rival.escudoUrl, goles: p.golesRival, propio: false },
        ];
        if (!p.santisoLocal) equipos.reverse();
        const rotulo = rotuloInterrupcion(p.estado, p.federacion);
        const tipo = enCurso
          ? "En directo"
          : despues || (rotulo && p.fecha && p.fecha.slice(0, 10) < datos.momento.slice(0, 10))
            ? "Último partido"
            : "Próximo partido";
        const resultado = marcador(p);
        const estadoJornada = rotulo ? null : estadoVisiblePartido(p, datos.momento);
        const estadoTarea = rotulo ? null : preparacionSenior(p, categoria, despues);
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
              <p className={styles.partidoContexto}>
                <span className={styles.categoria}>
                  {categoria} · {tipo}
                </span>
                <span className={styles.jornada}>
                  J{p.jornadaNumero}
                  {estadoJornada ? ` · ${estadoJornada}` : ""}
                </span>
                {p.clasificacion ? (
                  <Link
                    href={`/admin/clasificacion?categoria=${cat}&competicion=${encodeURIComponent(p.competicionId)}`}
                    className={styles.puesto}
                    transitionTypes={["nav-forward"]}
                    aria-label={`Clasificación: ${p.clasificacion.posicion}º con ${p.clasificacion.puntos} puntos`}
                  >
                    <strong>{p.clasificacion.posicion}º</strong> ·{" "}
                    <span className={styles.puntosCifra}>{p.clasificacion.puntos}</span> pts
                  </Link>
                ) : null}
              </p>
              <div className={styles.cruce}>
                <ul aria-label={resultado ? `Resultado ${resultado.cifras}` : undefined}>
                  {equipos.map((e) => (
                    <li key={e.nombre} data-propio={e.propio || undefined}>
                      {e.escudo ? (
                        // eslint-disable-next-line @next/next/no-img-element -- escudo de la media local
                        <img src={e.escudo} alt="" width={24} height={24} />
                      ) : (
                        <span className={styles.sinEscudo} aria-hidden="true">
                          {iniciales(e.nombre)}
                        </span>
                      )}
                      <span className={styles.nombreEquipo}>{e.nombre}</span>
                      {resultado && <span className={styles.gol}>{e.goles}</span>}
                    </li>
                  ))}
                </ul>
                {rotulo ? (
                  <EstadoInterrupcion rotulo={rotulo} fecha={p.fecha} />
                ) : (
                  !resultado && <p className={styles.hora}>{despues ? "—" : cuando.hora || "—"}</p>
                )}
              </div>
              {estadoTarea && <p className={styles.tarea}>{estadoTarea}</p>}
              {p.cambioFederacion && (
                <p className={styles.cambioFederacion}>
                  Cambio federación: {p.cambioFederacion.texto}
                </p>
              )}
              <p className={styles.partidoCuando} data-con-accion={!principal || undefined}>
                <Link
                  href={abrir}
                  transitionTypes={["nav-forward"]}
                  aria-label={`Ver partido de ${categoria} contra ${p.rival.nombre}: ${rotulo ?? cuando.dia}${p.campo ? `, ${p.campo}` : ""}`}
                  data-abrir-partido
                >
                  <span className={styles.cuandoMeta}>
                    {!rotulo && <span>{cuando.dia}</span>}
                    {p.campo && <span className={styles.campo}>{p.campo}</span>}
                  </span>
                  {!principal && (
                    <span className={styles.accion}>
                      Ver partido <span aria-hidden="true">→</span>
                    </span>
                  )}
                </Link>
              </p>
            </article>
            {principal && (
              <Link
                className={styles.accion}
                data-accion-principal
                href={principal.href}
                transitionTypes={["nav-forward"]}
              >
                {principal.texto} <span aria-hidden="true">→</span>
              </Link>
            )}
            <EnlacesSecundarios
              categoria={categoria}
              momento={datos.momento}
              secundarios={secundarios}
              interrumpidos={interrumpidos}
            />
          </section>
        );
      })}
    </div>
  );
}

function EnlacesSecundarios({
  categoria,
  momento,
  secundarios,
  interrumpidos,
}: {
  categoria: string;
  momento: string;
  secundarios: PartidoDeLaSemana[];
  interrumpidos: PartidoDeLaSemana[];
}) {
  if (secundarios.length === 0 && interrumpidos.length === 0) return null;
  return (
    <div className={styles.secundarios}>
      {secundarios.map((s) => {
        const res = marcador(s);
        const estado = res ? res.cifras : estadoVisiblePartido(s, momento);
        return (
          <Link
            key={s.id}
            href={urlPartidoLiga(categoria, s)}
            className={styles.resultadoSecundario}
            data-secundario-inicio
            transitionTypes={["nav-forward"]}
          >
            <span className={styles.secundarioTexto}>
              Recién jugado · J{s.jornadaNumero} ·{" "}
              {s.santisoLocal ? `vs ${s.rival.nombre}` : `en ${s.rival.nombre}`}
            </span>
            <strong className={styles.secundarioMarcador}>{estado}</strong>
          </Link>
        );
      })}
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
            <span className={styles.secundarioTexto}>
              J{s.jornadaNumero} ·{" "}
              {s.santisoLocal ? `vs ${s.rival.nombre}` : `en ${s.rival.nombre}`}
            </span>
            <strong className={styles.secundarioAviso}>{rotulo}</strong>
          </Link>
        );
      })}
    </div>
  );
}
