import type { Metadata, Viewport } from "next";
import "./globals.css";

// Se ejecuta antes de hidratar. La barra del navegador sigue también los cambios del sistema.
const iniciarTema = `(() => {
  const raiz = document.documentElement;
  let meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "theme-color";
    document.head.appendChild(meta);
  }
  const sistema = matchMedia("(prefers-color-scheme: dark)");
  function actualizarBarra() {
    const oscuro = raiz.dataset.tema === "oscuro" || (!raiz.dataset.tema && sistema.matches);
    meta.content = oscuro ? "#000000" : "#f4f4f5";
  }
  function leerPreferencia() {
    try {
      const valor = localStorage.getItem("santiso-tema");
      if (valor === "claro" || valor === "oscuro") raiz.dataset.tema = valor;
      else delete raiz.dataset.tema;
    } catch {}
    actualizarBarra();
  }
  leerPreferencia();
  sistema.addEventListener("change", actualizarBarra);
  new MutationObserver(actualizarBarra).observe(raiz, { attributes: true, attributeFilter: ["data-tema"] });
  window.addEventListener("storage", (e) => {
    if (e.key === "santiso-tema" || e.key === null) leerPreferencia();
  });
})();`;

export const metadata: Metadata = {
  title: "Panel UD Santiso",
  description: "Herramienta interna de gestión: carteles, actas y base de datos.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: iniciarTema }} />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content="UD Santiso" />
        {/* Sin `black-translucent`: con él la app se pinta bajo la barra de la hora y, desde
            iOS 26, el sistema difumina esa franja (la cabecera salía borrosa). El iPhone lee
            esto al añadir el icono: los ya instalados hay que volver a añadirlos. */}
      </head>
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
