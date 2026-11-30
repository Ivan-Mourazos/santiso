import type { Metadata, Viewport } from "next";
import "./globals.css";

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
        <script
          dangerouslySetInnerHTML={{
            __html: `try {
          const tema = localStorage.getItem("studio-tema");
          if (tema === "claro" || tema === "oscuro") document.documentElement.dataset.tema = tema;
        } catch {}`,
          }}
        />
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
