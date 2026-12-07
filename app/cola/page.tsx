"use client";

import { useEffect, useState } from "react";
import Nav from "../../components/Nav";
import BrandPicker from "../../components/BrandPicker";
import PostCard from "../../components/PostCard";
import EmptyState from "../../components/EmptyState";
import PushToggle from "../../components/PushToggle";
import type { Brand, Post, PostStatus } from "../../lib/types";

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
  return data;
}

const STATUS_FILTERS: { id: "" | PostStatus; label: string }[] = [
  { id: "", label: "Todos" },
  { id: "draft", label: "Borradores" },
  { id: "scheduled", label: "Programados" },
  { id: "published", label: "Publicados" },
  { id: "failed", label: "Fallidos" },
];

export default function ColaPage() {
  const [brands, setBrands] = useState<Brand[]>([]);
  const [brandId, setBrandId] = useState("");
  const [status, setStatus] = useState<"" | PostStatus>("");
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(false);
  const [dbError, setDbError] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    getJson<{ brands: Brand[] }>("/api/brands")
      .then((d) => {
        setBrands(d.brands);
        // Al tocar un aviso push se abre /cola?brand_id=…&status=draft.
        const params = new URLSearchParams(window.location.search);
        const asked = params.get("brand_id");
        const askedStatus = params.get("status");
        if (STATUS_FILTERS.some((f) => f.id && f.id === askedStatus)) setStatus(askedStatus as PostStatus);
        const first = d.brands.find((b) => b.id === asked) ?? d.brands[0];
        if (first) setBrandId(first.id);
      })
      .catch((e: unknown) => {
        const msg = e instanceof Error ? e.message : "Error al cargar marcas.";
        if (msg.includes("Base de datos no configurada")) setDbError(true);
        else setError(msg);
      });
  }, []);

  async function load(bid: string, st: string) {
    setLoading(true);
    setError("");
    try {
      // Decisión documentada: la cola reutiliza /api/posts?brand_id=&status=
      // (no existe /api/queue separado; es el mismo conjunto de datos).
      const q = new URLSearchParams({ brand_id: bid });
      if (st) q.set("status", st);
      const d = await getJson<{ posts: Post[] }>(`/api/posts?${q.toString()}`);
      setPosts(d.posts);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Error al cargar la cola.";
      if (msg.includes("Base de datos no configurada")) setDbError(true);
      else setError(msg);
      setPosts([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (brandId) void load(brandId, status);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brandId, status]);

  const brandName = (id: string) =>
    brands.find((b) => b.id === id)?.name ?? id;

  async function approveAndSchedule(post: Post) {
    const date = window.prompt(
      "Fecha y hora para programar (AAAA-MM-DDTHH:MM):",
      post.scheduled_at
        ? post.scheduled_at.slice(0, 16)
        : new Date(Date.now() + 3600_000).toISOString().slice(0, 16)
    );
    if (!date) return;
    setError("");
    try {
      const res = await fetch(`/api/posts/${post.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          approved: true,
          status: "scheduled",
          scheduled_at: new Date(date).toISOString(),
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
      setNotice("Post aprobado y programado.");
      await load(brandId, status);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error al programar el post.");
    }
  }

  async function backToDraft(post: Post) {
    setError("");
    try {
      const res = await fetch(`/api/posts/${post.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "draft" }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
      setNotice("Post devuelto a borrador.");
      await load(brandId, status);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error al actualizar el post.");
    }
  }

  async function remove(post: Post) {
    if (!window.confirm("¿Eliminar este post?")) return;
    setError("");
    try {
      const res = await fetch(`/api/posts/${post.id}`, { method: "DELETE" });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
      setPosts((p) => p.filter((x) => x.id !== post.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error al eliminar el post.");
    }
  }

  return (
    <div>
      <Nav />
      <main className="mx-auto max-w-6xl px-4 py-6">
        <h1 className="text-2xl font-bold">Cola de publicación</h1>
        <p className="mt-1 text-sm text-stone-600">
          Borradores, programados, publicados y fallidos por marca. La cola se
          sirve desde /api/posts (mismo origen de datos, sin endpoint
          /api/queue separado).
        </p>

        <PushToggle />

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

        <div className="mt-6 flex flex-wrap items-end gap-3">
          <div className="w-full max-w-sm">
            <BrandPicker
              brands={brands}
              value={brandId}
              onChange={setBrandId}
              allowEmpty={false}
            />
          </div>
          <label className="block text-sm font-medium text-stone-700">
            Estado
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as "" | PostStatus)}
              className="mt-1 block rounded-md border border-stone-300 bg-white px-3 py-2 text-stone-900"
            >
              {STATUS_FILTERS.map((f) => (
                <option key={f.id || "all"} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <section className="mt-6">
          {loading && <p className="text-sm text-stone-500">Cargando…</p>}
          {!loading && posts.length === 0 && !dbError && (
            <EmptyState
              title="Cola vacía para este filtro"
              description="Crea un post en el compositor: nace como borrador y solo se programa con aprobación explícita."
              href="/compositor"
              actionLabel="Ir al compositor"
            />
          )}
          <div className="space-y-3">
            {posts.map((p) => (
              <PostCard key={p.id} post={p} brandName={brandName(p.brand_id)}>
                {!p.approved && p.status === "draft" && (
                  <button
                    onClick={() => void approveAndSchedule(p)}
                    className="rounded-md bg-stone-900 px-3 py-1.5 text-xs font-medium text-white"
                  >
                    Aprobar y programar
                  </button>
                )}
                {p.status === "scheduled" && (
                  <button
                    onClick={() => void backToDraft(p)}
                    className="rounded-md border border-stone-900 px-3 py-1.5 text-xs font-medium"
                  >
                    Volver a borrador
                  </button>
                )}
                {(p.status === "draft" || p.status === "scheduled") && (
                  <button
                    onClick={() => void remove(p)}
                    className="rounded-md px-3 py-1.5 text-xs font-medium text-red-700 underline"
                  >
                    Eliminar
                  </button>
                )}
              </PostCard>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
