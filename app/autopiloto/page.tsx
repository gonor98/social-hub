"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import Nav from "../../components/Nav";
import BrandPicker from "../../components/BrandPicker";
import { AiBadge } from "../../components/GuardrailBadge";
import { PLATFORM_SPECS } from "../../lib/platform-specs";
import { addDays, DEFAULT_TZ, localParts } from "../../lib/tz";
import type { AutopilotRun, Brand, Platform } from "../../lib/types";

const PLATFORMS: Platform[] = ["instagram", "facebook", "tiktok", "youtube", "linkedin", "x"];

interface Draft {
  id: string;
  platform: Platform;
  scheduled_at: string | null;
  pillar?: string | null;
  special?: string | null;
  provider: string;
  model: string;
  guardrail_score: number;
  blocking: boolean;
  text: string;
}

interface AiInfo {
  providers: { id: string; model: string; usable: boolean; note?: string }[];
}

interface BestTimes {
  platform: Platform;
  source: string;
  note: string;
  slots: { label: string; score: number; samples: number }[];
}

interface Candidate {
  post_id: string;
  platform: Platform;
  text: string;
  published_at: string;
  age_days: number;
  vs_average: number;
}

async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: "no-store", ...init });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
  return data;
}

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("es-MX", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "sin fecha");

function DraftList({ drafts }: { drafts: Draft[] }) {
  return (
    <ul className="mt-2 space-y-2">
      {drafts.map((d) => (
        <li key={d.id} className="rounded-md border border-stone-200 bg-white p-2 text-sm">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold">{PLATFORM_SPECS[d.platform].label}</span>
            <span className="text-stone-500">{when(d.scheduled_at)}</span>
            {d.pillar && <span className="text-stone-500">· {d.pillar}</span>}
            {d.special && <span className="rounded bg-amber-50 px-1 text-amber-900">{d.special}</span>}
            <AiBadge provider={d.provider} model={d.model} />
            <span className={`rounded-full px-2 py-0.5 ${d.blocking ? "bg-red-100 text-red-900" : "bg-emerald-100 text-emerald-900"}`}>
              Candados {d.guardrail_score}/10{d.blocking ? " · corrige antes de aprobar" : ""}
            </span>
          </div>
          <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-stone-700">{d.text}</p>
        </li>
      ))}
    </ul>
  );
}

