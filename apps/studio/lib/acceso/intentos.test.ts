import { describe, expect, it } from "vitest";
import { ESPERA_MS, MAX_FALLOS, MAX_POR_MINUTO, crearFreno } from "./intentos";

describe("reservas de intentos", () => {
  it("reserva antes de comprobar y mantiene los intentos posteriores al acierto", () => {
    const freno = crearFreno();
    const primera = freno.reservar("mou", 1000);
    for (let i = 1; i < MAX_FALLOS; i++) expect(freno.reservar("mou", 1000).espera).toBe(0);
    expect(freno.reservar("mou", 1000).espera).toBe(ESPERA_MS);
    primera.acierto?.();
    expect(freno.reservar("mou", 1000).espera).toBe(0);
    expect(freno.reservar("mou", 1000).espera).toBe(ESPERA_MS);
    expect(freno.reservar("dani", 1000).espera).toBe(0);
    expect(freno.reservar("mou", 1000 + ESPERA_MS).espera).toBe(0);
  });

  it("el tope global cuenta también los aciertos y caduca en un minuto", () => {
    const freno = crearFreno();
    for (let i = 0; i < MAX_POR_MINUTO; i++) freno.reservar(String(i), 1000).acierto?.();
    expect(freno.reservar("otro", 2000).espera).toBe(59_000);
    expect(freno.reservar("otro", 61_000).espera).toBe(0);
  });
});
