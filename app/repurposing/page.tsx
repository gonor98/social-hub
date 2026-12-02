"use client";

import { useEffect, useState } from "react";
import Nav from "../../components/Nav";
import BrandPicker from "../../components/BrandPicker";
import StatusBadge from "../../components/StatusBadge";
import EmptyState from "../../components/EmptyState";
import type { Brand, PostKind, RepurposeJob } from "../../lib/types";

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
  return data;
}

const OUTPUT_OPTIONS: { id: PostKind; label: string }[] = [
  { id: "short", label: "Shorts" },
  { id: "carousel", label: "Carrusel" },
  { id: "post", label: "Posts" },
  { id: "video", label: "Video largo" },
  { id: "story", label: "Historias" },
];

export default function RepurposingPage() {
  const [brands, setBrands] = useState<Brand[]>([]);
  const [brandId, setBrandId] = useState("");
  const [jobs, setJobs] = useState<RepurposeJob[]>([]);
  const [sourceRef, setSourceRef] = useState("");
  const [sourceKind, setSourceKind] = useState<"video" | "post">("video");
  const [outputs, setOutputs] = useState<PostKind[]>(["short"]);
  const [loading, setLoading] = useState(false);
  const [dbError, setDbError] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [endpointPending, setEndpointPending] = useState(false);
  const [saving, setSaving] = useState(false);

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
    getJson<{ jobs: RepurposeJob[] }>(`/api/repurposing?brand_id=${brandId}`)
      .then((d) => setJobs(d.jobs))
      .catch((e: unknown) => {
        const msg = e instanceof Error ? e.message : "Error al cargar trabajos.";
        if (msg.includes("Base de datos no configurada")) setDbError(true);
        else if (msg.includes("Error 404")) setEndpointPending(true);
        else setError(msg);
        setJobs([]);
      })
      .finally(() => setLoading(false));
  }, [brandId]);

  function toggleOutput(kind: PostKind) {
    setOutputs((o) =>
      o.includes(kind) ? o.filter((x) => x !== kind) : [...o, kind]
    );
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    if (!brandId) {
      setError("Elige una marca: es obligatoria.");
      return;
    }
    if (!sourceRef.trim()) {
      setError("Indica la URL o el ID del video largo (o post) de origen.");
      return;
    }
    if (outputs.length === 0) {
      setError("Elige al menos una salida (shorts, carrusel, posts…).");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/repurposing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          brand_id: brandId,
          source_kind: sourceKind,
          source_ref: sourceRef.trim(),
          outputs: outputs.map((kind) => ({
            kind,
            title: OUTPUT_OPTIONS.find((o) => o.id === kind)?.label ?? kind,
            notes: "",
          })),
        }),
      });
      const data = (await res.json()) as {
        job?: RepurposeJob;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
      setNotice(
        "Trabajo de repurposing creado como borrador. Nada se publica automáticamente."
      );
      setSourceRef("");
      if (data.job) setJobs((j) => [data.job as RepurposeJob, ...j]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al crear el trabajo.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <Nav />
      <main className="mx-auto max-w-6xl px-4 py-6">
        <h1 className="text-2xl font-bold">Repurposing</h1>
        <p className="mt-1 text-sm text-stone-600">
          Convierte un video largo (o un post) en shorts, carruseles y posts
          para la misma marca. El trabajo nace como borrador: cada pieza
          resultante pasa por el compositor y su aprobación antes de
          publicarse.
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
            El endpoint de repurposing (/api/repurposing) aún no está
            disponible: lo construye otro trabajador. Esta página lo consumirá
            cuando esté listo.
          </div>
        )}

        <section className="mt-6 rounded-lg border border-stone-300 bg-white p-4">
          <h2 className="font-semibold">Crear trabajo de repurposing</h2>
          <form onSubmit={onSubmit} className="mt-3 space-y-4">
            <div className="max-w-sm">
              <BrandPicker
                brands={brands}
                value={brandId}
                onChange={setBrandId}
                label="Marca *"
              />
            </div>
            <div className="flex flex-wrap gap-3">
              <label className="block text-sm font-medium text-stone-700">
                Origen
                <select
                  value={sourceKind}
                  onChange={(e) =>
                    setSourceKind(e.target.value as "video" | "post")
                  }
                  className="mt-1 block rounded-md border border-stone-300 bg-white px-3 py-2 text-stone-900"
                >
                  <option value="video">Video largo</option>
                  <option value="post">Post</option>
                </select>
              </label>
              <label className="block flex-1 text-sm font-medium text-stone-700">
                URL o ID del origen *
                <input
                  value={sourceRef}
                  onChange={(e) => setSourceRef(e.target.value)}
                  placeholder="https://youtube.com/watch?v=… o ID del video"
                  className="mt-1 block w-full rounded-md border border-stone-300 px-3 py-2 text-stone-900"
                />
              </label>
            </div>
            <fieldset>
              <legend className="text-sm font-medium text-stone-700">
                Salidas *
              </legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {OUTPUT_OPTIONS.map((o) => (
                  <label
                    key={o.id}
                    className={`cursor-pointer rounded-full border px-3 py-1.5 text-sm ${
                      outputs.includes(o.id)
                        ? "border-stone-900 bg-stone-900 text-white"
                        : "border-stone-300 bg-white"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={outputs.includes(o.id)}
                      onChange={() => toggleOutput(o.id)}
                      className="sr-only"
                    />
                    {o.label}
                  </label>
                ))}
              </div>
            </fieldset>
            <button
              type="submit"
              disabled={saving || dbError || !brandId}
              className="rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
            >
              {saving ? "Creando…" : "Crear trabajo"}
            </button>
          </form>
        </section>

        <section className="mt-8">
          <h2 className="text-lg font-semibold">Trabajos</h2>
          {loading && <p className="mt-3 text-sm text-stone-500">Cargando…</p>}
          {!loading && jobs.length === 0 && !endpointPending && !dbError && (
            <div className="mt-3">
              <EmptyState
                title="Sin trabajos de repurposing"
                description="Crea el primero arriba: un video largo puede dar varios shorts, un carrusel y posts."
              />
            </div>
          )}
          <div className="mt-3 space-y-3">
            {jobs.map((j) => (
              <article
                key={j.id}
                className="rounded-lg border border-stone-300 bg-white p-4"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={j.status} />
                  <span className="text-sm font-medium capitalize">
                    {j.source_kind === "video" ? "Video largo" : "Post"}
                  </span>
                  <span className="truncate text-sm text-stone-500">
                    {j.source_ref}
                  </span>
                  <span className="ml-auto text-xs text-stone-400">
                    {new Date(j.created_at).toLocaleDateString("es-MX")}
                  </span>
                </div>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {j.outputs.map((o, i) => (
                    <li
                      key={`${j.id}-${i}`}
                      className="rounded-full bg-stone-100 px-3 py-1 text-xs"
                    >
                      {o.title || o.kind}
                      {o.notes ? ` — ${o.notes}` : ""}
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
