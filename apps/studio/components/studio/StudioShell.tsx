"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  useCallback,
  useEffect,
  useOptimistic,
  useRef,
  useState,
  useTransition,
  ViewTransition,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  SECCIONES,
  categoriaDe,
  reservada,
  rutaSeccion,
  seccionesDelMenu,
  type AccesoPanel,
  type Seccion,
} from "@/lib/navigation/contexto";
import {
  gruposVisibles,
  MENU,
  pestanaDe,
  pestanasVisibles,
  type EntradaMenu,
  type IdPestana,
  type PestanaMenu,
} from "@/lib/navigation/menu";
import { cerrarSesionYSalir } from "@/components/acceso/salir";
import { plantillaDeDireccion } from "@/components/admin/cartel/types";
import { Button } from "@/components/ui/foundation/Button";
import { Dialog } from "@/components/ui/foundation/Dialog";
import { useStudio } from "./StudioContext";
import { SelectorTema } from "./SelectorTema";
import { TarjetasMenu } from "./TarjetasMenu";
import { usePildora } from "@/lib/usePildora";
import styles from "./StudioShell.module.css";
/** Las pantallas de la competición con la subnavegación de «Liga» encima. */
const SUBNAV_LIGA = [
  { id: "partidos", label: "Partidos" },
  { id: "clasificacion", label: "Clasificación" },
  { id: "liga", label: "Goleadores" },
] as const;
const SUBNAV_VETERANOS = [...SUBNAV_LIGA, { id: "veteranos", label: "Plantilla" }] as const;
/** Lo que la barra de Liga lleva de una pantalla a otra: el contexto, no lo propio de cada una. */
const CONTEXTO_LIGA = ["categoria", "temporada", "competicion"];

/** Marca de sesión: la app ya arrancó en esta pestaña. */

function Icono({ trazo }: { trazo: string }) {
  return (
    <svg
      aria-hidden="true"
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={trazo} />
    </svg>
  );
}

