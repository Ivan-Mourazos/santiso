"use server";

import type { CampoDto } from "@/lib/dto";
import { capturar, fallo, type Resultado } from "@/lib/resultado";
import { listarCampos } from "@/lib/server/consultas/campos";
import { escribirCampo } from "@/lib/server/campos";
import { obtenerDb } from "@/lib/server/db";

export async function cargarCampos(): Promise<Resultado<CampoDto[]>> {
  return capturar("No se pudieron cargar los campos.", listarCampos);
}

export async function asegurarCampo(
  nombre: string,
  poblacion: string | null,
): Promise<Resultado<CampoDto>> {
  if (!nombre.trim())
    return fallo("El nombre del campo es obligatorio.", { nombre: "Obligatorio" });
  return capturar("No se pudo guardar el campo.", async () => {
    const { db } = await obtenerDb();
    return escribirCampo(db, nombre, poblacion);
  });
}