export default function AutopilotoPage() {
  const today = localParts(new Date(), DEFAULT_TZ).ymd;
  const [brands, setBrands] = useState<Brand[]>([]);
  const [brandId, setBrandId] = useState("");
  const [days, setDays] = useState(7);
  const [startDate, setStartDate] = useState(addDays(today, 1));
  const [platforms, setPlatforms] = useState<Platform[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ run: AutopilotRun; drafts: Draft[] } | null>(null);
  const [runs, setRuns] = useState<AutopilotRun[]>([]);
  const [ai, setAi] = useState<AiInfo | null>(null);
  const [best, setBest] = useState<BestTimes[]>([]);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [recycled, setRecycled] = useState<Draft[]>([]);
  const [recycling, setRecycling] = useState("");

  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("brand");
    getJson<{ brands: Brand[] }>("/api/brands")
      .then((d) => {
        setBrands(d.brands);
        const pick = d.brands.find((b) => b.id === wanted) ?? d.brands[0];
        if (pick) setBrandId(pick.id);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Error al cargar marcas."));
  }, []);

  const loadBrandData = useCallback(async (id: string) => {
    if (!id) return;
    setError("");
    try {
      const [r, b, c] = await Promise.all([
        getJson<{ runs: AutopilotRun[]; ai: AiInfo }>(`/api/autopilot?brand_id=${id}`),
        getJson<{ results: BestTimes[] }>(`/api/best-times?brand_id=${id}`),
        getJson<{ candidates: Candidate[] }>(`/api/recycle?brand_id=${id}`),
      ]);
      setRuns(r.runs);
      setAi(r.ai);
      setBest(b.results);
      setCandidates(c.candidates);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error al cargar datos de la marca.");
    }
  }, []);

  useEffect(() => {
    setResult(null);
    setRecycled([]);
    void loadBrandData(brandId);
  }, [brandId, loadBrandData]);

  async function generate() {
    setRunning(true);
    setError("");
    setResult(null);
    try {
      const data = await getJson<{ run: AutopilotRun; drafts: Draft[] }>("/api/autopilot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ brand_id: brandId, days, start_date: startDate, platforms: platforms.length ? platforms : undefined }),
      });
      setResult(data);
      await loadBrandData(brandId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo generar.");
    } finally {
      setRunning(false);
    }
  }

  async function recycle(postId: string) {
    setRecycling(postId);
    setError("");
    try {
      const data = await getJson<{ drafts: Draft[] }>("/api/recycle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ brand_id: brandId, post_id: postId }),
      });
      setRecycled((r) => [...data.drafts, ...r]);
      await loadBrandData(brandId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo reciclar.");
    } finally {
      setRecycling("");
    }
  }

  const usable = ai?.providers.filter((p) => p.usable) ?? [];

  return (
    <div>
      <Nav />
      <main className="mx-auto max-w-6xl px-4 py-6">
        <h1 className="text-2xl font-bold">Autopiloto</h1>
        <p className="mt-1 text-sm text-stone-600">
          Arma el plan de la semana con los pilares, los aprendizajes, lo que mejor funcionó y las fechas especiales de
          México. Todo queda como <strong>borrador</strong> en la Cola: nada se aprueba, programa ni publica solo.
        </p>

        <p className="mt-3 rounded-md border border-stone-200 bg-white px-3 py-2 text-xs text-stone-600">
          {usable.length
            ? `IA gratis disponible: ${usable.map((p) => `${p.id} (${p.model})`).join(" → ")}. Si da 429 o falla, pasa a la siguiente y al final a plantillas.`
            : "Sin llaves de IA: se usan plantillas con marcadores [Agrega …] que debes completar antes de aprobar. Configura GEMINI_API_KEY, GROQ_API_KEY u OPENROUTER_API_KEY (gratis)."}
          {ai?.providers.filter((p) => !p.usable).map((p) => (
            <span key={p.id} className="block text-amber-800">{p.note}</span>
          ))}
        </p>

        {error && <p className="mt-3 rounded bg-red-50 px-3 py-2 text-sm text-red-900">{error}</p>}

        <section className="mt-4 rounded-lg border border-stone-300 bg-white p-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <BrandPicker brands={brands} value={brandId} onChange={setBrandId} allowEmpty={false} />
            <label className="block text-sm font-medium text-stone-700">
              Desde
              <input
                type="date"
                value={startDate}
                min={today}
                onChange={(e) => setStartDate(e.target.value)}
                className="mt-1 block w-full rounded-md border border-stone-300 px-3 py-2"
              />
            </label>
            <label className="block text-sm font-medium text-stone-700">
              Días
              <select value={days} onChange={(e) => setDays(Number(e.target.value))} className="mt-1 block w-full rounded-md border border-stone-300 bg-white px-3 py-2">
                {[3, 7, 14].map((n) => (
                  <option key={n} value={n}>
                    {n} días
                  </option>
                ))}
              </select>
            </label>
          </div>
          <fieldset className="mt-3">
            <legend className="text-sm font-medium text-stone-700">Redes (sin marcar = las de las cuentas de la marca)</legend>
            <div className="mt-1 flex flex-wrap gap-3 text-sm">
              {PLATFORMS.map((p) => (
                <label key={p} className="flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={platforms.includes(p)}
                    onChange={(e) => setPlatforms(e.target.checked ? [...platforms, p] : platforms.filter((x) => x !== p))}
                  />
                  {PLATFORM_SPECS[p].label}
                </label>
              ))}
            </div>
          </fieldset>
          <button
            type="button"
            onClick={() => void generate()}
            disabled={!brandId || running}
            className="mt-4 w-full rounded-md bg-stone-900 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50 sm:w-auto"
          >
            {running ? "Generando borradores…" : days === 7 ? "Generar semana" : `Generar ${days} días`}
          </button>
        </section>

        {result && (
          <section className="mt-4 rounded-lg border border-emerald-300 bg-emerald-50 p-4">
            <h2 className="font-semibold text-emerald-900">
              {result.drafts.length
                ? `${result.drafts.length} borradores creados`
                : "No se creó nada: esos días ya tienen posts o la frecuencia objetivo es 0."}
            </h2>
            {result.drafts.length > 0 && (
              <p className="text-sm text-emerald-900">
                Revísalos en la <Link href="/cola" className="underline">Cola</Link> o el{" "}
                <Link href="/calendario" className="underline">Calendario</Link>. Los que digan “corrige antes de aprobar” tienen
                algo grave (p. ej. marcadores de plantilla).
              </p>
            )}
            <DraftList drafts={result.drafts} />
          </section>
        )}

        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          <section className="rounded-lg border border-stone-300 bg-white p-4">
            <h2 className="font-semibold">Mejores horas</h2>
            <p className="text-xs text-stone-500">Calculadas con tus publicaciones y métricas; si hay pocas, mezcladas con valores por defecto.</p>
            <ul className="mt-2 space-y-2 text-sm">
              {best.map((b) => (
                <li key={b.platform}>
                  <span className="font-medium">{PLATFORM_SPECS[b.platform].label}:</span>{" "}
                  {b.slots.slice(0, 3).map((s) => s.label).join(" · ")}
                  <span className="block text-xs text-stone-500">{b.note}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="rounded-lg border border-stone-300 bg-white p-4">
            <h2 className="font-semibold">Reciclaje</h2>
            <p className="text-xs text-stone-500">Posts de hace más de 60 días que funcionaron arriba del promedio de su red.</p>
            {candidates.length === 0 && <p className="mt-2 text-sm text-stone-500">Sin candidatos todavía (hace falta analítica sincronizada).</p>}
            <ul className="mt-2 space-y-2">
              {candidates.map((c) => (
                <li key={`${c.post_id}-${c.platform}`} className="rounded-md border border-stone-200 p-2 text-sm">
                  <p className="text-xs text-stone-500">
                    {PLATFORM_SPECS[c.platform].label} · hace {c.age_days} días · {c.vs_average}× el promedio
                  </p>
                  <p className="line-clamp-2 text-stone-700">{c.text}</p>
                  <button
                    type="button"
                    onClick={() => void recycle(c.post_id)}
                    disabled={recycling === c.post_id}
                    className="mt-1 rounded border border-stone-300 px-3 py-1 text-xs disabled:opacity-50"
                  >
                    {recycling === c.post_id ? "Creando…" : "Crear versión nueva (borrador)"}
                  </button>
                </li>
              ))}
            </ul>
            {recycled.length > 0 && <DraftList drafts={recycled} />}
          </section>
        </div>

        <section className="mt-6">
          <h2 className="font-semibold">Corridas</h2>
          {runs.length === 0 && <p className="mt-2 text-sm text-stone-500">Aún no hay corridas para esta marca.</p>}
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[36rem] text-left text-sm">
              <thead className="text-xs text-stone-500">
                <tr>
                  <th className="py-1">Cuándo</th>
                  <th>Quién</th>
                  <th>Periodo</th>
                  <th>Borradores</th>
                  <th>Redactó</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.id} className="border-t border-stone-200 align-top">
                    <td className="py-1">{new Date(r.created_at).toLocaleString("es-MX")}</td>
                    <td>{r.requested_by === "owner" ? "Tú" : r.requested_by === "agent" ? "Agente" : r.requested_by}</td>
                    <td>
                      {r.start_date} · {r.days} d
                    </td>
                    <td>{r.drafts_created}</td>
                    <td title={r.attempts.map((a) => `${a.provider}: ${a.ok ? "ok" : a.reason ?? "falló"}`).join("\n")}>{r.provider}</td>
                    <td>{r.status === "ok" ? "OK" : r.status === "ok_plantillas" ? "OK (plantillas)" : r.status === "vacio" ? "Sin huecos" : "Error"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}
