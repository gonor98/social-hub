"use client";

import { useEffect, useState } from "react";
import { PLATFORM_SPECS } from "../lib/platform-specs";
import type { BrandProfile, Platform, PostingWindow } from "../lib/types";

const PLATFORMS: Platform[] = ["instagram", "facebook", "tiktok", "youtube", "linkedin", "x"];
const DAY_LETTERS = ["D", "L", "M", "M", "J", "V", "S"];
const DAY_NAMES = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

interface Proposal {
  id: string;
  proposed: Record<string, unknown>;
  note: string;
  created_by: string;
  created_at: string | null;
}

const FIELD_LABELS: Record<string, string> = {
  voice: "Voz y tono",
  audience: "Público",
  pillars: "Pilares",
  banned_words: "Palabras prohibidas",
  required_data: "Datos obligatorios",
  base_hashtags: "Hashtags base",
  max_hashtags: "Máximo de hashtags",
  emojis: "Emojis",
  business_hours: "Horario de atención",
  timezone: "Zona horaria",
  posting_windows: "Ventanas de publicación",
  frequency: "Frecuencia por red",
  ai_disclosure_required: "Aviso de IA obligatorio",
  ai_disclosure_text: "Texto del aviso de IA",
};

const lines = (v: string[]) => v.join("\n");
const fromLines = (s: string) => s.split(/[\n,]/).map((x) => x.trim()).filter(Boolean);
const input = "mt-1 block w-full rounded-md border border-stone-300 px-3 py-2 text-sm text-stone-900";

