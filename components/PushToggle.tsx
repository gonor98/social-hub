"use client";

// "Avisarme en este dispositivo": pide permiso, se suscribe a los avisos push
// (Web Push / VAPID) y guarda la suscripción en el servidor. Se puede apagar.
// Solo lo ven quienes aprueban (owner y aprobador); a los demás no les pinta nada.
// Si el navegador no puede, dice en una línea qué hacer.

import { useCallback, useEffect, useState } from "react";

type Estado =
  | "cargando"
  | "oculto"
  | "no-soportado"
  | "instalar-ios"
  | "no-configurado"
  | "bloqueado"
  | "apagado"
  | "activo";

function esIphone(): boolean {
  const ua = navigator.userAgent;
  return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function instalada(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true || window.matchMedia("(display-mode: standalone)").matches;
}

function llaveABytes(base64url: string): Uint8Array {
  const b64 = base64url.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function registro(): Promise<ServiceWorkerRegistration> {
  const existente = await navigator.serviceWorker.getRegistration("/");
  if (!existente) await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  return navigator.serviceWorker.ready;
}

const MENSAJES: Partial<Record<Estado, string>> = {
  "no-soportado": "Este navegador no admite avisos. Prueba con Chrome, Edge, Firefox o Safari actualizado.",
  "instalar-ios": "En iPhone primero instala la app: Compartir > Agregar a pantalla de inicio, y actívalos desde ahí.",
  "no-configurado": "No configurado: faltan las llaves de avisos (VAPID). Mira /configuracion.",
  bloqueado: "Los avisos están bloqueados en este navegador. Permítelos en los ajustes del sitio y vuelve a intentar.",
};

export default function PushToggle() {
  const [estado, setEstado] = useState<Estado>("cargando");
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");

  const revisar = useCallback(async () => {
    try {
      if (esIphone() && !instalada()) return setEstado("instalar-ios");
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        return setEstado("no-soportado");
      }
      const res = await fetch("/api/push/subscription", { cache: "no-store" });
      if (res.status === 401 || res.status === 403) return setEstado("oculto");
      const data = (await res.json()) as { configured?: boolean };
      if (!res.ok) return setEstado("oculto");
      if (!data.configured) return setEstado("no-configurado");
      if (Notification.permission === "denied") return setEstado("bloqueado");
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      setEstado(sub && Notification.permission === "granted" ? "activo" : "apagado");
    } catch {
      setEstado("oculto");
    }
  }, []);

  useEffect(() => {
    void revisar();
  }, [revisar]);

  async function activar() {
    setOcupado(true);
    setError("");
    try {
      const res = await fetch("/api/push/subscription", { cache: "no-store" });
      const info = (await res.json()) as { publicKey?: string | null; error?: string };
      if (!res.ok || !info.publicKey) throw new Error(info.error ?? "No se pudo leer la configuración.");
      const permiso = await Notification.requestPermission();
      if (permiso !== "granted") {
        setEstado(permiso === "denied" ? "bloqueado" : "apagado");
        return;
      }
      const reg = await registro();
      // Una suscripción vieja con otra llave impediría crear la nueva.
      const vieja = await reg.pushManager.getSubscription();
      if (vieja) await vieja.unsubscribe();
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: llaveABytes(info.publicKey) as BufferSource,
      });
      const saved = await fetch("/api/push/subscription", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sub.toJSON()),
      });
      if (!saved.ok) {
        await sub.unsubscribe();
        const data = (await saved.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? `Error ${saved.status}`);
      }
      setEstado("activo");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudieron activar los avisos.");
    } finally {
      setOcupado(false);
    }
  }

  async function desactivar() {
    setOcupado(true);
    setError("");
    try {
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      if (sub) {
        const res = await fetch("/api/push/subscription", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        });
        if (!res.ok) throw new Error(`Error ${res.status}`);
        await sub.unsubscribe();
      }
      setEstado("apagado");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudieron apagar los avisos.");
    } finally {
      setOcupado(false);
    }
  }

  if (estado === "cargando" || estado === "oculto") return null;
  const mensaje = MENSAJES[estado];

  return (
    <section className="mt-4 rounded-lg border border-stone-300 bg-white p-3 text-sm" aria-label="Avisos en el celular">
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-0 flex-1 text-stone-700">
          <span className="font-semibold">Avisarme en este dispositivo.</span>{" "}
          {estado === "activo"
            ? "Te avisamos cuando haya borradores esperando tu visto bueno."
            : mensaje ?? "Recibe un aviso cuando haya borradores nuevos por aprobar."}
        </p>
        {estado === "apagado" && (
          <button
            type="button"
            disabled={ocupado}
            onClick={() => void activar()}
            className="rounded-md bg-stone-900 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
          >
            {ocupado ? "Activando…" : "Activar avisos"}
          </button>
        )}
        {estado === "activo" && (
          <button
            type="button"
            disabled={ocupado}
            onClick={() => void desactivar()}
            className="rounded-md border border-stone-900 px-3 py-1.5 text-xs font-medium disabled:opacity-50"
          >
            {ocupado ? "Apagando…" : "Apagar avisos"}
          </button>
        )}
      </div>
      {error && <p className="mt-2 text-xs text-red-800">{error}</p>}
    </section>
  );
}
