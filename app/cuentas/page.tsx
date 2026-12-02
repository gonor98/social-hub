"use client";

import { useEffect, useState } from "react";
import Nav from "../../components/Nav";
import BrandPicker from "../../components/BrandPicker";
import StatusBadge from "../../components/StatusBadge";
import EmptyState from "../../components/EmptyState";
import type { Brand, Platform, SocialAccount } from "../../lib/types";
import { PLATFORMS } from "../../lib/types";

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
  return data;
}

export default function CuentasPage() {
  const [brands, setBrands] = useState<Brand[]>([]);
  const [brandId, setBrandId] = useState("");
  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [loading, setLoading] = useState(false);
  const [dbError, setDbError] = useState(false);
  const [error, setError] = useState("");
  const [endpointPending, setEndpointPending] = useState(false);

  useEffect(() => {
    getJson<{ brands: Brand[] }>("/api/brands")
      .then((d) => {
        setBrands(d.brands);
        if (d.brands.length > 0) setBrandId(d.brands[0].id);
      })
      .catch((e: unknown) => {
        const msg = e instanceof Error ? e.message : "Error al cargar marcas.";
        if (msg.includes("Base de datos no configurada")) setDbError(true);
        else setError(msg);
      });
  }, []);

  useEffect(() => {
    if (!brandId) return;
    setLoading(true);
    setError("");
    setEndpointPending(false);
    getJson<{ accounts: SocialAccount[] }>(`/api/accounts?brand_id=${brandId}`)
      .then((d) => setAccounts(d.accounts))
      .catch((e: unknown) => {
        const msg = e instanceof Error ? e.message : "Error al cargar cuentas.";
        if (msg.includes("Base de datos no configurada")) setDbError(true);
        else if (msg.includes("Error 404")) setEndpointPending(true);
        else setError(msg);
        setAccounts([]);
      })
      .finally(() => setLoading(false));
  }, [brandId]);

  const connectedPlatforms = new Set(accounts.map((a) => a.platform));
  const brand = brands.find((b) => b.id === brandId);

  return (
    <div>
      <Nav />
      <main className="mx-auto max-w-6xl px-4 py-6">
        <h1 className="text-2xl font-bold">Cuentas</h1>
        <p className="mt-1 text-sm text-stone-600">
          Conecta las cuentas de cada marca por OAuth. Los tokens se guardan
          cifrados; nunca se muestran aquí.
        </p>

        {dbError && (
          <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
            <p className="font-semibold">Base de datos no configurada</p>
            <p>
              Define DATABASE_URL (Neon Postgres, plan gratuito) en las
              variables de entorno. Ver docs/SETUP.md.
            </p>
          </div>
        )}
        {error && (
          <div className="mt-4 rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-900">
            {error}
          </div>
        )}
        {endpointPending && (
          <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
            El endpoint de cuentas (GET /api/accounts) aún no está disponible:
            lo construye otro trabajador. Los botones de conexión ya apuntan a
            /api/oauth/[provider] y funcionarán cuando ese flujo esté listo.
          </div>
        )}

        <div className="mt-6 max-w-sm">
          <BrandPicker
            brands={brands}
            value={brandId}
            onChange={setBrandId}
            allowEmpty={false}
          />
        </div>

        {brandId && (
          <>
            <section className="mt-6">
              <h2 className="text-lg font-semibold">
                Cuentas conectadas {brand ? `· ${brand.name}` : ""}
              </h2>
              {loading && <p className="mt-3 text-sm text-stone-500">Cargando…</p>}
              {!loading && !endpointPending && accounts.length === 0 && (
                <div className="mt-3">
                  <EmptyState
                    title="Sin cuentas conectadas"
                    description="Conecta al menos una plataforma abajo para poder publicar desde el compositor."
                  />
                </div>
              )}
              <ul className="mt-3 space-y-2">
                {accounts.map((a) => (
                  <li
                    key={a.id}
                    className="flex flex-wrap items-center gap-3 rounded-lg border border-stone-300 bg-white px-4 py-3 text-sm"
                  >
                    <StatusBadge status={a.status} />
                    <span className="font-medium capitalize">{a.platform}</span>
                    <span>
                      {a.display_name} ({a.handle})
                    </span>
                    <span className="text-xs text-stone-500">
                      {a.connected_at
                        ? `Conectada: ${new Date(a.connected_at).toLocaleDateString("es-MX")}`
                        : "Sin fecha de conexión"}
                      {a.token_expires_at
                        ? ` · Token vence: ${new Date(a.token_expires_at).toLocaleDateString("es-MX")}`
                        : ""}
                    </span>
                    {a.status !== "connected" && (
                      <a
                        href={`/api/oauth/${a.platform}?brand_id=${brandId}&account=${encodeURIComponent(a.handle)}`}
                        className="ml-auto rounded-md bg-stone-900 px-3 py-1.5 text-xs font-medium text-white"
                      >
                        Reconectar
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </section>

            <section className="mt-8">
              <h2 className="text-lg font-semibold">Conectar plataforma</h2>
              <p className="mt-1 text-sm text-stone-600">
                Cada botón inicia el flujo OAuth oficial de la plataforma para
                esta marca.
              </p>
              <div className="mt-3 grid gap-2 sm:grid-cols-3">
                {PLATFORMS.map((p: { id: Platform; label: string }) => (
                  <a
                    key={p.id}
                    href={`/api/oauth/${p.id}?brand_id=${brandId}`}
                    className="rounded-lg border border-stone-300 bg-white px-4 py-3 text-sm font-medium hover:border-stone-900"
                  >
                    Conectar {p.label}
                    {connectedPlatforms.has(p.id) && (
                      <span className="ml-2 text-xs font-normal text-emerald-700">
                        ✓ ya hay cuenta
                      </span>
                    )}
                  </a>
                ))}
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