export function StudioShell({
  children,
  acceso = null,
}: {
  children: ReactNode;
  acceso?: AccesoPanel;
}) {
  const pathname = usePathname();
  const { params, navigate, setParams, showToast } = useStudio();
  const section = SECCIONES.find((item) => pathname === `/admin/${item.id}`);
  const category = section?.id === "veteranos" ? "Veteranos" : categoriaDe(params);
  // La ficha «UD Santiso» no sale en el menú lateral, pero sí en la hoja «Más» de todos.
  const visibles = new Set<Seccion>([
    ...seccionesDelMenu(acceso).map((item) => item.id),
    "equipo",
  ]);
  const tecnico = acceso?.rol === "tecnico";
  const pestanas = pestanasVisibles(visibles, tecnico);
  const sinPermiso = !!section && reservada(section.id, acceso);
  // La hoja abierta: la de la pestaña tocada, o ninguna.
  const [hoja, setHoja] = useState<IdPestana | null>(null);
  const fichaEquipo = section?.id === "jugador" && params.get("origen") === "equipo";
  const pestanaActiva = fichaEquipo ? "equipo" : pestanaDe(section?.id);
  // Solo en sus propias pantallas: en una ficha no quedaría ninguna marcada.
  const liga = category === "Veteranos" ? SUBNAV_VETERANOS : SUBNAV_LIGA;
  const subnavLiga = liga.some((item) => item.id === section?.id);
  const enlacesEquipo = gruposVisibles(
    MENU.find((p) => p.id === "equipo")!,
    visibles,
    tecnico,
  ).flatMap((g) => g.entradas.map((e) => ({ id: e.seccion, label: e.label })));
  const subnavEquipo = enlacesEquipo.some((item) => item.id === section?.id);
  const enlaces = subnavEquipo ? enlacesEquipo : liga;
  const contextoLiga = new URLSearchParams(
    [...params].filter(([clave]) => CONTEXTO_LIGA.includes(clave)),
  );
  if (section?.id === "veteranos") contextoLiga.set("categoria", category);
  // A 360 px la pestaña marcada puede quedar fuera: se desplaza hasta verla.
  const subnavRef = useRef<HTMLElement>(null);
  const pildoraSubnav = usePildora('[aria-current="page"]');
  const refSubnav = useCallback(
    (el: HTMLElement | null) => {
      subnavRef.current = el;
      return pildoraSubnav(el);
    },
    [pildoraSubnav],
  );
  const navLateralRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = navLateralRef.current;
    if (!nav) return;
    const mas = nav.querySelector("details");
    if (mas) mas.open = pestanaActiva === "mas";
    if (nav.scrollHeight > nav.clientHeight) {
      nav.querySelector('[aria-current="page"]')?.scrollIntoView({
        block: "nearest",
        inline: "nearest",
      });
    }
  }, [section?.id, category, pestanaActiva]);
  const [hayPestanasAlInicio, setHayPestanasAlInicio] = useState(false);
  const [hayPestanasAlFinal, setHayPestanasAlFinal] = useState(false);
  useEffect(() => {
    const nav = subnavRef.current;
    const primera = nav?.firstElementChild;
    const ultima = nav?.lastElementChild;
    if (!primera || !ultima) return;

    const bordes = new IntersectionObserver(
      (entradas) => {
        for (const { target, intersectionRatio } of entradas) {
          if (target === primera) setHayPestanasAlInicio(intersectionRatio < 1);
          else setHayPestanasAlFinal(intersectionRatio < 1);
        }
      },
      { root: nav, threshold: 1 },
    );
    bordes.observe(primera);
    bordes.observe(ultima);
    return () => bordes.disconnect();
  }, [subnavLiga, subnavEquipo, liga, sinPermiso]);
  // La pestaña marcada, entera y con la anterior a la vista si cabe: ninguna queda cortada a la
  // izquierda (a la derecha, el difuminado avisa de que hay más).
  useEffect(() => {
    const nav = subnavRef.current;
    const actual = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !actual) return;
    const caja = nav.getBoundingClientRect();
    const borde = (el: Element) => el.getBoundingClientRect().left - caja.left + nav.scrollLeft;
    const inicio = borde(actual);
    const anterior = actual.previousElementSibling;
    const conAnterior = anterior ? borde(anterior) : inicio;
    const cabe = inicio + actual.offsetWidth - conAnterior <= nav.clientWidth;
    nav.scrollTo({ left: Math.max(0, (cabe ? conAnterior : inicio) - 2), behavior: "instant" });
  }, [section?.id]);
  const plantilla =
    section?.id === "carteles"
      ? plantillaDeDireccion(params.get("plantilla"), params.get("tema"))
      : null;
  const tituloCartel = plantilla?.label;
  const [, iniciarTransicion] = useTransition();
  const [destinoOptimista, marcarDestino] = useOptimistic({
    seccion: section?.id,
    categoria: category,
  });
  const seccionVisual = destinoOptimista.seccion;
  const categoriaVisual = destinoOptimista.categoria;
  const pestanaVisual = seccionVisual === "jugador" && fichaEquipo ? "equipo" : pestanaDe(seccionVisual);
  const categories = ["Senior", "Veteranos"] as const;
  const filtroLocal = ["equipos", "federacion", "calendario", "archivo"].some(
    (id) => id === section?.id,
  );
  const enlaceArchivo = (
    <Link
      href={rutaSeccion("archivo", new URLSearchParams({ categoria: category }))}
      className={styles.atajoArchivo}
      transitionTypes={["nav-forward"]}
    >
      Archivo de temporadas
    </Link>
  );
  const selector = (
    <div role="group" aria-label="Categoría deportiva" className={styles.categories}>
      {categories.map((value) => (
        <Button
          key={value}
          size="sm"
          variant="ghost"
          aria-pressed={categoriaVisual === value}
          onClick={() => {
            if (value === category) return;
            if (section?.id === "veteranos") {
              saltar("/admin/partidos", "partidos");
              return;
            }
            if (setParams({ categoria: value, partido: null, id: null })) {
              iniciarTransicion(() =>
                marcarDestino({ seccion: section?.id, categoria: value }),
              );
            }
          }}
        >
          {value}
        </Button>
      ))}
    </div>
  );
  function saltar(
    href: string,
    seccionDestino: Seccion,
    categoriaDestino: "Senior" | "Veteranos" = "Senior",
  ) {
    if (navigate(href, "nav-tab")) {
      iniciarTransicion(() =>
        marcarDestino({ seccion: seccionDestino, categoria: categoriaDestino }),
      );
    }
  }
  function rutaEntrada(entrada: EntradaMenu) {
    return rutaSeccion(entrada.seccion, new URLSearchParams(entrada.extra));
  }
  function esActual(entrada: EntradaMenu, seccionId = section?.id) {
    if (entrada.seccion !== seccionId) return false;
    // «UD Santiso» (ficha sin `id`) no es la ficha de un rival abierta desde Liga.
    if (entrada.seccion === "equipo" && params.get("id")) return false;
    return !entrada.extra?.plantilla || entrada.extra.plantilla === params.get("plantilla");
  }
  function ir(entrada: EntradaMenu, alElegir?: () => void) {
    alElegir?.();
    if (!esActual(entrada) || (subnavLiga && category !== "Senior")) {
      saltar(rutaEntrada(entrada), entrada.seccion, "Senior");
    }
  }
  function tocarPestana(pestana: PestanaMenu) {
    if (pestana.id === "mas") setHoja("mas");
    else if (pestana.id === "carteles") saltar("/admin/carteles", "carteles");
    else if (pestana.directa) {
      const mantenerLiga = pestana.id === "liga" && pestanaActiva === "liga";
      const contexto = mantenerLiga ? contextoLiga : new URLSearchParams();
      saltar(
        rutaSeccion(pestana.directa, contexto),
        pestana.directa,
        mantenerLiga ? category : "Senior",
      );
    }
  }
  /** Lateral de escritorio: las mismas pestañas y entradas que la barra del móvil. */
  function navigation() {
    return (
      <nav aria-label="Navegación principal" className={styles.nav} ref={navLateralRef}>
        <Link
          href="/admin/inicio"
          aria-current={seccionVisual === "inicio" ? "page" : undefined}
          className={styles.link}
          onNavigate={(event) => {
            event.preventDefault();
            if (section?.id !== "inicio") saltar("/admin/inicio", "inicio");
          }}
        >
          Inicio
        </Link>
        {pestanas
          .filter((p) => p.grupos)
          .map((pestana) => {
            if (pestana.id === "carteles")
              return (
                <Link
                  key="carteles"
                  href="/admin/carteles"
                  className={styles.link}
                  aria-current={pestanaVisual === "carteles" ? "page" : undefined}
                  onNavigate={(e) => {
                    e.preventDefault();
                    saltar("/admin/carteles", "carteles");
                  }}
                >
                  Carteles
                </Link>
              );
            const grupos = gruposVisibles(pestana, visibles, tecnico);
            const enlaceLateral = (entrada: EntradaMenu) => (
              <Link
                key={`${entrada.seccion}-${entrada.label}`}
                href={rutaEntrada(entrada)}
                aria-current={
                  esActual(entrada, seccionVisual) &&
                  !(
                    SUBNAV_LIGA.some((item) => item.id === seccionVisual) &&
                    categoriaVisual === "Veteranos"
                  )
                    ? "page"
                    : undefined
                }
                className={styles.link}
                onNavigate={(event) => {
                  event.preventDefault();
                  ir(entrada);
                }}
              >
                {entrada.label}
              </Link>
            );
            if (pestana.id === "mas")
              return (
                <details key={pestana.id} open={pestanaActiva === "mas"}>
                  <summary className={styles.mas}>{pestana.label}</summary>
                  {grupos.map((grupo) => (
                    <section key={grupo.titulo} aria-label={grupo.titulo}>
                      <h2 className={styles.group}>{grupo.titulo}</h2>
                      <div className={styles.enlacesEnColumnas}>{grupo.entradas.map(enlaceLateral)}</div>
                    </section>
                  ))}
                </details>
              );
            return (
              <section
                key={pestana.id}
                className={pestana.id === "liga" ? styles.ligas : undefined}
              >
                <div>
                  <h2 className={styles.group}>{pestana.label}</h2>
                  <div className={pestana.id === "equipo" ? styles.enlacesEnColumnas : undefined}>
                    {grupos.flatMap((grupo) => grupo.entradas.map(enlaceLateral))}
                  </div>
                </div>
                {pestana.id === "liga" && (
                  <section aria-label="Consulta de Veteranos">
                    <h2 className={styles.group}>Veteranos</h2>
                    {SUBNAV_VETERANOS.map((item) => {
                      const href = rutaSeccion(
                        item.id,
                        new URLSearchParams({ categoria: "Veteranos" }),
                      );
                      return (
                        <Link
                          key={item.id}
                          href={href}
                          className={styles.link}
                          aria-label={item.label + " de Veteranos"}
                          aria-current={
                            seccionVisual === item.id && categoriaVisual === "Veteranos"
                              ? "page"
                              : undefined
                          }
                          onNavigate={(e) => {
                            e.preventDefault();
                            saltar(href, item.id, "Veteranos");
                          }}
                        >
                          {item.label}
                        </Link>
                      );
                    })}
                  </section>
                )}
              </section>
            );
          })}
      </nav>
    );
  }
  const abierta = pestanas.find((p) => p.id === hoja);
  return (
    <div className={styles.shell}>
      <a className={styles.skip} href="#contenido">
        Saltar al contenido
      </a>
      <aside className={styles.lateral}>
        <div className={styles.sidebar}>
          <Link
            className={styles.brand}
            href="/admin/inicio"
            onNavigate={(e) => {
              e.preventDefault();
              if (section?.id !== "inicio") saltar("/admin/inicio", "inicio");
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- icono estático de /public */}
            <img className={styles.logo} src="/logos/app-192.png" alt="" width={40} height={40} />
            <span>UD SANTISO</span>
            <strong>Studio</strong>
          </Link>
          {navigation()}
          {acceso && (
            <div className={styles.cuenta}>
              <span>{acceso.nombre}</span>
              <button type="button" onClick={() => void cerrarSesionYSalir(showToast)}>
                Salir
              </button>
            </div>
          )}
          <SelectorTema lateral />
        </div>
      </aside>
      <div className={styles.main}>
        <header className={styles.header}>
          <div className={styles.heading}>
            {section?.id !== "inicio" && (
              <button
                type="button"
                className={styles.atras}
                aria-label="Atrás"
                onClick={() => {
                  if (window.history.length > 1) window.history.back();
                  else navigate(rutaSeccion("inicio", new URLSearchParams()), "nav-back");
                }}
              >
                <Icono trazo="M15 5l-7 7 7 7" />
              </button>
            )}
            <div>
              {/* El antetítulo es la pestaña del menú donde vive la pantalla; en Inicio no se
                  repite el título encima del título. */}
              {(() => {
                const pestana = MENU.find((p) => p.id === pestanaActiva)?.label;
                return pestana && pestana !== section?.label ? (
                  <p className={styles.eyebrow}>{pestana}</p>
                ) : null;
              })()}
              {/* En Carteles, el nombre del cartel abierto; el catálogo es «Carteles». */}
              <h1>{tituloCartel ?? section?.label ?? "Panel"}</h1>
            </div>
          </div>

        </header>
        <main id="contenido" tabIndex={-1} className={styles.content}>
          {sinPermiso ? (
            <p role="status" className={styles.aviso}>
              Esta sección es solo para el administrador.
            </p>
          ) : (
            <>
              {filtroLocal && <div className={styles.filtrosCategoria}>{selector}</div>}
              {section?.id === "temporadas" && enlaceArchivo}
              {(subnavLiga || subnavEquipo) && (
                <div
                  className={styles.barraSeccion}
                  data-con-categoria={subnavLiga || undefined}
                  data-solo-movil={(subnavEquipo && !subnavLiga) || undefined}
                >
                  {subnavLiga && (
                    <div className={styles.filtrosCategoria}>
                      {selector}
                      {category === "Veteranos" && !tecnico && (
                        <Link
                          href="/admin/carteles?categoria=Veteranos"
                          className={styles.atajoCarteles}
                          transitionTypes={["nav-forward"]}
                        >
                          Carteles
                        </Link>
                      )}
                      {(category === "Veteranos" || section?.id === "clasificacion") && enlaceArchivo}
                    </div>
                  )}
                  <div
                    className={styles.subnavMarco}
                    data-hay-inicio={hayPestanasAlInicio || undefined}
                    data-hay-final={hayPestanasAlFinal || undefined}
                  >
                    <nav
                      aria-label={subnavEquipo ? "Equipo" : "Liga"}
                      className={styles.subnav}
                      ref={refSubnav}
                    >
                      {enlaces.map((item) => {
                        const destino = rutaSeccion(item.id, contextoLiga);
                        return (
                          <Link
                            key={item.id}
                            href={destino}
                            aria-current={item.id === seccionVisual ? "page" : undefined}
                            onNavigate={(event) => {
                              event.preventDefault();
                              if (item.id !== section?.id)
                                saltar(
                                  destino,
                                  item.id,
                                  subnavEquipo ? "Senior" : category,
                                );
                            }}
                          >
                            <span data-texto={item.label}>{item.label}</span>
                            {item.id === section?.id && (
                              <ViewTransition
                                name={
                                  subnavEquipo
                                    ? "indicador-subnav-equipo"
                                    : "indicador-subnav-liga"
                                }
                                share="indicador-subnav"
                                default="none"
                              >
                                <span className={styles.subnavIndicador} aria-hidden="true" />
                              </ViewTransition>
                            )}
                          </Link>
                        );
                      })}
                    </nav>
                  </div>
                </div>
              )}
              {children}
            </>
          )}
        </main>
        <nav
          aria-label="Accesos rápidos"
          className={styles.tabs}
          style={{ "--pestanas": pestanas.length } as CSSProperties}
        >
          {pestanas.map((pestana) =>
            pestana.grupos ? (
              <button
                key={pestana.id}
                type="button"
                className={styles.tab}
                data-activa={pestana.id === pestanaVisual}
                aria-current={pestana.id === pestanaVisual ? "page" : undefined}
                aria-haspopup={pestana.id === "mas" ? "dialog" : undefined}
                onClick={() => tocarPestana(pestana)}
              >
                <span className={styles.tabIcono}>
                  <Icono trazo={pestana.icono} />
                </span>
                {pestana.label}
              </button>
            ) : (
              <Link
                key={pestana.id}
                href="/admin/inicio"
                aria-current={seccionVisual === "inicio" ? "page" : undefined}
                data-activa={pestana.id === pestanaVisual}
                className={styles.tab}
                onNavigate={(event) => {
                  event.preventDefault();
                  if (section?.id !== "inicio") saltar("/admin/inicio", "inicio");
                }}
              >
                <span className={styles.tabIcono}>
                  <Icono trazo={pestana.icono} />
                </span>
                {pestana.label}
              </Link>
            ),
          )}
        </nav>
        <Dialog
          open={!!abierta}
          onClose={() => setHoja(null)}
          title={abierta?.label ?? ""}
          closeLabel="Cerrar menú"
          mobilePresentation="sheet"
          lightDismiss
        >
          {/* Solo montada mientras está abierta: si no, las entradas salen dos veces. */}
          {abierta && (
            <>
              {abierta.id === "mas" && <SelectorTema />}
              <TarjetasMenu
                grupos={gruposVisibles(abierta, visibles, tecnico)}
                alElegir={() => setHoja(null)}
              />
              {abierta.id === "mas" && acceso && (
                <div className={`${styles.cuenta} ${styles.cuentaHoja}`}>
                  <span>{acceso.nombre}</span>
                  <button type="button" onClick={() => void cerrarSesionYSalir(showToast)}>
                    Salir
                  </button>
                </div>
              )}
            </>
          )}
        </Dialog>
      </div>
    </div>
  );
}
