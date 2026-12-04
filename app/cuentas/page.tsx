"use client";

// Cuentas: por marca, una tarjeta por red con su estado y un botón de un clic
// (Conectar / Reconectar) que abre el inicio de sesión OFICIAL de la red.
// El inicio de sesión lo hace Gonzalo o Nat; los tokens se guardan cifrados y
// nunca se muestran. Si la red no está configurada, el botón lleva a
// /configuracion con el paso exacto.

import { useEffect, useState } from "react";
import Nav from "../../components/Nav";
import BrandPicker from "../../components/BrandPicker";
import EmptyState from "../../components/EmptyState";
import type { Brand, Platform, SocialAccount } from "../../lib/types";
import { PLATFORMS } from "../../lib/types";
import type { SetupStatus } from "../../lib/setup-status";

const SOON_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

type AccountState = "connected" | "expiring" | "expired" | "error" | "disconnected";

const ACCOUNT_STATE: Record<AccountState, { label: string; className: string }> = {
  connected: { label: "Conectada", className: "bg-emerald-100 text-emerald-900" },
  expiring: { label: "Vence pronto", className: "bg-amber-100 text-amber-900" },
  expired: { label: "Vencida", className: "bg-red-100 text-red-900" },
  error: { label: "Error", className: "bg-red-100 text-red-900" },
  disconnected: { label: "Desconectada", className: "bg-stone-200 text-stone-800" },
};

const NETWORK_NOTE: Partial<Record<Platform, string>> = {
  instagram: "Cuenta profesional ligada a una página de Facebook.",
  facebook: "Páginas de Facebook que administras.",
  tiktok: "Publicación por la API oficial de TikTok.",
  youtube: "Los videos se suben en privado; tú los publicas.",
  linkedin: "Perfil o página de empresa.",
  x: "API de pago: apagada por la regla $0.",
};

function accountState(a: SocialAccount, now: number): AccountState {
  if (a.status === "error") return "error";
  if (a.status === "disconnected") return "disconnected";
  const expires = a.token_expires_at ? new Date(a.token_expires_at).getTime() : null;
  if (a.status === "expired" || (expires !== null && expires <= now)) return "expired";
  if (expires !== null && expires - now < SOON_DAYS * DAY_MS) return "expiring";
  return "connected";
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
  return data;
}

function platformLabel(id: string): string {
  return PLATFORMS.find((p) => p.id === id)?.label ?? id;
}

