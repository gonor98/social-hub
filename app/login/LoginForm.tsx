"use client";

// Pantalla de entrada (móvil primero). Google en un clic, Apple si está
// configurado, enlace por correo y la contraseña de respaldo escondida.
// Aquí no se guarda nada: cada botón manda a /api/auth/* y el servidor
// decide si el correo está en la lista.

import { useState } from "react";
import type { LoginMethods } from "@/lib/session";

const ERRORS: Record<string, string> = {
  sin_acceso:
    "Ese correo no tiene acceso a Social Hub. Si debería tenerlo, pídele a Gonzalo o a Nat que lo agreguen.",
  cancelado: "Cancelaste el inicio de sesión. Puedes intentarlo otra vez.",
  estado_invalido: "El inicio de sesión expiró o no coincide. Vuelve a intentarlo desde aquí.",
  token_invalido: "No pudimos verificar tu cuenta con el proveedor. Vuelve a intentarlo.",
  correo_no_verificado: "Tu correo no está verificado con el proveedor. Verifícalo y vuelve a intentar.",
  sin_correo: "El proveedor no nos compartió tu correo, así que no podemos saber si tienes acceso.",
  proveedor: "El proveedor respondió con un error. Intenta de nuevo en un momento.",
  sin_codigo: "El proveedor no regresó el código de acceso. Vuelve a intentarlo.",
  bd: "La base de datos no está configurada todavía. Avísale a Gonzalo.",
  google_no_configurado: "Entrar con Google no está configurado todavía.",
  apple_no_configurado: "Entrar con Apple no está configurado.",
  error: "Algo salió mal al iniciar sesión. Vuelve a intentarlo.",
};

