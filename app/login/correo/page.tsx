// /login/correo#token=… — a donde lleva el enlace del correo.
// El token viene en el fragmento (#): no llega al servidor ni a los logs.
// La persona toca "Entrar" y ahí se gasta el token (POST); así los
// antivirus de correo que abren enlaces no lo usan antes que ella.

import type { Metadata } from "next";
import CorreoLogin from "./CorreoLogin";

export const metadata: Metadata = {
  title: "Entrar con tu enlace — Social Hub",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

export default function CorreoPage() {
  return <CorreoLogin />;
}
