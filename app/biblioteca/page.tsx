"use client";

import { useEffect, useState } from "react";
import Nav from "../../components/Nav";
import BrandPicker from "../../components/BrandPicker";
import EmptyState from "../../components/EmptyState";
import type { Brand, MediaItem } from "../../lib/types";

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
  return data;
}

export default function BibliotecaPage() {
  const [brands, setBrands] = useState<Brand[]>([]);
  const [brandId, setBrandId] = useState("");
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [dbError, setDbError] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [url, setUrl] = useState("");
  const [type, setType] = useState<"image" | "video">("image");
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

  async function load(bid: string) {
    setLoading(true);
    try {
      const d = await getJson<{ media: MediaItem[] }>(
        `/api/media?brand_id=${bid}`
      );
      setMedia(d.media);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Error al cargar medios.";
      if (msg.includes("Base de datos no configurada")) setDbError(true);
      else setError(msg);
      setMedia([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (brandId) void load(brandId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brandId]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    if (!brandId) {
      setError("Elige una marca.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/media", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ brand_id: brandId, url, type }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
      setNotice("Medio registrado en la biblioteca.");
      setUrl("");
      await load(brandId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al registrar el medio.");
    } finally {
      setSaving(false);
    }
  }

  async function onDelete(id: string) {
    if (!window.confirm("¿Eliminar este medio de la biblioteca?")) return;
    setError("");
    try {
      const res = await fetch(`/api/media?id=${id}`, { method: "DELETE" });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
      setMedia((m) => m.filter((x) => x.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al eliminar el medio.");
    }
  }

  return (
    <div>
      <Nav />
      <main className="mx-auto max-w-6xl px-4 py-6">
        <h1 className="text-2xl font-bold">Biblioteca de medios</h1>
        <p className="mt-1 text-sm text-stone-600">
          Imágenes y videos por marca, listos para usar en el compositor. En
          esta v1 los medios se registran por URL pública (sin subida binaria
          directa).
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

        <div className="mt-6 max-w-sm">
          <BrandPicker
            brands={brands}
            value={brandId}
            onChange={setBrandId}
            allowEmpty={false}
          />
        </div>

        <section className="mt-6 rounded-lg border border-stone-300 bg-white p-4">
          <h2 className="font-semibold">Agregar medio por URL</h2>
          <form onSubmit={onSubmit} className="mt-3 flex flex-wrap gap-3">
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              required
              type="url"
              placeholder="https://…/imagen.jpg"
              className="min-w-64 flex-1 rounded-md border border-stone-300 px-3 py-2 text-sm text-stone-900"
            />
            <select
              value={type}
              onChange={(e) => setType(e.target.value as "image" | "video")}
              className="rounded-md border border-stone-300 bg-white px-3 py-2 text-sm"
            >
              <option value="image">Imagen</option>
              <option value="video">Video</option>
            </select>
            <button
              type="submit"
              disabled={saving || dbError || !brandId}
              className="rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
            >
              {saving ? "Agregando…" : "Agregar"}
            </button>
          </form>
        </section>

        <section className="mt-8">
          <h2 className="text-lg font-semibold">Medios</h2>
          {loading && <p className="mt-3 text-sm text-stone-500">Cargando…</p>}
          {!loading && media.length === 0 && !dbError && (
            <div className="mt-3">
              <EmptyState
                title="Biblioteca vacía para esta marca"
                description="Agrega una imagen o un video por URL arriba para reutilizarlo en tus posts."
              />
            </div>
          )}
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {media.map((m) => (
              <article
                key={m.id}
                className="overflow-hidden rounded-lg border border-stone-300 bg-white"
              >
                {m.type === "image" ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={m.url}
                    alt="Medio de la biblioteca"
                    className="h-40 w-full object-cover"
                    loading="lazy"
                  />
                ) : (
                  <video
                    src={m.url}
                    controls
                    preload="metadata"
                    className="h-40 w-full object-cover"
                  />
                )}
                <div className="p-3">
                  <p className="truncate text-xs text-stone-500" title={m.url}>
                    {m.url}
                  </p>
                  <p className="mt-1 text-xs text-stone-500">
                    {m.type === "video" ? "Video" : "Imagen"} ·{" "}
                    {new Date(m.created_at).toLocaleDateString("es-MX")}
                  </p>
                  <button
                    onClick={() => void onDelete(m.id)}
                    className="mt-2 text-xs font-medium text-red-700 underline"
                  >
                    Eliminar
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