function GoogleLogo() {
  return (
    <svg aria-hidden="true" viewBox="0 0 48 48" className="h-5 w-5 shrink-0">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

function AppleLogo() {
  return (
    <svg aria-hidden="true" viewBox="0 0 814 1000" className="h-5 w-5 shrink-0">
      <path
        fill="currentColor"
        d="M788.1 340.9c-5.8 4.5-108.2 62.2-108.2 190.5 0 148.4 130.3 200.9 134.2 202.2-.6 3.2-20.7 71.9-68.7 141.9-42.8 61.6-87.5 123.1-155.5 123.1s-85.5-39.5-164-39.5c-76.5 0-103.7 40.8-165.9 40.8s-105.6-57-155.5-127C46.7 790.7 0 663 0 541.8c0-194.4 126.4-297.5 250.8-297.5 66.1 0 121.2 43.4 162.7 43.4 39.5 0 101.1-46 176.3-46 28.5 0 130.9 2.6 198.3 99.2zm-234-181.5c31.1-36.9 53.1-88.1 53.1-139.3 0-7.1-.6-14.3-1.9-20.1-50.6 1.9-110.8 33.7-147.1 75.8-28.5 32.4-55.1 83.6-55.1 135.5 0 7.8 1.3 15.6 1.9 18.1 3.2.6 8.4 1.3 13.6 1.3 45.4 0 102.5-30.4 135.5-71.3z"
      />
    </svg>
  );
}

export default function LoginForm({
  methods,
  next,
  errorCode,
}: {
  methods: LoginMethods;
  next: string;
  errorCode: string | null;
}) {
  const [email, setEmail] = useState("");
  const [emailState, setEmailState] = useState<"idle" | "sending" | "sent">("idle");
  const [emailMessage, setEmailMessage] = useState("");
  const [password, setPassword] = useState("");
  const [passwordSending, setPasswordSending] = useState(false);
  const [error, setError] = useState(errorCode ? ERRORS[errorCode] ?? ERRORS.error : "");

  const nextQuery = next !== "/" ? `?next=${encodeURIComponent(next)}` : "";
  const anyProvider = methods.google || methods.apple;
  const nothing = !methods.google && !methods.apple && !methods.email && !methods.password;

  async function sendLink(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setEmailState("sending");
    try {
      const res = await fetch("/api/auth/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
      setEmailMessage(data.message ?? "Revisa tu correo.");
      setEmailState("sent");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo mandar el enlace.");
      setEmailState("idle");
    }
  }

  async function submitPassword(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setPasswordSending(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
      window.location.href = next;
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo iniciar sesión.");
    } finally {
      setPasswordSending(false);
    }
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-900 text-lg font-bold text-brand-50">
            SH
          </div>
          <h1 className="mt-4 text-2xl font-bold tracking-tight text-brand-900">Entra a Social Hub</h1>
          <p className="mt-1 text-sm text-stone-600">
            Solo el equipo de Gonzalo y Nat. Nada se publica sin aprobación humana.
          </p>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
          {error && (
            <p role="alert" className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
              {error}
            </p>
          )}

          {nothing && (
            <p className="text-sm text-stone-700">
              El acceso todavía no está configurado. Revisa <code>docs/SETUP.md</code> (SESSION_SECRET,
              ALLOWED_EMAILS y Google).
            </p>
          )}

          {anyProvider && (
            <div className="space-y-3">
              {methods.google && (
                <a
                  href={`/api/auth/google${nextQuery}`}
                  className="flex h-12 w-full items-center justify-center gap-3 rounded-xl border border-stone-300 bg-white px-4 text-[15px] font-medium text-stone-800 no-underline shadow-sm transition hover:bg-stone-50 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:ring-offset-2"
                >
                  <GoogleLogo />
                  Continuar con Google
                </a>
              )}
              {methods.apple && (
                <a
                  href={`/api/auth/apple${nextQuery}`}
                  className="flex h-12 w-full items-center justify-center gap-3 rounded-xl bg-black px-4 text-[15px] font-medium text-white no-underline shadow-sm transition hover:bg-stone-800 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:ring-offset-2"
                >
                  <AppleLogo />
                  Continuar con Apple
                </a>
              )}
            </div>
          )}

          {anyProvider && methods.email && (
            <div className="my-5 flex items-center gap-3 text-xs uppercase tracking-wide text-stone-400">
              <span className="h-px flex-1 bg-stone-200" />o<span className="h-px flex-1 bg-stone-200" />
            </div>
          )}

          {methods.email &&
            (emailState === "sent" ? (
              <div className="rounded-xl bg-brand-50 px-4 py-3 text-sm text-brand-900">
                <p className="font-medium">Revisa tu correo</p>
                <p className="mt-1 text-stone-700">{emailMessage}</p>
                <button
                  type="button"
                  onClick={() => {
                    setEmailState("idle");
                    setEmailMessage("");
                  }}
                  className="mt-2 text-sm font-medium text-brand-700 underline"
                >
                  Usar otro correo
                </button>
              </div>
            ) : (
              <form onSubmit={(e) => void sendLink(e)} className="space-y-3">
                <label className="block text-sm font-medium text-stone-700">
                  Tu correo
                  <input
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    placeholder="ejemplo@dominio.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="mt-1 block h-12 w-full rounded-xl border border-stone-300 px-3 text-base text-stone-900 placeholder:text-stone-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
                    required
                  />
                </label>
                <button
                  type="submit"
                  disabled={emailState === "sending" || !email}
                  className="h-12 w-full rounded-xl bg-brand-900 px-4 text-[15px] font-medium text-white transition hover:bg-stone-800 disabled:opacity-50"
                >
                  {emailState === "sending" ? "Mandando…" : "Mandarme un enlace para entrar"}
                </button>
                <p className="text-xs text-stone-500">
                  Te llega un enlace que sirve una sola vez y vence en 15 minutos.
                </p>
              </form>
            ))}

          {methods.password && (
            <details className="group mt-5 border-t border-stone-100 pt-4">
              <summary className="cursor-pointer select-none text-sm text-stone-500 hover:text-stone-800">
                Entrar con contraseña
              </summary>
              <form onSubmit={(e) => void submitPassword(e)} className="mt-3 space-y-3">
                <label className="block text-sm font-medium text-stone-700">
                  Contraseña de respaldo
                  <input
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="mt-1 block h-12 w-full rounded-xl border border-stone-300 px-3 text-base text-stone-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
                    required
                  />
                </label>
                <button
                  type="submit"
                  disabled={passwordSending || !password}
                  className="h-11 w-full rounded-xl border border-stone-300 bg-white px-4 text-sm font-medium text-stone-800 hover:bg-stone-50 disabled:opacity-50"
                >
                  {passwordSending ? "Entrando…" : "Entrar"}
                </button>
              </form>
            </details>
          )}
        </div>

        <p className="mt-6 text-center text-xs text-stone-500">
          ¿Problemas para entrar? Escríbele a Gonzalo. Los agentes nunca inician sesión.
        </p>
      </div>
    </main>
  );
}
