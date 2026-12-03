import type { NextConfig } from "next";

/**
 * CSP en ensayo (`Report-Only`): el navegador avisa en la consola de lo que bloquearía, pero no
 * bloquea nada. Es la política «sin nonces» de la guía de Next: Next mete scripts en línea, los
 * componentes usan `style={…}` y styled-jsx, y en desarrollo React necesita `eval`. Antes de
 * hacerla obligatoria hay que comprobar el panel, /render y el PNG de los carteles.
 */
const CSP_ENSAYO = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-src 'none'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  // NOTA: React Compiler queda DESACTIVADO de momento — rompe styled-jsx
  // (hydration mismatch: el cliente pierde las clases scoped). Se reactivará
  // tras migrar el admin a CSS global (sin styled-jsx) en el sistema de diseño.
  // Los paquetes internos exportan TypeScript sin compilar (`exports` → `src/*.ts`).
  // El indicador de Next tapaba el menú lateral; los errores se siguen mostrando.
  devIndicators: false,
  // Sin «X-Powered-By: Next.js»: no hace falta anunciar con qué está hecho.
  poweredByHeader: false,
  // Cabeceras de protección en todo: páginas, /api, /media y /render. Nada de esto se usa
  // dentro de un marco (DENY) y la subida de fotos va por `<input type="file">`, que no
  // necesita la cámara: Permissions-Policy solo cierra cámara, micrófono y ubicación.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          { key: "Content-Security-Policy-Report-Only", value: CSP_ENSAYO },
        ],
      },
    ];
  },
  transpilePackages: ["@santiso/actas", "@santiso/db", "@santiso/domain"],
  experimental: {
    // El navegador ya no comprime: manda la imagen original (hasta 15 MB, ver
    // `leerImagenDeFormulario`). El límite cuenta la sobrecarga de multipart, de ahí el margen.
    // El motivo del 1 MB por defecto (recursos y DoS) no aplica: escuchamos solo en 127.0.0.1.
    serverActions: { bodySizeLimit: "16mb" },
    // Con `proxy.ts` Next guarda en memoria el cuerpo de cada petición y por defecto lo corta
    // a los 10 MB: una imagen original o un acta en varias capturas pasan de ahí.
    proxyClientMaxBodySize: "64mb",
  },
  // Pantallas retiradas el 15/11/2026: un icono instalado o un enlace guardado no da «no
  // encontrado». La vieja «Jornada» va a la portada; las de meter actas y jornadas a mano, a
  // Federación, donde ahora se vuelve a traer todo. Temporales: el navegador no las memoriza.
  async redirects() {
    return [
      { source: "/admin/jornada", destination: "/admin/inicio", permanent: false },
      {
        source: "/admin/jugadores",
        has: [{ type: "query", key: "categoria", value: "Veteranos" }],
        destination: "/admin/veteranos",
        permanent: false,
      },
      ...["importar", "actas", "importar-jornada"].map((vieja) => ({
        source: `/admin/${vieja}`,
        destination: "/admin/federacion",
        permanent: false,
      })),
    ];
  },
};

export default nextConfig;
