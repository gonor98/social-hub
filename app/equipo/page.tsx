"use client";

// /equipo — solo owners. Ver quién entra, cambiar su rol y sus marcas, y
// quitar o devolver el acceso. Las personas aparecen aquí la primera vez que
// entran con un correo de la lista (ALLOWED_EMAILS / OWNER_EMAILS); los
// correos de OWNER_EMAILS no se cambian desde aquí.

import { useEffect, useState } from "react";
import Nav from "../../components/Nav";

type Role = "owner" | "aprobador" | "editor" | "lector";

interface Member {
  id: string;
  email: string;
  name: string;
  avatarUrl?: string | null;
  role: Role;
  brandIds: string[];
  active: boolean;
  protected: boolean;
  outsideList: boolean;
  createdAt: string | null;
  lastLoginAt: string | null;
  lastLoginLink: LoginLink | null;
}

/** Último enlace de entrada que un owner creó para esa persona. */
interface LoginLink {
  at: string;
  byId: string;
  byName: string;
}

interface TeamData {
  me: { id: string; pseudo: boolean };
  members: Member[];
  pending: string[];
  pending_links: Record<string, LoginLink>;
  brands: { id: string; name: string }[];
  roles: { id: Role; label: string; description: string }[];
}

interface Draft {
  role: Role;
  brandIds: string[];
}

function fmt(iso: string | null): string {
  if (!iso) return "nunca";
  return new Date(iso).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" });
}

/** Línea discreta: cuándo y quién le creó el último enlace de entrada. */
function linkTrail(link: LoginLink): string {
  return `Último enlace de entrada: ${fmt(link.at)}, creado por ${link.byName}.`;
}

