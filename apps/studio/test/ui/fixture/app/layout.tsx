import type { ReactNode } from "react";
import { geist, geistMono } from "../../../../styles/fonts";
import theme from "../../../../styles/tokens.module.css";
import "../../../../app/globals.css";
import "./fixture.css";
export const metadata = { title: "Santiso Studio · Componentes" };
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="es">
      <body className={`${geistMono.variable} ${geist.variable} ${theme.theme}`}>{children}</body>
    </html>
  );
}
