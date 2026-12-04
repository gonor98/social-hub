"use client";

import { useEffect, useState } from "react";

/** Solo rutas internas ("/cola"); nunca "//otro-sitio" ni URLs completas. */
function safeNext(value: unknown): string {
  if (typeof value !== "string") return "/";
  return value.startsWith("/") && !value.startsWith("//") && !value.startsWith("/\\") ? value : "/";
}

export default function CorreoLogin() {
  const [token, setToken] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    // (En desarrollo React corre esto dos veces: la segunda ya no hay hash.)
    if (window.location.hash) {
      const t = new URLSearchParams(window.location.hash.replace(/^#/, "")).get("token");
      setToken(t && /^[A-Za-z0-9_-]{43}$/.test(t) ? t : null);
      // Quita el token de la barra de direcciones y del historial.
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
    setReady(true);
  }, []);

  async function enter() {
    if (!token) return;
    setError("");
    setSending(true);
    try {
      const next = new URLSearchParams(window.location.search).get("next");
      const res = await fetch("/api/auth/email/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, next }),
      });
      const data = (await res.json().catch(() => ({}))) as { next?: string; error?: string };
      if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
      setToken(null);
      window.location.href = safeNext(data.next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo entrar con este enlace.");
      setToken(null);
    } finally {
      setSending(false);
    }
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm rounded-2xl border border-stone-200 bg-white p-6 text-center shadow-sm">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-900 text-lg font-bold text-brand-50">
          SH
        </div>
        <h1 className="mt-4 text-xl font-bold tracking-tight text-brand-900">Entrar a Social Hub</h1>
        {!ready ? (
          <p className="mt-2 text-sm text-stone-600">Revisando tu enlace…</p>
        ) : token ? (
          <>
            <p className="mt-2 text-sm text-stone-600">
              Toca el botón para entrar. El enlace sirve una sola vez.
            </p>
            <button
              type="button"
              onClick={() => void enter()}
              disabled={sending}
              className="mt-5 h-12 w-full rounded-xl bg-brand-900 px-4 text-[15px] font-medium text-white transition hover:bg-stone-800 disabled:opacity-50"
            >
              {sending ? "Entrando…" : "Entrar"}
            </button>
          </>
        ) : (
          <>
            <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
              {error || "Este enlace no es válido, ya se usó o ya venció."}
            </p>
            <a
              href="/login"
              className="mt-5 inline-flex h-11 items-center justify-center rounded-xl border border-stone-300 px-4 text-sm font-medium text-stone-800 no-underline hover:bg-stone-50"
            >
              Pedir otro enlace
            </a>
          </>
        )}
      </div>
    </main>
  );
}
