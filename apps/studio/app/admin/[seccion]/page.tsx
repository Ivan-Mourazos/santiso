import { ViewTransition } from "react";
import { notFound, redirect } from "next/navigation";
import { esSeccion, SECCIONES } from "@/lib/navigation/contexto";
import { StudioSection } from "@/components/studio/StudioSection";

const TIPOS_SECCION = {
  "nav-forward": "nav-forward",
  "nav-back": "nav-back",
  "nav-tab": "nav-tab",
  default: "none",
} as const;

export default async function SectionPage({ params, searchParams }: { params: Promise<{ seccion: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { seccion } = await params;
  if (seccion === "estadisticas") {
    const query = await searchParams;
    redirect(query.categoria === "Veteranos" ? "/admin/veteranos?categoria=Veteranos" : "/admin/jugadores");
  }
  if (!esSeccion(seccion)) notFound();
  // En la misma ruta dinámica `/admin/[seccion]`, `key` + `name` + `share` emparejan de verdad
  // la sección saliente y la entrante. Sin tipo (recargar, datos que llegan) no se anima nada.
  return (
    <ViewTransition
      key={seccion}
      name="studio-seccion"
      enter={TIPOS_SECCION}
      exit={TIPOS_SECCION}
      share={TIPOS_SECCION}
      default="none"
    >
      <StudioSection section={seccion} />
    </ViewTransition>
  );
}

export const dynamicParams = false;
export function generateStaticParams() {
  return SECCIONES.map((item) => ({ seccion: item.id }));
}
