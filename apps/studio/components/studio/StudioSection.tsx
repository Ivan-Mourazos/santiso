"use client";
import dynamic from "next/dynamic";
import { useEffect, useSyncExternalStore, ViewTransition, type ReactNode } from "react";
import type { Seccion } from "@/lib/navigation/contexto";
import { categoriaDe } from "@/lib/navigation/contexto";
import { destinoRetirado, plantillaDeDireccion } from "@/components/admin/cartel/types";
import { EmptyState, LoadingState } from "@/components/ui/foundation/States";
import { useStudio } from "./StudioContext";
import styles from "./StudioShell.module.css";
const loading = () => <LoadingState title="Cargando sección…" />;
const loadingScoreboard = () => <LoadingState title="Abriendo el directo…" shape="scoreboard" />;
const Home = dynamic(() => import("@/components/admin/inicio/AdminInicio"), { loading });
const Matches = dynamic(() => import("@/components/admin/liga/AdminPartidos"), { loading });
const Calendar = dynamic(() => import("@/components/admin/calendario/AdminCalendario"), {
  loading,
});
const League = dynamic(() => import("@/components/admin/clasificacion/AdminClasificacion"), {
  loading,
});
const Players = dynamic(() => import("@/components/admin/AdminPlayers"), { loading });
const Staff = dynamic(() => import("@/components/admin/AdminStaff"), { loading });
const Teams = dynamic(() => import("@/components/admin/AdminEquipos"), { loading });
const Sponsors = dynamic(() => import("@/components/admin/AdminSponsors"), { loading });
const Seasons = dynamic(() => import("@/components/admin/AdminTemporadas"), { loading });
const Lineup = dynamic(() => import("@/components/admin/alineacion/AdminAlineacion"), {
  loading,
});
const Callup = dynamic(() => import("@/components/admin/convocatoria/AdminConvocatoria"), {
  loading,
});
const Live = dynamic(() => import("@/components/admin/directo/AdminDirecto"), {
  loading: loadingScoreboard,
});
const Training = dynamic(() => import("@/components/admin/adestramentos/AdminAdestramentos"), {
  loading,
});
const Fines = dynamic(() => import("@/components/admin/multas/AdminMultas"), { loading });
const Federation = dynamic(() => import("@/components/admin/federacion/AdminFederacion"), {
  loading,
});
const Shields = dynamic(() => import("@/components/admin/federacion/EscudosFederacion"), {
  loading,
});
const Posters = dynamic(() => import("@/components/admin/GeneradorCartel"), { loading });
const PosterCatalog = dynamic(() => import("@/components/admin/cartel/CatalogoCarteles"), {
  loading,
});
const Graphics = dynamic(() => import("@/components/admin/ajustes/AjustesGraficos"), { loading });
const LeagueTables = dynamic(() => import("@/components/admin/liga/AdminLiga"), { loading });
const TeamCard = dynamic(() => import("@/components/admin/fichas/FichaEquipoPantalla"), {
  loading,
});
const PlayerCard = dynamic(() => import("@/components/admin/fichas/FichaJugadorPantalla"), {
  loading,
});
const Archive = dynamic(() => import("@/components/admin/fichas/Archivo"), { loading });
const Users = dynamic(() => import("@/components/admin/acceso/AdminUsuarios"), { loading });
const Account = dynamic(() => import("@/components/admin/acceso/MiCuenta"), { loading });
const subscribeHydration = () => () => {};
const clientReady = () => true;
const serverReady = () => false;

