"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Nav from "../components/Nav";
import BrandPicker from "../components/BrandPicker";
import StatusBadge from "../components/StatusBadge";
import EmptyState from "../components/EmptyState";
import type { Brand, Post, SocialAccount } from "../lib/types";

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
  return data;
}

export default function DashboardPage() {
  const [brands, setBrands] = useState<Brand[]>([]);
  const [scheduled, setScheduled] = useState<Post[]>([]);
  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [dbError, setDbError] = useState(false);
  const [accountsPending, setAccountsPending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const b = await getJson<{ brands: Brand[] }>("/api/brands");
        setBrands(b.brands);
        const s = await getJson<{ posts: Post[] }>(
          "/api/posts?status=scheduled"
        );
        setScheduled(
          [...s.posts].sort(
            (a, z) =>
              new Date(a.scheduled_at ?? "").getTime() -
              new Date(z.scheduled_at ?? "").getTime()
          )
        );
        // Cuentas por marca (endpoint de otro trabajador; si aún no existe,
        // se muestra el aviso y el resto del panel sigue funcionando).
        const accLists = await Promise.all(
          b.brands.map((brand) =>
            getJson<{ accounts: SocialAccount[] }>(
              `/api/accounts?brand_id=${brand.id}`
            ).catch(() => null)
          )
        );
        if (accLists.some((a) => a === null)) setAccountsPending(true);
        setAccounts(
          accLists.flatMap((a) => (a ? a.accounts : []))
        );
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Error al cargar el panel.";
        if (msg.includes("Base de datos no configurada")) setDbError(true);
        else setError(msg);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const brandName = (id: string) =>
    brands.find((b) => b.id === id)?.name ?? id;
  const problemAccounts = accounts.filter((a) => a.status !== "connected");

  return (
    <div>
      <Nav />
      <main className="mx-auto max-w-6xl px-4 py-6">
        <h1 className="text-2xl font-bold">Panel general</h1>
        <p className="mt-1 text-sm text-stone-600">
          Resumen de tus marcas, lo próximo programado y el estado de las
          conexiones. Nada se publica sin tu aprobación.
        </p>

        {dbError && (
          <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
            <p className="font-semibold">Base de datos no configurada</p>
            <p>
              Define DATABASE_URL (Neon Postgres, plan gratuito) en las
              variables de entorno. Ver docs/SETUP.md. Hasta entonces no se
              muestran datos reales.
            </p>
          </div>
        )}
        {error && !dbError && (
          <div className="mt-4 rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-900">
            {error}
          </div>
        )}
        {loading && <p className="mt-6 text-sm text-stone-500">Cargando…</p>}

        {!loading && !dbError && (
          <>
            <section className="mt-6">
              <h2 className="text-lg font-semibold">Resumen por marca</h2>
              {brands.length === 0 ? (
                <div className="mt-3">
                  <EmptyState
                    title="Aún no hay marcas"
                    description="Crea tu primera marca para empezar a gestionar sus redes."
                    href="/marcas"
                    actionLabel="Crear marca"
                  />
                </div>
              ) : (
                <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {brands.map((brand) => {
                    const brandAccounts = accounts.filter(
                      (a) => a.brand_id === brand.id
                    );
                    const connected = brandAccounts.filter(
                      (a) => a.status === "connected"
                    ).length;
                    const brandScheduled = scheduled.filter(
                      (p) => p.brand_id === brand.id
                    ).length;
                    return (
                      <article
                        key={brand.id}
                        className="rounded-lg border border-stone-300 bg-white p-4"
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className="inline-block h-3 w-3 rounded-full"
                            style={{ background: brand.color }}
                          />
                          <h3 className="font-semibold">{brand.name}</h3>
                        </div>
                        <p className="mt-1 text-xs text-stone-500">
                          {brand.description || "Sin descripción."}
                        </p>
                        <dl className="mt-3 space-y-1 text-sm">
                          <div className="flex justify-between">
                            <dt className="text-stone-500">Programados</dt>
                            <dd className="font-medium">{brandScheduled}</dd>
                          </div>
                          <div className="flex justify-between">
                            <dt className="text-stone-500">Cuentas</dt>
                            <dd className="font-medium">
                              {connected}/{brandAccounts.length} conectadas
                            </dd>
                          </div>
                        </dl>
                        <Link
                          href="/compositor"
                          className="mt-3 inline-block text-sm font-medium text-stone-900 underline"
                        >
                          Crear post →
                        </Link>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="mt-8">
              <h2 className="text-lg font-semibold">Próximos programados</h2>
              {scheduled.length === 0 ? (
                <div className="mt-3">
                  <EmptyState
                    title="Nada programado"
                    description="Los posts aprobados y con fecha aparecerán aquí, ordenados por fecha."
                    href="/compositor"
                    actionLabel="Ir al compositor"
                  />
                </div>
              ) : (
                <ul className="mt-3 space-y-2">
                  {scheduled.slice(0, 5).map((p) => (
                    <li
                      key={p.id}
                      className="flex flex-wrap items-center gap-2 rounded-lg border border-stone-300 bg-white px-4 py-3 text-sm"
                    >
                      <StatusBadge status={p.status} />
                      <span className="font-medium">{brandName(p.brand_id)}</span>
                      <span className="text-stone-600">
                        {p.scheduled_at
                          ? new Date(p.scheduled_at).toLocaleString("es-MX")
                          : "Sin fecha"}
                      </span>
                      <span className="truncate text-stone-500">
                        {p.text.slice(0, 80)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="mt-8">
              <h2 className="text-lg font-semibold">Alertas de conexión</h2>
              {accountsPending && (
                <p className="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                  El endpoint de cuentas (/api/accounts) aún no está
                  disponible: lo construye otro trabajador. Las alertas de
                  conexión aparecerán cuando esté listo.
                </p>
              )}
              {!accountsPending && problemAccounts.length === 0 && (
                <p className="mt-2 text-sm text-stone-600">
                  Todas las cuentas conectadas están al día.
                </p>
              )}
              {problemAccounts.length > 0 && (
                <ul className="mt-3 space-y-2">
                  {problemAccounts.map((a) => (
                    <li
                      key={a.id}
                      className="flex flex-wrap items-center gap-2 rounded-lg border border-stone-300 bg-white px-4 py-3 text-sm"
                    >
                      <StatusBadge status={a.status} />
                      <span className="font-medium">
                        {brandName(a.brand_id)} · {a.platform}
                      </span>
                      <span className="text-stone-600">
                        {a.display_name} ({a.handle})
                      </span>
                      <Link
                        href="/cuentas"
                        className="ml-auto font-medium underline"
                      >
                        Reconectar →
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
