"use client";

import { useEffect, useState } from "react";
import Nav from "../../components/Nav";
import BrandPicker from "../../components/BrandPicker";
import EmptyState from "../../components/EmptyState";
import type { Brand, YouTubeAnalysis } from "../../lib/types";

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
  return data;
}

function formatDuration(seconds: number): string {
  if (!seconds) return "—";
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export default function LaboratorioPage() {
  const [brands, setBrands] = useState<Brand[]>([]);
  const [brandId, setBrandId] = useState("");
  const [saved, setSaved] = useState<YouTubeAnalysis[]>([]);
  const [results, setResults] = useState<YouTubeAnalysis[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [searching, setSearching] = useState(false);
  const [dbError, setDbError] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [endpointPending, setEndpointPending] = useState(false);
  const [expandedId, setExpandedId] = useState("");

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
    getJson<{ analyses: YouTubeAnalysis[] }>(
      `/api/youtube-lab?brand_id=${brandId}`
    )
      .then((d) => setSaved(d.analyses))
      .catch((e: unknown) => {
        const msg = e instanceof Error ? e.message : "Error al cargar análisis.";
        if (msg.includes("Base de datos no configurada")) setDbError(true);
        else if (msg.includes("Error 404")) setEndpointPending(true);
        else setError(msg);
        setSaved([]);
      })
      .finally(() => setLoading(false));
  }, [brandId]);

  async function onSearch(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    if (!query.trim()) {
      setError("Escribe un nicho o tema para buscar top videos.");
      return;
    }
    setSearching(true);
    try {
      const res = await fetch("/api/youtube-lab/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query, brand_id: brandId || undefined }),
      });
      const data = (await res.json()) as {
        analyses?: YouTubeAnalysis[];
        results?: YouTubeAnalysis[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
      const list = data.analyses ?? data.results ?? [];
      setResults(list);
      if (list.length === 0) setNotice("La búsqueda no devolvió videos.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error en la búsqueda.");
    } finally {
      setSearching(false);
    }
  }

  function renderAnalysis(a: YouTubeAnalysis) {
    const expanded = expandedId === a.id;
    return (
      <article
        key={a.id}
        className="rounded-lg border border-stone-300 bg-white p-4"
      >
        <div className="flex gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`https://i.ytimg.com/vi/${a.video_id}/hqdefault.jpg`}
            alt={`Miniatura de ${a.title}`}
            className="h-20 w-32 shrink-0 rounded object-cover"
            loading="lazy"
          />
          <div className="min-w-0">
            <h3 className="font-semibold leading-snug">{a.title}</h3>
            <p className="text-xs text-stone-500">
              {a.channel} · {formatDuration(a.duration_seconds)} ·{" "}
              {new Intl.NumberFormat("es-MX").format(a.views)} vistas ·{" "}
              {new Intl.NumberFormat("es-MX").format(a.likes)} likes ·{" "}
              {new Intl.NumberFormat("es-MX").format(a.comments)} comentarios
            </p>
            <p className="mt-1 text-xs text-stone-500">
              Engagement: {(a.engagement_rate * 100).toFixed(2)}% · Retención:{" "}
              {a.retention_proxy || "—"}
            </p>
          </div>
        </div>
        <div className="mt-3 space-y-2 text-sm">
          {a.thumbnail_notes && (
            <p>
              <strong>Miniatura:</strong> {a.thumbnail_notes}
            </p>
          )}
          {a.title_patterns && (
            <p>
              <strong>Patrones de título:</strong> {a.title_patterns}
            </p>
          )}
          {a.annotations && (
            <p>
              <strong>Anotaciones:</strong> {a.annotations}
            </p>
          )}
          {a.transcript_summary && (
            <p>
              <strong>Resumen:</strong> {a.transcript_summary}
            </p>
          )}
          {expanded && a.script_adapted && (
            <div className="rounded bg-stone-100 p-3">
              <p className="font-medium">Guion adaptado</p>
              <p className="mt-1 whitespace-pre-wrap text-sm">
                {a.script_adapted}
              </p>
            </div>
          )}
        </div>
        {a.script_adapted && (
          <button
            onClick={() => setExpandedId(expanded ? "" : a.id)}
            className="mt-2 text-sm font-medium underline"
          >
            {expanded ? "Ocultar guion adaptado" : "Ver guion adaptado"}
          </button>
        )}
      </article>
    );
  }

  return (
    <div>
      <Nav />
      <main className="mx-auto max-w-6xl px-4 py-6">
        <h1 className="text-2xl font-bold">Laboratorio de YouTube</h1>
        <p className="mt-1 text-sm text-stone-600">
          Busca los top videos de un nicho, guarda su análisis (miniatura,
          título, retención) y adapta el guion a tu marca.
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
        {notice && (
          <div className="mt-4 rounded-lg border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-900">
            {notice}
          </div>
        )}
        {endpointPending && (
          <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
            El endpoint del laboratorio (/api/youtube-lab) aún no está
            disponible: lo construye otro trabajador. La búsqueda y los
            análisis guardados aparecerán cuando esté listo.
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

        <section className="mt-6 rounded-lg border border-stone-300 bg-white p-4">
          <h2 className="font-semibold">Buscar top videos por nicho</h2>
          <form onSubmit={onSearch} className="mt-3 flex flex-wrap gap-3">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="p. ej. agentes de IA para negocios"
              className="min-w-64 flex-1 rounded-md border border-stone-300 px-3 py-2 text-sm text-stone-900"
            />
            <button
              type="submit"
              disabled={searching || dbError}
              className="rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
            >
              {searching ? "Buscando…" : "Buscar"}
            </button>
          </form>
        </section>

        {results.length > 0 && (
          <section className="mt-8">
            <h2 className="text-lg font-semibold">Resultados de la búsqueda</h2>
            <div className="mt-3 grid gap-3 lg:grid-cols-2">
              {results.map(renderAnalysis)}
            </div>
          </section>
        )}

        <section className="mt-8">
          <h2 className="text-lg font-semibold">Análisis guardados</h2>
          {loading && <p className="mt-3 text-sm text-stone-500">Cargando…</p>}
          {!loading && saved.length === 0 && !endpointPending && !dbError && (
            <div className="mt-3">
              <EmptyState
                title="Sin análisis guardados"
                description="Busca un nicho arriba y guarda los videos que quieras estudiar y adaptar."
              />
            </div>
          )}
          <div className="mt-3 grid gap-3 lg:grid-cols-2">
            {saved.map(renderAnalysis)}
          </div>
        </section>
      </main>
    </div>
  );
}
