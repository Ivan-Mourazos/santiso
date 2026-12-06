import { defineConfig, devices } from "@playwright/test";

const URL_BASE = process.env.STUDIO_E2E_URL ?? "http://127.0.0.1:3000";

export default defineConfig({
  testDir: "./e2e",
  // Una sola BD SQLite local compartida: sin paralelismo entre pruebas.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: "list",
  use: { baseURL: URL_BASE, trace: "retain-on-failure" },
  projects: [
    {
      name: "chromium",
      testIgnore: "**/movil*.spec.ts",
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "movil",
      testMatch: "**/movil*.spec.ts",
      // El WebKit de Playwright en Windows (no el Safari real) tira a veces la página sin
      // error («Target page… has been closed» o una ficha que se queda cargando). 06/12/2026:
      // ~1 de cada 6 en Directo y ~1 de cada 8 fuera de las pruebas; igual sin animaciones, sin
      // anclaje CSS y sin cambiar el tamaño. Reintentos solo aquí: lo que pase al repetir sale
      // como «flaky» en el informe, no se esconde.
      retries: 2,
      use: {
        ...devices["iPhone 13"],
        browserName: "webkit",
        viewport: { width: 390, height: 844 },
      },
    },
    {
      // El míster entra desde Android: mismas pruebas móviles en Chrome.
      name: "android",
      testMatch: "**/movil*.spec.ts",
      use: { ...devices["Pixel 7"] },
    },
  ],
  webServer: {
    // La app compilada, como la usa el móvil: en desarrollo, la primera compilación de cada ruta
    // recarga la página a mitad de prueba y se pierde lo que se estaba haciendo.
    command: `pnpm exec next build --webpack && pnpm exec next start -H 127.0.0.1 -p ${new URL(URL_BASE).port || "3000"}`,
    url: `${URL_BASE}/api/estado`,
    reuseExistingServer: false,
    timeout: 300_000,
  },
});