export default function EquipoPage() {
  const [data, setData] = useState<TeamData | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [link, setLink] = useState<{ email: string; url: string; minutes: number } | null>(null);
  const [copied, setCopied] = useState(false);

  async function load() {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/users", { cache: "no-store" });
      const body = (await res.json().catch(() => ({}))) as TeamData & { error?: string };
      if (!res.ok) throw new Error(body.error ?? `Error ${res.status}`);
      setData(body);
      setDrafts(
        Object.fromEntries(body.members.map((m) => [m.id, { role: m.role, brandIds: m.brandIds }]))
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar el equipo.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  /** Enlace de entrada de un solo uso para alguien de la lista (para mandarlo por fuera). */
  async function createLink(email: string) {
    setBusy(`link:${email}`);
    setError("");
    setLink(null);
    setCopied(false);
    try {
      const res = await fetch("/api/users/login-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const body = (await res.json().catch(() => ({}))) as { url?: string; minutes?: number; error?: string };
      if (!res.ok || !body.url) throw new Error(body.error ?? `Error ${res.status}`);
      setLink({ email, url: body.url, minutes: body.minutes ?? 15 });
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo crear el enlace.");
    } finally {
      setBusy(null);
    }
  }

  async function copyLink() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link.url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  async function patch(member: Member, change: Record<string, unknown>, okMessage: string) {
    setBusy(member.id);
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/users/${encodeURIComponent(member.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(change),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? `Error ${res.status}`);
      setNotice(okMessage);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar.");
    } finally {
      setBusy(null);
    }
  }

  function setDraft(id: string, change: Partial<Draft>) {
    setDrafts((d) => ({ ...d, [id]: { ...d[id], ...change } }));
  }

  function toggleBrand(id: string, brandId: string) {
    const current = drafts[id]?.brandIds ?? [];
    setDraft(id, {
      brandIds: current.includes(brandId) ? current.filter((b) => b !== brandId) : [...current, brandId],
    });
  }

  const roleLabel = (r: Role) => data?.roles.find((x) => x.id === r)?.label ?? r;

  return (
    <>
      <Nav />
      <main className="mx-auto max-w-4xl px-4 py-6">
        <h1 className="text-2xl font-bold text-brand-900">Equipo</h1>
        <p className="mt-1 text-sm text-stone-600">
          Quién entra a Social Hub y qué puede hacer. Solo owner y aprobador aprueban, programan,
          publican, responden el inbox y conectan cuentas; el editor crea y edita borradores; el
          lector solo mira. Quien entra por primera vez es lector hasta que un owner le asigne rol
          y marcas.
        </p>

        {error && (
          <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
            {error}
          </p>
        )}
        {notice && (
          <p className="mt-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</p>
        )}
        {loading && <p className="mt-6 text-sm text-stone-500">Cargando…</p>}

        {data && (
          <>
            <ul className="mt-6 space-y-4">
              {data.members.map((m) => {
                const draft = drafts[m.id] ?? { role: m.role, brandIds: m.brandIds };
                const isMe = m.id === data.me.id;
                const dirty =
                  draft.role !== m.role ||
                  draft.brandIds.length !== m.brandIds.length ||
                  draft.brandIds.some((b) => !m.brandIds.includes(b));
                const locked = m.protected || !m.active;
                return (
                  <li
                    key={m.id}
                    className={`rounded-2xl border bg-white p-4 shadow-sm ${m.active ? "border-stone-200" : "border-stone-200 opacity-70"}`}
                  >
                    <div className="flex flex-wrap items-center gap-3">
                      {m.avatarUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={m.avatarUrl}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="h-10 w-10 rounded-full border border-stone-200 object-cover"
                        />
                      ) : (
                        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-900 font-semibold text-brand-50">
                          {(m.name || m.email).charAt(0).toUpperCase()}
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-stone-900">
                          {m.name}
                          {isMe && <span className="ml-2 text-xs font-normal text-stone-500">(tú)</span>}
                        </p>
                        <p className="truncate text-sm text-stone-600">{m.email}</p>
                      </div>
                      <div className="flex flex-wrap gap-1 text-[11px] font-medium">
                        <span className="rounded-full bg-brand-50 px-2 py-0.5 text-brand-700">{roleLabel(m.role)}</span>
                        {m.protected && (
                          <span className="rounded-full bg-stone-100 px-2 py-0.5 text-stone-700">OWNER_EMAILS</span>
                        )}
                        {!m.active && (
                          <span className="rounded-full bg-red-50 px-2 py-0.5 text-red-700">Sin acceso</span>
                        )}
                        {m.active && m.outsideList && (
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-amber-800">Fuera de la lista</span>
                        )}
                      </div>
                    </div>
                    <p className="mt-2 text-xs text-stone-500">Último acceso: {fmt(m.lastLoginAt)}</p>
                    {m.lastLoginLink && <p className="text-xs text-stone-500">{linkTrail(m.lastLoginLink)}</p>}
                    {m.lastLoginLink && (
                      <p className="text-xs text-stone-500">{linkTrail(m.lastLoginLink)}</p>
                    )}

                    <div className="mt-3 grid gap-3 sm:grid-cols-[12rem,1fr]">
                      <label className="block text-sm font-medium text-stone-700">
                        Rol
                        <select
                          value={draft.role}
                          disabled={locked || isMe || busy === m.id}
                          onChange={(e) => setDraft(m.id, { role: e.target.value as Role })}
                          className="mt-1 block h-11 w-full rounded-xl border border-stone-300 bg-white px-3 text-sm disabled:bg-stone-50"
                        >
                          {data.roles.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.label}
                            </option>
                          ))}
                        </select>
                        <span className="mt-1 block text-xs font-normal text-stone-500">
                          {data.roles.find((r) => r.id === draft.role)?.description}
                        </span>
                      </label>
                      <fieldset className="text-sm" disabled={locked || draft.role === "owner" || busy === m.id}>
                        <legend className="font-medium text-stone-700">Marcas</legend>
                        {draft.role === "owner" ? (
                          <p className="mt-1 text-xs text-stone-500">Un owner ve todas las marcas.</p>
                        ) : (
                          <>
                            <div className="mt-1 flex flex-wrap gap-2">
                              {data.brands.map((b) => (
                                <label
                                  key={b.id}
                                  className="flex items-center gap-2 rounded-lg border border-stone-200 px-2 py-1.5"
                                >
                                  <input
                                    type="checkbox"
                                    checked={draft.brandIds.includes(b.id)}
                                    onChange={() => toggleBrand(m.id, b.id)}
                                  />
                                  {b.name}
                                </label>
                              ))}
                            </div>
                            <p className="mt-1 text-xs text-stone-500">
                              {draft.brandIds.length === 0
                                ? "Sin marcas marcadas = ve todas las marcas."
                                : "Solo ve y toca las marcas marcadas."}
                            </p>
                          </>
                        )}
                      </fieldset>
                    </div>

                    {!m.protected && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {m.active && (
                          <button
                            type="button"
                            disabled={!dirty || busy === m.id}
                            onClick={() =>
                              void patch(
                                m,
                                { role: draft.role, brand_ids: draft.role === "owner" ? [] : draft.brandIds },
                                `Cambios guardados para ${m.name}.`
                              )
                            }
                            className="h-10 rounded-xl bg-brand-900 px-4 text-sm font-medium text-white disabled:opacity-40"
                          >
                            Guardar cambios
                          </button>
                        )}
                        {!isMe &&
                          (m.active ? (
                            <button
                              type="button"
                              disabled={busy === m.id}
                              onClick={() => {
                                if (window.confirm(`¿Quitarle el acceso a ${m.email}? Su sesión deja de valer de inmediato.`)) {
                                  void patch(m, { active: false }, `Acceso quitado a ${m.email}.`);
                                }
                              }}
                              className="h-10 rounded-xl border border-red-200 px-4 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-40"
                            >
                              Quitar acceso
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busy === m.id}
                              onClick={() => void patch(m, { active: true }, `Acceso devuelto a ${m.email}.`)}
                              className="h-10 rounded-xl border border-stone-300 px-4 text-sm font-medium text-stone-800 hover:bg-stone-50 disabled:opacity-40"
                            >
                              Devolver acceso
                            </button>
                          ))}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>

            {data.members.length === 0 && (
              <p className="mt-6 text-sm text-stone-600">
                Todavía no entra nadie con Google o con enlace por correo.
              </p>
            )}

            {data.pending.length > 0 && (
              <section className="mt-8">
                <h2 className="text-sm font-semibold text-stone-800">En la lista, todavía sin entrar</h2>
                <p className="mt-1 text-xs text-stone-500">
                  Entran como lector (solo miran) la primera vez; un owner les asigna rol y marcas aquí
                  (los de OWNER_EMAILS entran como owner).
                </p>
                <ul className="mt-2 flex flex-wrap gap-2 text-sm">
                  {data.pending.map((email) => (
                    <li
                      key={email}
                      className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-stone-300 px-3 py-1.5 text-stone-700"
                    >
                      <span className="break-all">{email}</span>
                      {data.pending_links?.[email] && (
                        <span className="w-full text-xs text-stone-500">{linkTrail(data.pending_links[email])}</span>
                      )}
                      <button
                        type="button"
                        onClick={() => void createLink(email)}
                        disabled={busy === `link:${email}`}
                        className="rounded-md border border-stone-300 bg-white px-2 py-1 text-xs font-medium text-stone-800 hover:bg-stone-50 disabled:opacity-50"
                      >
                        {busy === `link:${email}` ? "Creando…" : "Crear enlace de entrada"}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {link && (
              <section className="mt-4 rounded-xl border border-stone-300 bg-white p-4" aria-live="polite">
                <h2 className="text-sm font-semibold text-stone-800">Enlace de entrada para {link.email}</h2>
                <p className="mt-1 text-xs text-stone-600">
                  Sirve una sola vez y vence en {link.minutes} minutos. Mándaselo tú (WhatsApp o en persona): quien lo
                  abra entra como esa persona.
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <input
                    readOnly
                    value={link.url}
                    aria-label="Enlace de entrada"
                    onFocus={(e) => e.currentTarget.select()}
                    className="min-w-0 flex-1 rounded-md border border-stone-300 bg-stone-50 px-2 py-1.5 font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => void copyLink()}
                    className="rounded-md bg-stone-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-stone-800"
                  >
                    {copied ? "Copiado" : "Copiar"}
                  </button>
                </div>
              </section>
            )}

            <p className="mt-8 text-xs text-stone-500">
              Para dar acceso a alguien nuevo, agrega su correo a ALLOWED_EMAILS en las variables de
              entorno (Vercel) y vuelve a desplegar. Para quitarlo del todo, sácalo de la lista. Si el
              correo de entrada todavía no le llega a esa persona, crea aquí su enlace y mándaselo tú.
              Social Hub nunca crea cuentas fuera de la lista ni escribe contraseñas por nadie.
            </p>
          </>
        )}
      </main>
    </>
  );
}
