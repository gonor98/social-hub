"use client";

import { useEffect, useState } from "react";
import Nav from "../../components/Nav";
import GuardrailsLive from "../../components/GuardrailsLive";
import BrandPicker from "../../components/BrandPicker";
import EmptyState from "../../components/EmptyState";
import type {
  Brand,
  MediaItem,
  PostKind,
  SocialAccount,
} from "../../lib/types";

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
  return data;
}

const KIND_OPTIONS: { id: PostKind; label: string }[] = [
  { id: "post", label: "Publicación" },
  { id: "carousel", label: "Carrusel" },
  { id: "story", label: "Historia" },
  { id: "short", label: "Short" },
  { id: "video", label: "Video largo" },
];

export default function CompositorPage() {
  const [brands, setBrands] = useState<Brand[]>([]);
  const [brandId, setBrandId] = useState("");
  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [kind, setKind] = useState<PostKind>("post");
  const [accountIds, setAccountIds] = useState<string[]>([]);
  const [mediaIds, setMediaIds] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [scheduledAt, setScheduledAt] = useState("");
  const [approved, setApproved] = useState(false);
  const [dbError, setDbError] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [accountsPending, setAccountsPending] = useState(false);

  useEffect(() => {
    getJson<{ brands: Brand[] }>("/api/brands")
      .then((d) => setBrands(d.brands))
      .catch((e: unknown) => {
        const msg = e instanceof Error ? e.message : "Error al cargar marcas.";
        if (msg.includes("Base de datos no configurada")) setDbError(true);
        else setError(msg);
      });
  }, []);

  useEffect(() => {
    if (!brandId) {
      setAccounts([]);
      setMedia([]);
      return;
    }
    setAccountIds([]);
    setMediaIds([]);
    getJson<{ accounts: SocialAccount[] }>(`/api/accounts?brand_id=${brandId}`)
      .then((d) => {
        setAccounts(d.accounts);
        setAccountsPending(false);
      })
      .catch(() => {
        setAccountsPending(true);
        setAccounts([]);
      });
    getJson<{ media: MediaItem[] }>(`/api/media?brand_id=${brandId}`)
      .then((d) => setMedia(d.media))
      .catch(() => setMedia([]));
  }, [brandId]);

  function toggle(list: string[], id: string, set: (v: string[]) => void) {
    set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  }

  async function submit(schedule: boolean) {
    setError("");
    setNotice("");
    if (!brandId) {
      setError("Elige una marca: es obligatoria.");
      return;
    }
    if (schedule && !approved) {
      setError(
        "Para programar necesitas marcar la aprobación explícita de Gonzalo. Sin ella solo puedes guardar como borrador."
      );
      return;
    }
    if (schedule && !scheduledAt) {
      setError("Para programar elige fecha y hora.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          brand_id: brandId,
          kind,
          text,
          account_ids: accountIds,
          media_ids: mediaIds,
          scheduled_at: schedule ? new Date(scheduledAt).toISOString() : null,
          approved: schedule ? true : false,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
      setNotice(
        schedule
          ? "Post aprobado y programado. No se publica antes de la fecha elegida."
          : "Borrador guardado. No se publica ni se programa hasta que Gonzalo lo apruebe."
      );
      setText("");
      setScheduledAt("");
      setApproved(false);
      setAccountIds([]);
      setMediaIds([]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error al guardar el post.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <Nav />
      <main className="mx-auto max-w-6xl px-4 py-6">
        <h1 className="text-2xl font-bold">Compositor</h1>
        <p className="mt-1 text-sm text-stone-600">
          Todo nace como borrador. Nada se publica ni se programa sin la
          aprobación explícita de Gonzalo.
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

        <div className="mt-6 grid gap-6 lg:grid-cols-3">
          <form
            className="space-y-4 lg:col-span-2"
            onSubmit={(e) => e.preventDefault()}
          >
            <div className="max-w-sm">
              <BrandPicker
                brands={brands}
                value={brandId}
                onChange={setBrandId}
                label="Marca *"
              />
            </div>

            {!brandId ? (
              <EmptyState
                title="Elige una marca para empezar"
                description="La marca es obligatoria: el post, sus cuentas y sus medios pertenecen siempre a una sola marca."
              />
            ) : (
              <>
                <label className="block text-sm font-medium text-stone-700">
                  Tipo de post
                  <select
                    value={kind}
                    onChange={(e) => setKind(e.target.value as PostKind)}
                    className="mt-1 block w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-stone-900"
                  >
                    {KIND_OPTIONS.map((k) => (
                      <option key={k.id} value={k.id}>
                        {k.label}
                      </option>
                    ))}
                  </select>
                </label>

                <fieldset>
                  <legend className="text-sm font-medium text-stone-700">
                    Cuentas destino
                  </legend>
                  {accountsPending && (
                    <p className="mt-1 text-sm text-amber-800">
                      El endpoint de cuentas (/api/accounts) aún no está
                      disponible (lo construye otro trabajador): por ahora el
                      post se guarda sin cuentas y se asignan en la cola.
                    </p>
                  )}
                  {!accountsPending && accounts.length === 0 && (
                    <p className="mt-1 text-sm text-stone-500">
                      Esta marca aún no tiene cuentas conectadas.{" "}
                      <a href="/cuentas" className="underline">
                        Conectar cuentas →
                      </a>
                    </p>
                  )}
                  <div className="mt-2 space-y-1">
                    {accounts.map((a) => (
                      <label
                        key={a.id}
                        className="flex items-center gap-2 rounded border border-stone-300 bg-white px-3 py-2 text-sm"
                      >
                        <input
                          type="checkbox"
                          checked={accountIds.includes(a.id)}
                          onChange={() =>
                            toggle(accountIds, a.id, setAccountIds)
                          }
                          disabled={a.status !== "connected"}
                        />
                        <span className="capitalize">{a.platform}</span>
                        <span className="text-stone-500">
                          {a.display_name} ({a.handle})
                        </span>
                        {a.status !== "connected" && (
                          <span className="text-xs text-amber-800">
                            · {a.status}
                          </span>
                        )}
                      </label>
                    ))}
                  </div>
                </fieldset>

                <label className="block text-sm font-medium text-stone-700">
                  Texto
                  <textarea
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    rows={6}
                    placeholder="Escribe el texto del post…"
                    className="mt-1 block w-full rounded-md border border-stone-300 px-3 py-2 text-stone-900"
                  />
                </label>
                <GuardrailsLive brandId={brandId} text={text} accountIds={accountIds} kind={kind} />

                <fieldset>
                  <legend className="text-sm font-medium text-stone-700">
                    Medios de la biblioteca
                  </legend>
                  {media.length === 0 ? (
                    <p className="mt-1 text-sm text-stone-500">
                      Sin medios en esta marca.{" "}
                      <a href="/biblioteca" className="underline">
                        Agregar en la biblioteca →
                      </a>
                    </p>
                  ) : (
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      {media.map((m) => (
                        <label
                          key={m.id}
                          className="flex items-center gap-2 rounded border border-stone-300 bg-white px-3 py-2 text-sm"
                        >
                          <input
                            type="checkbox"
                            checked={mediaIds.includes(m.id)}
                            onChange={() => toggle(mediaIds, m.id, setMediaIds)}
                          />
                          <span className="truncate" title={m.url}>
                            {m.type === "video" ? "🎬" : "🖼️"} {m.url}
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                </fieldset>

                <label className="block text-sm font-medium text-stone-700">
                  Fecha y hora de programación
                  <input
                    type="datetime-local"
                    value={scheduledAt}
                    onChange={(e) => setScheduledAt(e.target.value)}
                    className="mt-1 block w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-stone-900"
                  />
                </label>

                <label className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                  <input
                    type="checkbox"
                    checked={approved}
                    onChange={(e) => setApproved(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    <strong>Aprobación explícita de Gonzalo.</strong> Marco
                    esta casilla para confirmar que este contenido puede
                    programarse y publicarse. Sin esta marca, el post solo se
                    guarda como borrador.
                  </span>
                </label>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={saving || dbError}
                    onClick={() => void submit(false)}
                    className="rounded-md border border-stone-900 px-4 py-2 text-sm font-medium disabled:opacity-50"
                  >
                    Guardar borrador
                  </button>
                  <button
                    type="button"
                    disabled={saving || dbError || !approved || !scheduledAt}
                    onClick={() => void submit(true)}
                    title={
                      !approved
                        ? "Marca la aprobación para programar"
                        : !scheduledAt
                          ? "Elige fecha y hora para programar"
                          : ""
                    }
                    className="rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
                  >
                    {saving ? "Guardando…" : "Aprobar y programar"}
                  </button>
                </div>
              </>
            )}
          </form>

          <aside className="rounded-lg border border-stone-300 bg-white p-4 text-sm text-stone-600 lg:col-span-1">
            <h2 className="font-semibold text-stone-900">Reglas de publicación</h2>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li>Todo post nace borrador (sin aprobar).</li>
              <li>Solo un post aprobado puede programarse.</li>
              <li>El programado no se publica antes de su fecha.</li>
              <li>El contenido pertenece a una sola marca.</li>
              <li>Si una cuenta tiene el token vencido, reconéctala en Cuentas.</li>
            </ul>
          </aside>
        </div>
      </main>
    </div>
  );
}
