"use client";

import { useEffect, useState } from "react";
import Nav from "../../components/Nav";
import BrandPicker from "../../components/BrandPicker";
import StatusBadge from "../../components/StatusBadge";
import EmptyState from "../../components/EmptyState";
import type { Brand, InboxThread, SocialAccount } from "../../lib/types";

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
  return data;
}

export default function InboxPage() {
  const [brands, setBrands] = useState<Brand[]>([]);
  const [brandId, setBrandId] = useState("");
  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [accountId, setAccountId] = useState("");
  const [threads, setThreads] = useState<InboxThread[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [reply, setReply] = useState("");
  const [approved, setApproved] = useState(false);
  const [loading, setLoading] = useState(false);
  const [dbError, setDbError] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [endpointPending, setEndpointPending] = useState(false);
  const [sending, setSending] = useState(false);
  const [triaging, setTriaging] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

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
    setAccountId("");
    setThreads([]);
    getJson<{ accounts: SocialAccount[] }>(`/api/accounts?brand_id=${brandId}`)
      .then((d) => {
        setAccounts(d.accounts);
        if (d.accounts.length > 0) setAccountId(d.accounts[0].id);
      })
      .catch(() => setAccounts([]));
  }, [brandId]);

  useEffect(() => {
    if (!accountId) {
      setThreads([]);
      return;
    }
    setLoading(true);
    setEndpointPending(false);
    getJson<{ threads: InboxThread[] }>(`/api/inbox?account_id=${accountId}`)
      .then((d) => setThreads(d.threads))
      .catch((e: unknown) => {
        const msg = e instanceof Error ? e.message : "Error al cargar el inbox.";
        if (msg.includes("Base de datos no configurada")) setDbError(true);
        else if (msg.includes("Error 404")) setEndpointPending(true);
        else setError(msg);
        setThreads([]);
      })
      .finally(() => setLoading(false));
  }, [accountId, reloadKey]);

  /** Clasifica los hilos de la marca y deja borradores de respuesta (nunca envía). */
  async function triage() {
    setError("");
    setNotice("");
    setTriaging(true);
    try {
      const res = await fetch("/api/inbox/triage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ brand_id: brandId }),
      });
      const data = (await res.json()) as { error?: string; threads?: { provider: string }[] };
      if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
      const n = data.threads?.length ?? 0;
      const via = data.threads?.[0]?.provider === "plantilla" ? " (con plantillas: no hay llave de IA o falló)" : "";
      setNotice(n ? `${n} hilos clasificados con borrador de respuesta${via}. Nada se envió.` : "No había hilos nuevos por clasificar.");
      setReloadKey((k) => k + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo clasificar.");
    } finally {
      setTriaging(false);
    }
  }

  const selected = threads.find((t) => t.id === selectedId);

  async function sendReply() {
    setError("");
    setNotice("");
    if (!selected) return;
    if (!reply.trim()) {
      setError("Escribe la respuesta antes de enviar.");
      return;
    }
    if (!approved) {
      setError(
        "Marcar la aprobación explícita de Gonzalo es obligatorio para responder: nada se envía sin su 'sí'."
      );
      return;
    }
    setSending(true);
    try {
      const res = await fetch(`/api/inbox/${selected.id}/reply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: reply, approved: true }),
      });
      const data = (await res.json()) as { error?: string; sent?: boolean; note?: string };
      if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
      setNotice(data.sent ? "Respuesta enviada." : (data.note ?? "Respuesta guardada: envíala manualmente."));
      setReply("");
      setApproved(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error al enviar la respuesta.");
    } finally {
      setSending(false);
    }
  }

  async function markFollowUp(thread: InboxThread) {
    setError("");
    setNotice("");
    try {
      // El endpoint de seguimiento (PATCH /api/inbox/[id]) no estaba en el
      // contrato; se intenta y, si no existe, se avisa sin romper la página.
      const res = await fetch(`/api/inbox/${thread.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ needs_follow_up: !thread.needs_follow_up }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
      setThreads((ts) =>
        ts.map((t) =>
          t.id === thread.id
            ? { ...t, needs_follow_up: !t.needs_follow_up }
            : t
        )
      );
    } catch (e) {
      setError(
        `No se pudo marcar el seguimiento: ${e instanceof Error ? e.message : "endpoint no disponible"}. El endpoint PATCH /api/inbox/[id] no estaba en el contrato.`
      );
    }
  }

  return (
    <div>
      <Nav />
      <main className="mx-auto max-w-6xl px-4 py-6">
        <h1 className="text-2xl font-bold">Inbox</h1>
        <p className="mt-1 text-sm text-stone-600">
          Mensajes por cuenta. Responder exige aprobación explícita de Gonzalo,
          igual que publicar.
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
            El endpoint de inbox (GET /api/inbox) aún no está disponible: lo
            construye otro trabajador. Esta página lo consumirá cuando esté
            listo.
          </div>
        )}

        <div className="mt-6 flex flex-wrap gap-3">
          <div className="w-full max-w-sm">
            <BrandPicker
              brands={brands}
              value={brandId}
              onChange={setBrandId}
              allowEmpty={false}
            />
          </div>
          <label className="block text-sm font-medium text-stone-700">
            Cuenta
            <select
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              className="mt-1 block w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-stone-900"
            >
              {accounts.length === 0 && <option value="">Sin cuentas</option>}
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.platform} · {a.display_name} ({a.handle})
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() => void triage()}
            disabled={!brandId || triaging}
            className="self-end rounded-md bg-violet-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            {triaging ? "Clasificando…" : "Clasificar y proponer respuestas"}
          </button>
        </div>

        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          <section>
            <h2 className="text-lg font-semibold">Hilos</h2>
            {loading && <p className="mt-3 text-sm text-stone-500">Cargando…</p>}
            {!loading && threads.length === 0 && !endpointPending && !dbError && (
              <div className="mt-3">
                <EmptyState
                  title="Sin hilos en esta cuenta"
                  description="Cuando lleguen mensajes a esta cuenta aparecerán aquí."
                />
              </div>
            )}
            <ul className="mt-3 space-y-2">
              {threads.map((t) => (
                <li key={t.id}>
                  <button
                    onClick={() => {
                      setSelectedId(t.id);
                      setReply(t.draft_reply ?? "");
                      setApproved(false);
                    }}
                    className={`w-full rounded-lg border p-3 text-left text-sm ${
                      selectedId === t.id
                        ? "border-stone-900 bg-white"
                        : "border-stone-300 bg-white"
                    }`}
                  >
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{t.contact_name}</span>
                      <span className="text-stone-500">{t.contact_handle}</span>
                      <span className="capitalize text-stone-500">
                        {t.platform}
                      </span>
                      {t.unread && (
                        <span className="rounded-full bg-sky-100 px-2 py-0.5 text-xs font-medium text-sky-900">
                          Sin leer
                        </span>
                      )}
                      {t.needs_follow_up && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900">
                          Seguimiento
                        </span>
                      )}
                      {t.ai_category && (
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                            t.ai_priority === "alta" ? "bg-red-100 text-red-900" : "bg-violet-100 text-violet-900"
                          }`}
                          title={`Clasificado por ${t.ai_provider ?? "IA"}${t.ai_model ? ` (${t.ai_model})` : ""}`}
                        >
                          {t.ai_category} · {t.ai_priority} · {t.ai_sentiment}
                        </span>
                      )}
                      {t.draft_reply && (
                        <span className="rounded-full bg-stone-100 px-2 py-0.5 text-xs text-stone-700">
                          {t.draft_reply_ai ? "Borrador IA" : "Borrador"}
                        </span>
                      )}
                    </span>
                    <span className="mt-1 block truncate text-stone-600">
                      {t.last_message}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <section>
            <h2 className="text-lg font-semibold">Conversación</h2>
            {!selected ? (
              <div className="mt-3">
                <EmptyState
                  title="Elige un hilo"
                  description="Selecciona un hilo de la izquierda para ver la conversación y responder."
                />
              </div>
            ) : (
              <div className="mt-3 rounded-lg border border-stone-300 bg-white p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold">{selected.contact_name}</h3>
                  <span className="text-sm text-stone-500">
                    {selected.contact_handle}
                  </span>
                  <StatusBadge status={selected.platform} />
                  <button
                    onClick={() => void markFollowUp(selected)}
                    className="ml-auto rounded-md border border-stone-900 px-3 py-1.5 text-xs font-medium"
                  >
                    {selected.needs_follow_up
                      ? "Quitar seguimiento"
                      : "Marcar seguimiento"}
                  </button>
                </div>
                <div className="mt-3 space-y-2">
                  {(selected.messages ?? []).length === 0 && (
                    <p className="text-sm text-stone-500">
                      Último mensaje: {selected.last_message}
                    </p>
                  )}
                  {(selected.messages ?? []).map((m) => (
                    <div
                      key={m.id}
                      className={`max-w-[85%] rounded-lg px-3 py-2 text-sm ${
                        m.incoming
                          ? "bg-stone-100 text-stone-800"
                          : "ml-auto bg-stone-900 text-white"
                      }`}
                    >
                      <p className="text-xs opacity-70">{m.from}</p>
                      <p className="whitespace-pre-wrap">{m.body}</p>
                    </div>
                  ))}
                </div>
                {selected.draft_reply_ai && (
                  <p className="mt-4 rounded bg-violet-50 px-3 py-2 text-xs text-violet-900">
                    Borrador hecho con IA ({selected.ai_provider === "plantilla" ? "plantilla" : selected.ai_provider ?? "IA"}). Revísalo y
                    edítalo: no se envía nada sin tu aprobación.
                  </p>
                )}
                <label className="mt-4 block text-sm font-medium text-stone-700">
                  Respuesta
                  <textarea
                    value={reply}
                    onChange={(e) => setReply(e.target.value)}
                    rows={3}
                    placeholder="Escribe tu respuesta…"
                    className="mt-1 block w-full rounded-md border border-stone-300 px-3 py-2 text-stone-900"
                  />
                </label>
                <label className="mt-2 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                  <input
                    type="checkbox"
                    checked={approved}
                    onChange={(e) => setApproved(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    <strong>Aprobación explícita de Gonzalo</strong> para
                    enviar esta respuesta.
                  </span>
                </label>
                <button
                  onClick={() => void sendReply()}
                  disabled={sending || !approved}
                  title={!approved ? "Marca la aprobación para enviar" : ""}
                  className="mt-3 rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
                >
                  {sending ? "Enviando…" : "Enviar respuesta"}
                </button>
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
