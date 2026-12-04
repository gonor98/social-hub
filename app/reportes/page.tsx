"use client";

import { useEffect, useState } from "react";
import Nav from "../../components/Nav";
import BrandPicker from "../../components/BrandPicker";
import type { BrandReport } from "../../lib/reports";
import type { Brand } from "../../lib/types";

const fmt = (n: number | null) => (n === null ? "s/d" : Math.round(n).toLocaleString("es-MX"));
const signed = (n: number | null) => (n === null ? "s/d" : `${n > 0 ? "+" : ""}${Math.round(n).toLocaleString("es-MX")}`);

function ReportView({ r }: { r: BrandReport }) {
  return (
    <article className="mt-4 break-inside-avoid rounded-lg border border-stone-300 bg-white p-4 print:border-0 print:p-0">
      <h2 className="text-xl font-bold">
        {r.range.period === "mes" ? "Reporte mensual" : "Reporte semanal"}: {r.brand_name}
      </h2>
      <p className="text-xs text-stone-500">
        {r.range.from} a {r.range.to} · resumen por {r.generated_by.provider === "plantilla" ? "plantilla" : `${r.generated_by.provider} (${r.generated_by.model})`}
      </p>
      <p className="mt-3 text-sm text-stone-800">{r.summary}</p>

      <dl className="mt-4 grid grid-cols-2 gap-2 text-sm sm:grid-cols-5">
        <div className="rounded bg-stone-50 p-2">
          <dt className="text-xs text-stone-500">Seguidores</dt>
          <dd className="font-semibold">
            {fmt(r.totals.followers)} <span className="text-xs font-normal">({signed(r.totals.followers_delta)})</span>
          </dd>
        </div>
        <div className="rounded bg-stone-50 p-2">
          <dt className="text-xs text-stone-500">Alcance</dt>
          <dd className="font-semibold">{fmt(r.totals.reach)}</dd>
        </div>
        <div className="rounded bg-stone-50 p-2">
          <dt className="text-xs text-stone-500">Posts publicados</dt>
          <dd className="font-semibold">{r.totals.posts_published}</dd>
        </div>
        <div className="rounded bg-stone-50 p-2">
          <dt className="text-xs text-stone-500">Borradores por revisar</dt>
          <dd className="font-semibold">{r.totals.drafts_waiting}</dd>
        </div>
        <div className="rounded bg-stone-50 p-2">
          <dt className="text-xs text-stone-500">Mensajes prioridad alta</dt>
          <dd className="font-semibold">{r.totals.inbox_high_priority}</dd>
        </div>
      </dl>

      {r.platforms.length > 0 && (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[32rem] text-left text-sm">
            <thead className="text-xs text-stone-500">
              <tr>
                <th className="py-1">Red</th>
                <th>Seguidores</th>
                <th>Cambio</th>
                <th>Alcance</th>
                <th>Antes</th>
                <th>Posts / objetivo</th>
              </tr>
            </thead>
            <tbody>
              {r.platforms.map((p) => (
                <tr key={p.platform} className="border-t border-stone-200">
                  <td className="py-1 font-medium">{p.label}</td>
                  <td>{fmt(p.followers)}</td>
                  <td className={(p.followers_delta ?? 0) < 0 ? "text-red-700" : ""}>{signed(p.followers_delta)}</td>
                  <td>{fmt(p.reach)}</td>
                  <td>{fmt(p.reach_prev)}</td>
                  <td className={p.posts_published < p.posts_target ? "text-amber-700" : ""}>
                    {p.posts_published} / {p.posts_target}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h3 className="mt-4 font-semibold">Mejores posts</h3>
      {r.best_posts.length === 0 && <p className="text-sm text-stone-500">Sin posts publicados en el periodo.</p>}
      <ul className="mt-1 space-y-1 text-sm">
        {r.best_posts.map((p) => (
          <li key={`${p.id}-${p.platform}`}>
            <span className="font-medium capitalize">{p.platform}</span> · {p.published_at.slice(0, 10)}
            {p.vs_median ? ` · ${p.vs_median}× la mediana` : ""}: <span className="text-stone-700">{p.text.slice(0, 160)}</span>
          </li>
        ))}
      </ul>

      <h3 className="mt-4 font-semibold">Qué hacer la próxima semana</h3>
      <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm">
        {r.actions.map((a, i) => (
          <li key={i}>{a}</li>
        ))}
      </ol>
      <p className="mt-3 text-xs text-stone-400">
        El alcance viene de ventanas móviles de la analítica oficial; es aproximado.
      </p>
    </article>
  );
}

export default function ReportesPage() {
  const [brands, setBrands] = useState<Brand[]>([]);
  const [brandId, setBrandId] = useState("");
  const [period, setPeriod] = useState<"semana" | "mes">("semana");
  const [ai, setAi] = useState(false);
  const [reports, setReports] = useState<BrandReport[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/brands", { cache: "no-store" })
      .then((r) => r.json() as Promise<{ brands?: Brand[]; error?: string }>)
      .then((d) => setBrands(d.brands ?? []))
      .catch(() => setError("Error al cargar marcas."));
  }, []);

  const query = () => {
    const q = new URLSearchParams({ period });
    if (brandId) q.set("brand_id", brandId);
    if (ai && brandId) q.set("ai", "1");
    return q;
  };

  async function load() {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/reports?${query().toString()}`, { cache: "no-store" });
      const d = (await res.json()) as { reports?: BrandReport[]; error?: string };
      if (!res.ok) throw new Error(d.error ?? `Error ${res.status}`);
      setReports(d.reports ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo generar el reporte.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brandId, period]);

  const mdQuery = query();
  mdQuery.set("format", "markdown");

  return (
    <div>
      <div className="print:hidden">
        <Nav />
      </div>
      <main className="mx-auto max-w-6xl px-4 py-6">
        <div className="print:hidden">
          <h1 className="text-2xl font-bold">Reportes</h1>
          <p className="mt-1 text-sm text-stone-600">
            Resumen semanal o mensual por marca: seguidores, alcance, mejores posts y qué hacer la próxima semana. Imprímelo
            como PDF desde el navegador o bájalo en markdown.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-4">
            <BrandPicker brands={brands} value={brandId} onChange={setBrandId} emptyLabel="Todas las marcas" />
            <label className="block text-sm font-medium text-stone-700">
              Periodo
              <select
                value={period}
                onChange={(e) => setPeriod(e.target.value === "mes" ? "mes" : "semana")}
                className="mt-1 block w-full rounded-md border border-stone-300 bg-white px-3 py-2"
              >
                <option value="semana">Última semana</option>
                <option value="mes">Últimos 30 días</option>
              </select>
            </label>
            <label className="flex items-end gap-2 pb-2 text-sm">
              <input type="checkbox" checked={ai} disabled={!brandId} onChange={(e) => setAi(e.target.checked)} />
              Resumen escrito por IA gratis (una marca)
            </label>
            <div className="flex items-end gap-2">
              <button type="button" onClick={() => void load()} className="rounded-md border border-stone-300 bg-white px-3 py-2 text-sm">
                Actualizar
              </button>
              <button type="button" onClick={() => window.print()} className="rounded-md bg-stone-900 px-3 py-2 text-sm text-white">
                PDF
              </button>
              <a href={`/api/reports?${mdQuery.toString()}`} className="rounded-md border border-stone-300 bg-white px-3 py-2 text-sm">
                .md
              </a>
            </div>
          </div>
          {error && <p className="mt-3 rounded bg-red-50 px-3 py-2 text-sm text-red-900">{error}</p>}
          {loading && <p className="mt-3 text-sm text-stone-500">Generando…</p>}
        </div>
        {reports.map((r) => (
          <ReportView key={r.brand_id} r={r} />
        ))}
      </main>
    </div>
  );
}