export default function CuentasPage() {
  const [brands, setBrands] = useState<Brand[]>([]);
  const [brandId, setBrandId] = useState("");
  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [networks, setNetworks] = useState<SetupStatus["networks"] | null>(null);
  const [loading, setLoading] = useState(false);
  const [dbError, setDbError] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    // Resultado del regreso de OAuth: /cuentas?brand=...&connected=... o &error=...
    const params = new URLSearchParams(window.location.search);
    const wanted = params.get("brand");
    const connected = params.get("connected");
    const oauthError = params.get("error");
    if (connected) setNotice({ kind: "ok", text: `Listo: ${platformLabel(connected)} quedó conectada.` });
    else if (oauthError) setNotice({ kind: "error", text: oauthError });
    if (connected || oauthError || wanted) window.history.replaceState(null, "", "/cuentas");

    getJson<{ brands: Brand[] }>("/api/brands")
      .then((d) => {
        setBrands(d.brands);
        const initial = d.brands.find((b) => b.id === wanted) ?? d.brands[0];
        if (initial) setBrandId(initial.id);
      })
      .catch((e: unknown) => {
        const msg = e instanceof Error ? e.message : "Error al cargar marcas.";
        if (msg.includes("Base de datos no configurada")) setDbError(true);
        else setError(msg);
      });

    getJson<SetupStatus>("/api/setup/status?parte=redes")
      .then((d) => setNetworks(d.networks))
      .catch(() => setNetworks(null)); // sin estado: los botones intentan conectar igual
  }, []);

  useEffect(() => {
    if (!brandId) return;
    setLoading(true);
    setError("");
    getJson<{ accounts: SocialAccount[] }>(`/api/accounts?brand_id=${encodeURIComponent(brandId)}`)
      .then((d) => setAccounts(d.accounts))
      .catch((e: unknown) => {
        const msg = e instanceof Error ? e.message : "Error al cargar cuentas.";
        if (msg.includes("Base de datos no configurada")) setDbError(true);
        else setError(msg);
        setAccounts([]);
      })
      .finally(() => setLoading(false));
  }, [brandId]);

  const brand = brands.find((b) => b.id === brandId);
  const now = Date.now();
  const connectUrl = (p: Platform) => `/api/oauth/${p}?brand_id=${encodeURIComponent(brandId)}`;

  return (
    <div>
      <Nav />
      <main className="mx-auto max-w-6xl px-4 py-6">
        <h1 className="text-2xl font-bold">Cuentas</h1>
        <p className="mt-1 text-sm text-stone-600">
          Conecta cada red de la marca con un clic. Se abre el inicio de sesión oficial de la red: ahí entras tú. Los
          tokens se guardan cifrados y nunca se muestran. Los agentes no pueden conectar cuentas.
        </p>

        {notice && (
          <div
            className={`mt-4 flex items-start justify-between gap-3 rounded-lg border p-4 text-sm ${
              notice.kind === "ok"
                ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                : "border-red-300 bg-red-50 text-red-900"
            }`}
          >
            <p>{notice.text}</p>
            <button type="button" onClick={() => setNotice(null)} className="text-xs underline">
              Cerrar
            </button>
          </div>
        )}
        {dbError && (
          <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
            <p className="font-semibold">Base de datos no configurada</p>
            <p>
              Define DATABASE_URL (Neon Postgres, plan gratuito). Paso a paso en{" "}
              <a href="/configuracion#base-de-datos">Configuración</a>.
            </p>
          </div>
        )}
        {error && (
          <div className="mt-4 rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-900">{error}</div>
        )}

        <div className="mt-6 max-w-sm">
          <BrandPicker brands={brands} value={brandId} onChange={setBrandId} allowEmpty={false} />
        </div>

        {!brandId && !dbError && brands.length === 0 && !error && (
          <div className="mt-6">
            <EmptyState title="Sin marcas" description="Crea una marca en Marcas para conectar sus cuentas." />
          </div>
        )}

        {brandId && (
          <section className="mt-6">
            <h2 className="text-lg font-semibold">Redes {brand ? `· ${brand.name}` : ""}</h2>
            {loading && <p className="mt-3 text-sm text-stone-500">Cargando…</p>}
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {PLATFORMS.map((p) => {
                const list = accounts.filter((a) => a.platform === p.id);
                const net = networks?.[p.id];
                // Sin estado de configuración (null) se deja intentar: la ruta OAuth explica el error.
                const configured = net ? net.ready : true;
                const needsAttention = list.some((a) => accountState(a, now) !== "connected");
                return (
                  <article key={p.id} className="flex flex-col rounded-lg border border-stone-300 bg-white p-4">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-semibold">{p.label}</h3>
                      {list.length === 0 ? (
                        <span className="rounded-full bg-stone-200 px-2 py-0.5 text-xs font-semibold text-stone-800">
                          {configured ? "Sin conectar" : p.id === "x" ? "Apagada" : "Falta configurar"}
                        </span>
                      ) : needsAttention ? (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
                          Revisar
                        </span>
                      ) : (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-900">
                          Conectada
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-stone-500">{NETWORK_NOTE[p.id]}</p>

                    {list.length > 0 && (
                      <ul className="mt-3 space-y-2">
                        {list.map((a) => {
                          const st = accountState(a, now);
                          const style = ACCOUNT_STATE[st];
                          return (
                            <li key={a.id} className="rounded-md border border-stone-200 px-3 py-2 text-sm">
                              <div className="flex items-center justify-between gap-2">
                                <span className="min-w-0 truncate font-medium">
                                  {a.display_name || a.handle}
                                  {a.handle && a.display_name ? (
                                    <span className="font-normal text-stone-500"> · {a.handle}</span>
                                  ) : null}
                                </span>
                                <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${style.className}`}>
                                  {style.label}
                                </span>
                              </div>
                              {a.token_expires_at && (
                                <p className="mt-1 text-xs text-stone-500">
                                  Acceso vence: {new Date(a.token_expires_at).toLocaleDateString("es-MX")}
                                </p>
                              )}
                              {st !== "connected" && configured && (
                                <a
                                  href={`${connectUrl(p.id)}&account=${encodeURIComponent(a.handle)}`}
                                  className="mt-2 inline-block rounded-md bg-stone-900 px-3 py-1.5 text-xs font-semibold text-white"
                                >
                                  Reconectar
                                </a>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}

                    <div className="mt-auto pt-4">
                      {!configured ? (
                        <a
                          href={`/configuracion#red-${p.id}`}
                          className="block rounded-md border border-stone-300 px-3 py-2 text-center text-sm font-semibold text-stone-800 hover:border-stone-900"
                        >
                          {p.id === "x" ? "Ver por qué está apagada" : `Configurar ${p.label}`}
                        </a>
                      ) : (
                        <a
                          href={connectUrl(p.id)}
                          className={
                            list.length === 0
                              ? "block rounded-md bg-stone-900 px-3 py-2 text-center text-sm font-semibold text-white hover:bg-stone-700"
                              : "block rounded-md border border-stone-300 px-3 py-2 text-center text-sm font-semibold text-stone-800 hover:border-stone-900"
                          }
                        >
                          {list.length === 0 ? `Conectar ${p.label}` : "Agregar otra cuenta"}
                        </a>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