/** Editor del perfil de una marca + propuestas de los agentes. */
export default function BrandProfileEditor({ brandId, brandName }: { brandId: string; brandName: string }) {
  const [profile, setProfile] = useState<BrandProfile | null>(null);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [text, setText] = useState({ pillars: "", banned: "", required: "", hashtags: "" });

  async function load() {
    setError("");
    try {
      const [p, q] = await Promise.all([
        fetch(`/api/brands/${brandId}/profile`, { cache: "no-store" }),
        fetch(`/api/brands/${brandId}/profile/proposals`, { cache: "no-store" }),
      ]);
      const pd = (await p.json()) as { profile?: BrandProfile; error?: string };
      if (!p.ok || !pd.profile) throw new Error(pd.error ?? `Error ${p.status}`);
      setProfile(pd.profile);
      setText({
        pillars: lines(pd.profile.pillars),
        banned: lines(pd.profile.banned_words),
        required: lines(pd.profile.required_data),
        hashtags: pd.profile.base_hashtags.join(" "),
      });
      const qd = (await q.json()) as { proposals?: Proposal[] };
      setProposals(qd.proposals ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar el perfil.");
    }
  }

  useEffect(() => {
    setProfile(null);
    setNotice("");
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brandId]);

  if (!profile) {
    return <p className="mt-4 text-sm text-stone-500">{error || "Cargando perfil…"}</p>;
  }

  const set = <K extends keyof BrandProfile>(k: K, v: BrandProfile[K]) => setProfile({ ...profile, [k]: v });

  function setWindow(platform: Platform, patch: Partial<PostingWindow> | null) {
    if (!profile) return;
    const current = profile.posting_windows[platform] ?? [];
    const first: PostingWindow = current[0] ?? { days: [1, 2, 3, 4, 5], start: "09:00", end: "19:00" };
    const next = patch === null ? [] : [{ ...first, ...patch }, ...current.slice(1)];
    set("posting_windows", { ...profile.posting_windows, [platform]: next });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!profile) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/brands/${brandId}/profile`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...profile,
          pillars: fromLines(text.pillars),
          banned_words: fromLines(text.banned),
          required_data: fromLines(text.required),
          base_hashtags: text.hashtags.split(/[\s,]+/).filter(Boolean),
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
      setNotice("Perfil guardado. Los candados ya usan estos datos.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar.");
    } finally {
      setSaving(false);
    }
  }

  async function decide(id: string, action: "apply" | "discard") {
    setError("");
    const res = await fetch(`/api/brands/${brandId}/profile/proposals/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) setError(data.error ?? `Error ${res.status}`);
    else setNotice(action === "apply" ? "Propuesta aplicada al perfil." : "Propuesta descartada.");
    await load();
  }

  return (
    <section className="mt-6 rounded-lg border border-stone-300 bg-white p-4">
      <h2 className="font-semibold">Perfil de {brandName}</h2>
      <p className="mt-1 text-xs text-stone-500">
        La IA escribe con esta voz y los candados revisan cada borrador con estas reglas. Solo tú guardas el perfil; los
        agentes solo proponen cambios.
      </p>
      {error && <p className="mt-3 rounded bg-red-50 px-3 py-2 text-sm text-red-900">{error}</p>}
      {notice && <p className="mt-3 rounded bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{notice}</p>}

      {proposals.length > 0 && (
        <div className="mt-4 rounded-md border border-violet-200 bg-violet-50 p-3">
          <h3 className="text-sm font-semibold text-violet-900">Propuestas de agentes ({proposals.length})</h3>
          {proposals.map((p) => (
            <div key={p.id} className="mt-2 rounded bg-white p-2 text-xs">
              <p className="text-stone-500">
                De {p.created_by} · {p.created_at ? new Date(p.created_at).toLocaleString("es-MX") : ""}
                {p.note ? ` · “${p.note}”` : ""}
              </p>
              <ul className="mt-1 space-y-0.5">
                {Object.entries(p.proposed).map(([k, v]) => (
                  <li key={k}>
                    <span className="font-medium">{FIELD_LABELS[k] ?? k}:</span>{" "}
                    <code className="break-all">{typeof v === "string" ? v : JSON.stringify(v)}</code>
                  </li>
                ))}
              </ul>
              <div className="mt-2 flex gap-2">
                <button type="button" onClick={() => void decide(p.id, "apply")} className="rounded bg-stone-900 px-3 py-1 text-white">
                  Aplicar
                </button>
                <button type="button" onClick={() => void decide(p.id, "discard")} className="rounded border border-stone-300 px-3 py-1">
                  Descartar
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <form onSubmit={save} className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="block text-sm font-medium text-stone-700">
          Voz y tono
          <textarea rows={3} value={profile.voice} onChange={(e) => set("voice", e.target.value)} className={input} placeholder="Cercana, clara, sin tecnicismos…" />
        </label>
        <label className="block text-sm font-medium text-stone-700">
          Público
          <textarea rows={3} value={profile.audience} onChange={(e) => set("audience", e.target.value)} className={input} placeholder="Quién nos lee y qué necesita" />
        </label>
        <label className="block text-sm font-medium text-stone-700">
          Pilares de contenido (uno por línea)
          <textarea rows={4} value={text.pillars} onChange={(e) => setText({ ...text, pillars: e.target.value })} className={input} />
        </label>
        <label className="block text-sm font-medium text-stone-700">
          Palabras prohibidas (una por línea)
          <textarea rows={4} value={text.banned} onChange={(e) => setText({ ...text, banned: e.target.value })} className={input} placeholder="gratis&#10;precio de planta" />
        </label>
        <label className="block text-sm font-medium text-stone-700">
          Datos obligatorios en cada post (p. ej. el único teléfono)
          <textarea rows={2} value={text.required} onChange={(e) => setText({ ...text, required: e.target.value })} className={input} placeholder="33 1801 3015" />
        </label>
        <div className="grid gap-3">
          <label className="block text-sm font-medium text-stone-700">
            Hashtags base
            <input value={text.hashtags} onChange={(e) => setText({ ...text, hashtags: e.target.value })} className={input} placeholder="#MiMarca #Guadalajara" />
          </label>
          <label className="block text-sm font-medium text-stone-700">
            Máximo de hashtags (vacío = lo recomendado por red)
            <input
              type="number"
              min={0}
              max={30}
              value={profile.max_hashtags ?? ""}
              onChange={(e) => set("max_hashtags", e.target.value === "" ? null : Number(e.target.value))}
              className={input}
            />
          </label>
        </div>
        <label className="block text-sm font-medium text-stone-700">
          Horario de atención
          <input value={profile.business_hours} onChange={(e) => set("business_hours", e.target.value)} className={input} placeholder="Lun a vie de 9 a 18 h" />
        </label>
        <label className="block text-sm font-medium text-stone-700">
          Zona horaria
          <input value={profile.timezone} onChange={(e) => set("timezone", e.target.value)} className={input} />
        </label>
        <div className="space-y-2 text-sm text-stone-700 sm:col-span-2">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={profile.emojis} onChange={(e) => set("emojis", e.target.checked)} />
            Usa emojis
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={profile.ai_disclosure_required}
              onChange={(e) => set("ai_disclosure_required", e.target.checked)}
            />
            Exigir aviso en lo que haga la IA
          </label>
          {profile.ai_disclosure_required && (
            <input value={profile.ai_disclosure_text} onChange={(e) => set("ai_disclosure_text", e.target.value)} className={input} />
          )}
        </div>

        <div className="sm:col-span-2">
          <h3 className="text-sm font-semibold text-stone-800">Por red: frecuencia objetivo y ventana de publicación</h3>
          <p className="text-xs text-stone-500">Posts por semana (0 = no publicar). Sin días marcados = cualquier día de 7 a 22 h.</p>
          <div className="mt-2 grid gap-2 lg:grid-cols-2">
            {PLATFORMS.map((platform) => {
              const w = profile.posting_windows[platform]?.[0];
              const extra = (profile.posting_windows[platform]?.length ?? 0) - 1;
              return (
                <div key={platform} className="rounded-md border border-stone-200 p-2 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="w-24 font-medium">{PLATFORM_SPECS[platform].label}</span>
                    <label className="flex items-center gap-1 text-xs">
                      <input
                        type="number"
                        min={0}
                        max={21}
                        value={profile.frequency[platform] ?? ""}
                        placeholder="—"
                        onChange={(e) =>
                          set("frequency", {
                            ...profile.frequency,
                            [platform]: e.target.value === "" ? undefined : Number(e.target.value),
                          })
                        }
                        className="w-16 rounded border border-stone-300 px-2 py-1"
                      />
                      por semana
                    </label>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1">
                    {DAY_LETTERS.map((letter, d) => {
                      const on = !!w?.days.includes(d);
                      return (
                        <button
                          key={d}
                          type="button"
                          aria-pressed={on}
                          aria-label={DAY_NAMES[d]}
                          onClick={() => {
                            const days = on ? (w?.days ?? []).filter((x) => x !== d) : [...(w?.days ?? []), d].sort();
                            setWindow(platform, days.length ? { days } : null);
                          }}
                          className={`h-7 w-7 rounded-full text-xs ${on ? "bg-stone-900 text-white" : "border border-stone-300 text-stone-600"}`}
                        >
                          {letter}
                        </button>
                      );
                    })}
                    {w && (
                      <span className="ml-1 flex items-center gap-1 text-xs">
                        <input type="time" value={w.start} onChange={(e) => setWindow(platform, { start: e.target.value })} className="rounded border border-stone-300 px-1" />
                        a
                        <input type="time" value={w.end} onChange={(e) => setWindow(platform, { end: e.target.value })} className="rounded border border-stone-300 px-1" />
                        {extra > 0 && <span className="text-stone-400">(+{extra} ventanas)</span>}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="sm:col-span-2">
          <button type="submit" disabled={saving} className="rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
            {saving ? "Guardando…" : "Guardar perfil"}
          </button>
        </div>
      </form>
    </section>
  );
}
