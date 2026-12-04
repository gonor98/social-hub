"use client";

import { useEffect, useState } from "react";
import Nav from "../../components/Nav";
import EmptyState from "../../components/EmptyState";
import BrandProfileEditor from "../../components/BrandProfileEditor";
import type { Brand } from "../../lib/types";

export default function MarcasPage() {
  const [brands, setBrands] = useState<Brand[]>([]);
  const [loading, setLoading] = useState(true);
  const [dbError, setDbError] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [color, setColor] = useState("#c08a4b");
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<Brand | null>(null);

  async function load() {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/brands", { cache: "no-store" });
      const data = (await res.json()) as { brands?: Brand[]; error?: string };
      if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
      setBrands(data.brands ?? []);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Error al cargar las marcas.";
      if (msg.includes("Base de datos no configurada")) setDbError(true);
      else setError(msg);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    setSaving(true);
    try {
      const res = await fetch("/api/brands", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, description, color }),
      });
      const data = (await res.json()) as { brand?: Brand; error?: string };
      if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
      setNotice(`Marca "${data.brand?.name}" creada.`);
      setName("");
      setDescription("");
      setColor("#c08a4b");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al crear la marca.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <Nav />
      <main className="mx-auto max-w-6xl px-4 py-6">
        <h1 className="text-2xl font-bold">Marcas</h1>
        <p className="mt-1 text-sm text-stone-600">
          Cada marca tiene sus propias cuentas, posts, medios y métricas. El
          contenido nunca se cruza entre marcas.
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

        <section className="mt-6 rounded-lg border border-stone-300 bg-white p-4">
          <h2 className="font-semibold">Crear marca</h2>
          <form onSubmit={onSubmit} className="mt-3 grid gap-3 sm:grid-cols-3">
            <label className="block text-sm font-medium text-stone-700">
              Nombre *
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                placeholder="p. ej. ndg studio"
                className="mt-1 block w-full rounded-md border border-stone-300 px-3 py-2 text-stone-900"
              />
            </label>
            <label className="block text-sm font-medium text-stone-700">
              Descripción
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Qué hace esta marca"
                className="mt-1 block w-full rounded-md border border-stone-300 px-3 py-2 text-stone-900"
              />
            </label>
            <label className="block text-sm font-medium text-stone-700">
              Color
              <input
                type="color"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                className="mt-1 block h-10 w-full rounded-md border border-stone-300 bg-white px-1 py-1"
              />
            </label>
            <div className="sm:col-span-3">
              <button
                type="submit"
                disabled={saving || dbError}
                className="rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
              >
                {saving ? "Creando…" : "Crear marca"}
              </button>
            </div>
          </form>
        </section>

        <section className="mt-8">
          <h2 className="text-lg font-semibold">Tus marcas</h2>
          {loading && <p className="mt-3 text-sm text-stone-500">Cargando…</p>}
          {!loading && brands.length === 0 && !dbError && (
            <div className="mt-3">
              <EmptyState
                title="Aún no hay marcas"
                description="Las marcas iniciales (ndg studio, PropMatch, Finple y Gonzalo Acuña) se crean al aplicar db/schema.sql. También puedes crear una arriba."
              />
            </div>
          )}
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {brands.map((b) => (
              <article
                key={b.id}
                className="rounded-lg border border-stone-300 bg-white p-4"
              >
                <div className="flex items-center gap-2">
                  <span
                    className="inline-block h-4 w-4 rounded-full border border-stone-300"
                    style={{ background: b.color }}
                  />
                  <h3 className="font-semibold">{b.name}</h3>
                </div>
                <p className="mt-1 text-sm text-stone-500">
                  {b.description || "Sin descripción."}
                </p>
                <p className="mt-2 text-xs text-stone-400">/{b.slug}</p>
                <button
                  type="button"
                  onClick={() => setEditing(editing?.id === b.id ? null : b)}
                  className="mt-3 rounded-md border border-stone-300 px-3 py-1 text-xs font-medium text-stone-700"
                >
                  {editing?.id === b.id ? "Cerrar perfil" : "Perfil, voz y candados"}
                </button>
              </article>
            ))}
          </div>
          {editing && <BrandProfileEditor brandId={editing.id} brandName={editing.name} />}
        </section>
      </main>
    </div>
  );
}
