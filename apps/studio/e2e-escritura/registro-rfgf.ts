import { readFileSync } from "node:fs";
import path from "node:path";
import { expect } from "@playwright/test";
import { DIR_ESCRITURA } from "./datos";

interface Peticion {
  orden: number;
  instante: number;
  url: string;
  tipo: "html" | "pdf" | "imagen" | "imprevista";
}

export function peticionesRfgf(): Peticion[] {
  return readFileSync(path.join(DIR_ESCRITURA, "peticiones-rfgf.jsonl"), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((linea) => JSON.parse(linea) as Peticion);
}

// Se comprueba toda la sesión, incluso si una acción capturó el fallo de red.
export default function verificarRed() {
  expect(peticionesRfgf().filter((p) => p.tipo === "imprevista")).toEqual([]);
}
