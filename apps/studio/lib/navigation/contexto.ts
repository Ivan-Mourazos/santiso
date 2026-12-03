export const SECCIONES = [
  { id: "inicio", label: "Inicio" },
  { id: "partidos", label: "Partidos" },
  { id: "calendario", label: "Amistosos y torneos" },
  { id: "clasificacion", label: "Clasificación" },
  { id: "estadisticas", label: "Estadísticas", oculta: true },
  { id: "veteranos", label: "Plantilla de Veteranos", oculta: true },
  { id: "liga", label: "Goleadores" },
  { id: "federacion", label: "Federación", admin: true },
  { id: "escudos", label: "Escudos", admin: true },
  { id: "archivo", label: "Archivo de temporadas" },
  // Fichas: se abren tocando un equipo o un jugador, no desde el menú.
  { id: "equipo", label: "Ficha de equipo", oculta: true },
  { id: "jugador", label: "Ficha de jugador", oculta: true },
  { id: "jugadores", label: "Plantilla" },
  { id: "tecnicos", label: "Técnicos" },
  { id: "directiva", label: "Directiva", admin: true },
  { id: "adestramentos", label: "Adestramentos" },
  { id: "multas", label: "Multas" },
  { id: "convocatoria", label: "Convocatoria" },
  { id: "alineacion", label: "Once inicial" },
  // Libreta del delegado durante el partido; se abre desde la ficha del partido.
  { id: "directo", label: "Directo", oculta: true },
  // Los carteles los lleva el delegado: el técnico no los ve en el menú ni puede abrirlos.
  { id: "carteles", label: "Carteles", admin: true },
  // Siguen teniendo dirección propia (enlaces desde Jornada, lote, calendario PDF), pero se
  // entra por «Importar»: no salen en el menú.
  // La mesa del partido vive ahora en Liga → Partidos; la dirección sigue para enlaces viejos.
  { id: "equipos", label: "Equipos", admin: true },
  { id: "patrocinadores", label: "Patrocinadores y logos", admin: true },
  { id: "temporadas", label: "Temporadas", admin: true },
  { id: "ajustes-graficos", label: "Ajustes gráficos", admin: true },
  { id: "usuarios", label: "Usuarios", admin: true },
  // Solo existe con el acceso por contraseña encendido.
  { id: "cuenta", label: "Mi cuenta", conSesion: true },
] as const;
export type Seccion = (typeof SECCIONES)[number]["id"];
/** Las secciones que salen en el menú. */
export const SECCIONES_MENU = SECCIONES.filter((seccion) => !("oculta" in seccion));
/** Quién está usando el panel; `null` con el acceso por contraseña apagado. */
export type AccesoPanel = { nombre: string; rol: "admin" | "tecnico" } | null;
/** Si esa sección es solo del administrador y quien mira no lo es. */
export function reservada(id: Seccion, acceso: AccesoPanel): boolean {
  const seccion = SECCIONES.find((item) => item.id === id);
  return !!seccion && "admin" in seccion && acceso?.rol === "tecnico";
}
/** Las secciones del menú para quien mira. */
export function seccionesDelMenu(acceso: AccesoPanel) {
  return SECCIONES_MENU.filter(
    (seccion) => !reservada(seccion.id, acceso) && (acceso !== null || !("conSesion" in seccion)),
  );
}
export function esSeccion(value: string): value is Seccion {
  return SECCIONES.some((section) => section.id === value);
}
export function categoriaDe(params: URLSearchParams): "Senior" | "Veteranos" {
  return params.get("categoria") === "Veteranos" ? "Veteranos" : "Senior";
}
export function cambiarParametros(
  params: URLSearchParams,
  patch: Record<string, string | null>,
): URLSearchParams {
  const next = new URLSearchParams(params);
  if (patch.categoria && patch.categoria !== categoriaDe(params)) {
    next.delete("competicion");
    next.delete("jornada");
    next.delete("j");
    next.delete("partido");
  }
  if (patch.temporada !== undefined && patch.temporada !== params.get("temporada")) {
    next.delete("competicion");
    next.delete("jornada");
    next.delete("j");
    next.delete("partido");
  }
  if (patch.competicion !== undefined && patch.competicion !== params.get("competicion")) {
    next.delete("jornada");
    next.delete("j");
    next.delete("partido");
  }
  for (const [key, value] of Object.entries(patch)) {
    if (value) next.set(key, value);
    else next.delete(key);
  }
  return next;
}
const SIN_CATEGORIA: ReadonlySet<Seccion> = new Set([
  "inicio",
  "convocatoria",
  "alineacion",
  "adestramentos",
  "multas",
  "jugadores",
  "tecnicos",
  "directiva",
]);
const SIN_TEMPORADA: ReadonlySet<Seccion> = new Set([
  "inicio",
  "convocatoria",
  "alineacion",
  "adestramentos",
  "multas",
]);
export function rutaSeccion(section: Seccion, params: URLSearchParams): string {
  const contexto = SIN_CATEGORIA.has(section)
    ? cambiarParametros(params, {
        categoria: null,
        competicion: null,
        jornada: null,
        j: null,
        partido: null,
        ...(SIN_TEMPORADA.has(section) ? { temporada: null } : {}),
      })
    : params;
  const query = contexto.toString();
  return `/admin/${section}${query ? `?${query}` : ""}`;
}
