"use client";

import Link from "next/link";
import { useStudio } from "@/components/studio/StudioContext";
import { IconoMenu } from "@/components/studio/TarjetasMenu";
import type { Seccion } from "@/lib/navigation/contexto";
import { MENU } from "@/lib/navigation/menu";
import styles from "./CatalogoCarteles.module.css";

interface Entrada {
  titulo: string;
  para: string;
  href: string;
  icono: string;
  /** Solo del administrador (los técnicos no hacen carteles salvo convocatoria y once). */
  admin?: boolean;
  /** Solo del Senior: Veteranos no convoca ni alinea, así que desde Veteranos no sale. */
  soloSenior?: boolean;
}

/**
 * Convocatoria y once tienen su cartel en su propia pantalla, que es donde se hacen. Esas
 * pantallas son siempre del Senior: el rótulo lo dice para no abrir el Senior por sorpresa.
 */
const EN_SU_PANTALLA: readonly Seccion[] = ["convocatoria", "alineacion"];

/**
 * Los grupos y nombres salen de la hoja «Carteles» de la barra (`MENU`), para que el catálogo
 * y la hoja digan lo mismo y en el mismo orden. Antes del partido suma convocatoria y once.
 */
const GRUPOS: { titulo: string; entradas: Entrada[] }[] = (() => {
  const todas = MENU.flatMap((pestana) => (pestana.grupos ?? []).flatMap((g) => g.entradas));
  const conPantalla = EN_SU_PANTALLA.flatMap((seccion) => {
    const e = todas.find((x) => x.seccion === seccion && !x.extra);
    return e
      ? [
          {
            titulo: `${e.label} · Senior`,
            para: e.detalle ?? "",
            href: `/admin/${seccion}`,
            icono: e.icono,
            soloSenior: true,
          },
        ]
      : [];
  });
  const carteles = MENU.find((pestana) => pestana.id === "carteles")?.grupos ?? [];
  return carteles.map((grupo) => {
    const entradas: Entrada[] = grupo.entradas.map((e) => {
      const consulta = new URLSearchParams(e.extra ?? {}).toString();
      return {
        titulo: e.label,
        para: e.detalle ?? "",
        icono: e.icono,
        href: `/admin/${e.seccion}${consulta ? `?${consulta}` : ""}`,
        admin: e.admin,
      };
    });
    return {
      titulo: grupo.titulo,
      entradas: grupo.titulo === "Antes del partido" ? [...entradas, ...conPantalla] : entradas,
    };
  });
})();

/** Carteles sin plantilla elegida: el catálogo por grupos, una fila por cartel. */
export default function CatalogoCarteles() {
  const { acceso, params } = useStudio();
  const tecnico = acceso?.rol === "tecnico";
  // La categoría elegida viaja con el enlace, como en el resto del panel.
  const categoria = params.get("categoria");
  const veteranos = categoria === "Veteranos";
  const conCategoria = (href: string) =>
    categoria && href.startsWith("/admin/carteles?") ? `${href}${href.includes("?") ? "&" : "?"}categoria=${encodeURIComponent(categoria)}` : href;
  return (
    <div className={styles.catalogo}>
      {GRUPOS.map((grupo) => {
        const entradas = grupo.entradas.filter(
          (e) => !(tecnico && e.admin) && !(veteranos && e.soloSenior),
        );
        if (entradas.length === 0) return null;
        // Sin espacios: `aria-labelledby` los toma como separadores de varios ids.
        const id = `carteles-${grupo.titulo.replace(/\s+/g, "-")}`;
        return (
          <section key={grupo.titulo} aria-labelledby={id}>
            <h2 id={id} className={styles.grupo}>
              {grupo.titulo}
            </h2>
            <div className={styles.lista}>
              {entradas.map((e) => (
                <Link
                  key={e.href}
                  className={styles.fila}
                  href={conCategoria(e.href)}
                  transitionTypes={["nav-forward"]}
                >
                  <IconoMenu trazo={e.icono} />
                  <span className={styles.texto}>
                    <strong>{e.titulo}</strong>
                    <span>{e.para}</span>
                  </span>
                  <span className={styles.flecha} aria-hidden="true">
                    ›
                  </span>
                </Link>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
