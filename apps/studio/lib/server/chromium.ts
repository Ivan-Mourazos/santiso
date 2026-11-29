import "server-only";
import { chromium, type Browser } from "playwright";

declare global {
  // Un Chromium por proceso, reutilizado entre exportaciones.
  var santisoNavegador: Promise<Browser> | undefined;
}

export function navegador(): Promise<Browser> {
  globalThis.santisoNavegador ??= chromium
    .launch()
    .then((browser) => {
      browser.once("disconnected", () => {
        globalThis.santisoNavegador = undefined;
      });
      return browser;
    })
    .catch((error: unknown) => {
      globalThis.santisoNavegador = undefined;
      throw error;
    });
  return globalThis.santisoNavegador;
}
