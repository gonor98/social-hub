import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Social Hub — Centro de mando de redes sociales",
  description:
    "Publica, programa, analiza y repurpone contenido de todas tus marcas en un solo lugar. Gratis y tuyo.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="es">
      <body>{children}</body>
    </html>
  );
}
