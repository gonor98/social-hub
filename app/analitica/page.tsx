"use client";

import { useEffect, useState } from "react";
import Nav from "../../components/Nav";
import BrandPicker from "../../components/BrandPicker";
import EmptyState from "../../components/EmptyState";
import type { Brand, LearningNote, MetricSnapshot } from "../../lib/types";

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
  return data;
}

function sum(values: (number | null)[]): number {
  return values.reduce<number>((acc, v) => acc + (v ?? 0), 0);
}

function fmt(n: number | null | undefined): string {
  if (n === null || n === undefined) return "—";
  return new Intl.NumberFormat("es-MX").format(n);
}

export default function AnaliticaPage() {
  const [brands, setBrands] = useState<Brand[]>([]);
  const [brandId, setBrandId] = useState("");
  const [metrics, setMetrics] = useState<MetricSnapshot[]>([]);
  const [learnings, setLearnings] = useState<LearningNote[]>([]);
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
    setEndpointPending(false);
    setError("");
    Promise.all([
      getJson<{ metrics?: MetricSnapshot[]; snapshots?: MetricSnapshot[] }>(
        `/api/analytics?brand_id=${brandId}`
      ).catch((e: unknown) => {
        if (e instanceof Error && e.message.includes("Error 404")) {
          setEndpointPending(true);
          return { metrics: [] as MetricSnapshot[], snapshots: undefined };
        }
        throw e;
      }),
      getJson<{ learnings?: LearningNote[]; notes?: LearningNote[] }>(
        `/api/learnings?brand_id=${brandId}`
      ).catch((e: unknown) => {
        if (e instanceof Error && e.message.includes("Error 404")) {
          setEndpointPending(true);
          return { learnings: [] as LearningNote[], notes: undefined };
        }
        throw e;
      }),
    ])
      .then(([m, l]) => {
        // La API responde { snapshots } y { notes }; se aceptan ambos nombres.
        setMetrics(Array.isArray(m.metrics) ? m.metrics : Array.isArray(m.snapshots) ? m.snapshots : []);
        setLearnings(Array.isArray(l.learnings) ? l.learnings : Array.isArray(l.notes) ? l.notes : []);
      })
      .catch((e: unknown) => {
        const msg = e instanceof Error ? e.message : "Error al cargar analítica.";
        if (msg.includes("Base de datos no configurada")) setDbError(true);
        else setError(msg);
        setMetrics([]);
        setLearnings([]);
      })
      .finally(() => setLoading(false));
  }, [brandId]);

  const latestByPlatform = new Map<string, MetricSnapshot>();
  for (const m of metrics) {
    const prev = latestByPlatform.get(m.platform);
    if (!prev || m.date >= prev.date) latestByPlatform.set(m.platform, m);
  }
  const latest = Array.from(latestByPlatform.values());
  const totals = {
    followers: sum(latest.map((m) => m.followers)),
    reach: sum(metrics.map((m) => m.reach)),
    impressions: sum(metrics.map((m) => m.impressions)),
    clicks: sum(metrics.map((m) => m.clicks)),
    spend: sum(metrics.map((m) => (m.spend_mxn === null ? null : Number(m.spend_mxn)))),
  };

  return (
    <div>
      <Nav />
      <main className="mx-auto max-w-6xl px-4 py-6">
        <h1 className="text-2xl font-bold">Analítica</h1>
        <p className="mt-1 text-sm text-stone-600">
          Seguidores, alcance, impresiones, clics y gasto por marca. Los
          totales de alcance, impresiones, clics y gasto suman todos los días
          registrados; los seguidores son el último dato por plataforma.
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
            Los endpoints de analítica (/api/analytics, /api/learnings) aún no
            están disponibles: los construye otro trabajador. Esta página los
            consumirá cuando estén listos.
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

        {loading && <p className="mt-6 text-sm text-stone-500">Cargando…</p>}

        {!loading && !endpointPending && (
          <>
            <section className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {[
                { label: "Seguidores", value: fmt(totals.followers) },
                { label: "Alcance", value: fmt(totals.reach) },
                { label: "Impresiones", value: fmt(totals.impressions) },
                { label: "Clics", value: fmt(totals.clicks) },
                {
                  label: "Gasto (MXN)",
                  value: `$${new Intl.NumberFormat("es-MX", { maximumFractionDigits: 2 }).format(totals.spend)}`,
                },
              ].map((c) => (
                <div
                  key={c.label}
                  className="rounded-lg border border-stone-300 bg-white p-4"
                >
                  <p className="text-xs text-stone-500">{c.label}</p>
                  <p className="mt-1 text-xl font-bold">{c.value}</p>
                </div>
              ))}
            </section>

            <section className="mt-8">
              <h2 className="text-lg font-semibold">Último dato por plataforma</h2>
              {latest.length === 0 ? (
                <div className="mt-3">
                  <EmptyState
                    title="Sin métricas registradas"
                    description="Aún no hay snapshots de métricas para esta marca. La sincronización de métricas la alimenta otro trabajador (Google Ads / Analytics / APIs sociales)."
                  />
                </div>
              ) : (
                <div className="mt-3 overflow-x-auto rounded-lg border border-stone-300 bg-white">
                  <table className="w-full min-w-[640px] text-left text-sm">
                    <thead>
                      <tr className="border-b border-stone-200 text-stone-500">
                        <th className="px-4 py-2">Plataforma</th>
                        <th className="px-4 py-2">Fecha</th>
                        <th className="px-4 py-2">Seguidores</th>
                        <th className="px-4 py-2">Alcance</th>
                        <th className="px-4 py-2">Impresiones</th>
                        <th className="px-4 py-2">Clics</th>
                        <th className="px-4 py-2">Gasto (MXN)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {latest.map((m) => (
                        <tr key={m.id} className="border-b border-stone-100">
                          <td className="px-4 py-2 capitalize">{m.platform.replace("_", " ")}</td>
                          <td className="px-4 py-2">{m.date}</td>
                          <td className="px-4 py-2">{fmt(m.followers)}</td>
                          <td className="px-4 py-2">{fmt(m.reach)}</td>
                          <td className="px-4 py-2">{fmt(m.impressions)}</td>
                          <td className="px-4 py-2">{fmt(m.clicks)}</td>
                          <td className="px-4 py-2">
                            {m.spend_mxn === null
                              ? "—"
                              : `$${new Intl.NumberFormat("es-MX", { maximumFractionDigits: 2 }).format(Number(m.spend_mxn))}`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="mt-8">
              <h2 className="text-lg font-semibold">Notas de aprendizaje</h2>
              <p className="mt-1 text-sm text-stone-600">
                Qué funcionó y qué no, con evidencia. La creación de notas
                desde la UI queda pendiente del endpoint de escritura
                (POST /api/learnings) de otro trabajador.
              </p>
              {learnings.length === 0 ? (
                <div className="mt-3">
                  <EmptyState
                    title="Sin notas de aprendizaje"
                    description="Cuando se registren aprendizajes de esta marca aparecerán aquí."
                  />
                </div>
              ) : (
                <ul className="mt-3 space-y-3">
                  {learnings.map((n) => (
                    <li
                      key={n.id}
                      className="rounded-lg border border-stone-300 bg-white p-4"
                    >
                      <h3 className="font-semibold">{n.title}</h3>
                      <p className="mt-1 whitespace-pre-wrap text-sm text-stone-700">
                        {n.body}
                      </p>
                      {n.evidence && (
                        <p className="mt-2 text-xs text-stone-500">
                          Evidencia: {n.evidence}
                        </p>
                      )}
                      <p className="mt-1 text-xs text-stone-400">
                        {new Date(n.created_at).toLocaleDateString("es-MX")}
                      </p>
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