export function StudioSection({ section }: { section: Seccion }) {
  const { params, setParams, showToast, showConfirm, acceso } = useStudio();
  const hydrated = useSyncExternalStore(subscribeHydration, clientReady, serverReady);
  const equipoSenior = [
    "convocatoria",
    "alineacion",
    "adestramentos",
    "multas",
    "jugadores",
    "tecnicos",
  ].includes(section);
  const category = equipoSenior ? "Senior" : categoriaDe(params);
  const adestramentos = section === "adestramentos";
  useEffect(() => {
    if (
      equipoSenior &&
      (params.has("categoria") ||
        params.has("competicion") ||
        params.has("jornada") ||
        params.has("j"))
    ) {
      setParams(
        {
          categoria: null,
          competicion: null,
          jornada: null,
          j: null,
          partido: params.get("partido"),
        },
        true,
      );
    }
  }, [equipoSenior, params, setParams]);
  const feedback = { showToast, showConfirm };
  // Partidos tampoco: sigue la competición elegida por su cuenta, y remontarla al fijarse la
  // competición en la URL la cargaba dos veces al entrar.
  // Equipos no entra: carga el catálogo una vez y filtra en memoria por la competición elegida.
  // Remontarla al cambiar de competición no aporta nada y abre una carrera: un diálogo abierto
  // justo después de cambiar se montaba en la instancia vieja y desaparecía con ella.
  const contextual = section === "calendario" || section === "clasificacion" || section === "liga";
  // Plantilla y staff son por temporada: cambiar de temporada tiene que volver a montarlos.
  const squad = section === "jugadores" || section === "tecnicos" || section === "directiva";
  const key = adestramentos
    ? section
    : contextual
      ? `${section}:${category}:${params.get("temporada") ?? ""}:${params.get("competicion") ?? ""}`
      : squad
        ? `${section}:${category}:${params.get("temporada") ?? ""}`
        : `${section}:${category}`;
  // Sin plantilla elegida, Carteles enseña el catálogo.
  const template = plantillaDeDireccion(params.get("plantilla"), params.get("tema"))?.id ?? null;
  // Un enlace a una plantilla retirada se corrige en la dirección: «partido» pasa a Próximos
  // (sin partido elegido, que ahí no se usa), Resultado o O Noso 11 sueltos, al carrusel, y los
  // temas retirados del anuncio, a Comunicado (con su tipo) o a Fichaje.
  const retirada =
    section === "carteles" ? destinoRetirado(params.get("plantilla"), params.get("tema")) : null;
  const destinoPlantilla = retirada?.plantilla ?? null;
  const destinoTema = retirada?.tema ?? null;
  useEffect(() => {
    if (!destinoPlantilla) return;
    setParams(
      destinoPlantilla === "proximos"
        ? { plantilla: destinoPlantilla, tema: null, partido: null }
        : { plantilla: destinoPlantilla, tema: destinoTema },
      true,
    );
  }, [destinoPlantilla, destinoTema, setParams]);
  if (!hydrated) {
    if (section === "directo") return loadingScoreboard();
    return <LoadingState title="Preparando sección…" />;
  }
  return (
    <div
      key={key}
      className={styles.panel}
      data-desplazamiento-pagina={section === "directo" || undefined}
    >
      {section === "inicio" && <Home />}
      {section === "partidos" && <Matches categoria={category} />}
      {section === "calendario" && <Calendar {...feedback} categoria={category} />}
      {section === "clasificacion" && <League categoria={category} />}
      {section === "liga" && <LeagueTables showToast={showToast} categoria={category} />}
      {section === "veteranos" && <Players {...feedback} categoria="Veteranos" />}
      {section === "jugadores" && <Players {...feedback} categoria={category} />}
      {section === "tecnicos" && <Staff {...feedback} tipo="Tecnico" categoria={category} />}
      {section === "directiva" && <Staff {...feedback} tipo="Directiva" />}
      {section === "equipos" && <Teams {...feedback} categoria={category} />}
      {section === "patrocinadores" && <Sponsors {...feedback} />}
      {section === "temporadas" && <Seasons {...feedback} />}
      {/* Solo el Senior convoca y alinea: Veteranos no prepara el partido así. */}
      {section === "convocatoria" && (
        <Callup categoria="Senior" partidoInicial={params.get("partido")} showToast={showToast} />
      )}
      {section === "alineacion" && (
        <Lineup categoria="Senior" partidoInicial={params.get("partido")} showToast={showToast} />
      )}
      {section === "directo" && (
        <Live key={params.get("partido")} partidoId={params.get("partido")} />
      )}
      {adestramentos && <Training showConfirm={showConfirm} />}
      {section === "multas" && <Fines {...feedback} />}
      {section === "equipo" && <TeamCard equipoId={params.get("id")} />}
      {section === "jugador" && <PlayerCard jugadorId={params.get("id")} />}
      {section === "archivo" && <Archive categoria={category} />}
      {section === "federacion" && <Federation showToast={showToast} categoria={category} />}
      {section === "escudos" && <Shields showToast={showToast} />}
      {section === "carteles" && (
        <PantallaDentro clave={template ?? "catalogo"}>
          {template ? (
            <Posters
              templateId={template}
              temaInicial={params.get("tema")}
              partidoInicial={params.get("partido")}
              rellenarProximos={params.get("rellenar") === "1"}
              showToast={showToast}
            />
          ) : (
            <PosterCatalog />
          )}
        </PantallaDentro>
      )}
      {section === "ajustes-graficos" && <Graphics showToast={showToast} />}
      {section === "usuarios" && <Users {...feedback} />}
      {/* Sin acceso con contraseña no hay cuenta que cambiar ni sesión que cerrar. */}
      {section === "cuenta" &&
        (acceso ? (
          <Account showToast={showToast} />
        ) : (
          <EmptyState
            title="El acceso con contraseña está apagado en esta copia"
            detail="Aquí se entra sin usuario ni contraseña: no hay cuenta que cambiar ni sesión que cerrar."
          />
        ))}
    </div>
  );
}

const TIPOS_PANTALLA = {
  "nav-forward": "nav-forward",
  "nav-back": "nav-back",
  "nav-tab": "nav-tab",
  default: "none",
};

/**
 * Pantalla que cambia sin cambiar de ruta (del catálogo de carteles a un cartel): se desliza
 * como las demás al entrar y al volver.
 */
function PantallaDentro({ clave, children }: { clave: string; children: ReactNode }) {
  return (
    <ViewTransition
      key={clave}
      name="carteles-interior"
      enter={TIPOS_PANTALLA}
      exit={TIPOS_PANTALLA}
      share={TIPOS_PANTALLA}
      default="none"
    >
      {children}
    </ViewTransition>
  );
}
