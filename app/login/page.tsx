// /login — entrar a Social Hub. Muestra solo las formas de entrar que están
// configuradas (Google, Apple, enlace por correo y, escondida, la contraseña
// de respaldo). Lee variables de entorno en el servidor; nunca las manda al
// navegador, solo si cada forma está encendida.

import type { Metadata } from "next";
import { loginMethods, ownerAuthConfigured, safeNextPath } from "@/lib/session";
import LoginForm from "./LoginForm";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Entrar — Social Hub",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

export default function LoginPage({
  searchParams,
}: {
  searchParams: { next?: string | string[]; error?: string | string[] };
}) {
  const methods = ownerAuthConfigured()
    ? loginMethods()
    : { password: false, google: false, apple: false, email: false };
  const next = safeNextPath(Array.isArray(searchParams.next) ? searchParams.next[0] : searchParams.next);
  const rawError = Array.isArray(searchParams.error) ? searchParams.error[0] : searchParams.error;
  const error = typeof rawError === "string" && /^[a-z_]{1,40}$/.test(rawError) ? rawError : null;
  return <LoginForm methods={methods} next={next} errorCode={error} />;
}
