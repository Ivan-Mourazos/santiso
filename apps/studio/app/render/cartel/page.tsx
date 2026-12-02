"use client";
import { useEffect, useState } from "react";
import { Cartel } from "@/components/cartel2/Cartel";
import { urlFoto, type PeticionCartel } from "@/lib/cartel2/modelo";

declare global {
  interface Window {
    __pintarCartel?: (peticion: PeticionCartel, nonce?: string) => void;
  }
}

function recursosCriticos(peticion: PeticionCartel) {
  const recursos = new Map<string, string>();
  const { datos } = peticion;
  function escudo(url?: string | null) {
    if (url) recursos.set(url, "escudo propio");
  }
  if ("escudoClub" in datos) escudo(datos.escudoClub);
  if ("club" in datos) escudo(datos.club.escudo);
  const partidos = "partidos" in datos ? datos.partidos : "visitante" in datos ? [datos] : [];
  for (const { local, visitante } of partidos) {
    if (local.propio) escudo(local.escudo);
    if (visitante.propio) escudo(visitante.escudo);
  }
  if ("filas" in datos) for (const fila of datos.filas) if (fila.propio) escudo(fila.escudo);
  const fotos =
    peticion.plantilla === "fichaxe"
      ? [peticion.datos.foto?.url]
      : peticion.plantilla === "loteria"
        ? [peticion.datos.baul?.foto, peticion.datos.decimoFoto]
        : [];
  for (const foto of fotos) if (foto) recursos.set(urlFoto(foto), "foto principal");
  return recursos;
}

export default function PaginaRenderCartel() {
  const [turno, setTurno] = useState<{ peticion: PeticionCartel; nonce: string } | null>(null);
  const [listo, setListo] = useState<{ nonce: string; fallos: string } | null>(null);
  useEffect(() => {
    window.__pintarCartel = (peticion, nonce = crypto.randomUUID()) => {
      setListo(null);
      setTurno({ peticion, nonce });
    };
    return () => {
      delete window.__pintarCartel;
    };
  }, []);
  useEffect(() => {
    if (!turno) return;
    let vigente = true;
    void (async () => {
      await document.fonts.ready;
      const criticos = recursosCriticos(turno.peticion);
      const fallos = new Set<string>();
      await Promise.all(
        [...document.images].map(async (img) => {
          try {
            await img.decode();
          } catch {
            const recurso = criticos.get(img.getAttribute("src") ?? "");
            if (recurso) fallos.add(recurso);
          }
        }),
      );
      while (vigente && document.querySelector("[data-escudo-analizando]"))
        await new Promise((seguir) => requestAnimationFrame(seguir));
      if (vigente) setListo({ nonce: turno.nonce, fallos: [...fallos].join(", ") });
    })();
    return () => {
      vigente = false;
    };
  }, [turno]);
  if (!turno) return null;
  return (
    <div
      data-listo={listo?.nonce}
      data-fallos={listo?.fallos || undefined}
      style={{ display: "inline-block" }}
    >
      <style>{"nextjs-portal{display:none!important}"}</style>
      <Cartel key={turno.nonce} peticion={turno.peticion} />
    </div>
  );
}
