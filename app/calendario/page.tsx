"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import Nav from "../../components/Nav";
import StatusBadge from "../../components/StatusBadge";
import { AiBadge } from "../../components/GuardrailBadge";
import { PLATFORM_SPECS } from "../../lib/platform-specs";
import { addDays, DEFAULT_TZ, localParts, weekdayOf, zonedToUtcIso } from "../../lib/tz";
import type { Platform } from "../../lib/types";

interface BrandLite {
  id: string;
  name: string;
  color: string;
  timezone: string;
}

interface Item {
  id: string;
  brand_id: string;
  brand_name: string;
  color: string;
  platforms: Platform[];
  kind: string;
  status: string;
  approved: boolean;
  at: string;
  date: string;
  time: string;
  text: string;
  ai_generated: boolean;
  ai_provider: string | null;
  guardrail_score: number | null;
  blocking: boolean;
}

interface Gap {
  brand_id: string;
  platform: Platform;
  date: string;
  at: string;
  reason: string;
}

interface CalendarData {
  brands: BrandLite[];
  items: Item[];
  undated: Item[];
  gaps: Gap[];
}

const PLATFORMS: Platform[] = ["instagram", "facebook", "tiktok", "youtube", "linkedin", "x"];
const WEEK = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** Lunes de la semana de una fecha. */
function mondayOf(ymd: string): string {
  return addDays(ymd, -((weekdayOf(ymd) + 6) % 7));
}

function rangeFor(view: "semana" | "mes", anchor: string): { from: string; to: string } {
  if (view === "semana") {
    const from = mondayOf(anchor);
    return { from, to: addDays(from, 6) };
  }
  const first = `${anchor.slice(0, 7)}-01`;
  const [y, m] = anchor.split("-").map(Number);
  const last = addDays(`${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}-01`, -1);
  const from = mondayOf(first);
  const to = addDays(mondayOf(last), 6);
  return { from, to };
}

function dayLabel(ymd: string): string {
  const [, m, d] = ymd.split("-").map(Number);
  return `${d} ${MONTHS[m - 1].slice(0, 3)}`;
}

export default function CalendarioPage() {
  const today = localParts(new Date(), DEFAULT_TZ).ymd;
  const [view, setView] = useState<"semana" | "mes">("semana");
  const [anchor, setAnchor] = useState(today);
  const [brandId, setBrandId] = useState("");
  const [platform, setPlatform] = useState("");
  const [status, setStatus] = useState("");
  const [showGaps, setShowGaps] = useState(true);
  const [data, setData] = useState<CalendarData | null>(null);
  const [allBrands, setAllBrands] = useState<BrandLite[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [moving, setMoving] = useState<{ item: Item; value: string } | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);

  const { from, to } = useMemo(() => rangeFor(view, anchor), [view, anchor]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const q = new URLSearchParams({ from, to });
      if (brandId) q.set("brand_id", brandId);
      if (platform) q.set("platform", platform);
      if (status) q.set("status", status);
      if (!showGaps) q.set("gaps", "0");
      const res = await fetch(`/api/calendar?${q.toString()}`, { cache: "no-store" });
      const d = (await res.json()) as CalendarData & { error?: string };
      if (!res.ok) throw new Error(d.error ?? `Error ${res.status}`);
      setData(d);
      if (!brandId) setAllBrands(d.brands);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar el calendario.");
    } finally {
      setLoading(false);
    }
  }, [from, to, brandId, platform, status, showGaps]);

  useEffect(() => {
    void load();
  }, [load]);

  const days = useMemo(() => {
    const out: string[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
    return out;
  }, [from, to]);

  const byDay = useMemo(() => {
    const m = new Map<string, Item[]>();
    for (const i of data?.items ?? []) m.set(i.date, [...(m.get(i.date) ?? []), i]);
    return m;
  }, [data]);

  const gapsByDay = useMemo(() => {
    const m = new Map<string, Gap[]>();
    for (const g of data?.gaps ?? []) m.set(g.date, [...(m.get(g.date) ?? []), g]);
    return m;
  }, [data]);

  const brandOf = (id: string) => (data?.brands ?? allBrands).find((b) => b.id === id);

  /** Solo cambia la fecha PROPUESTA de un borrador: no aprueba ni programa. */
  async function moveDraft(item: Item, iso: string) {
    setError("");
    setNotice("");
    const res = await fetch(`/api/posts/${item.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scheduled_at: iso }),
    });
    const d = (await res.json()) as { error?: string };
    if (!res.ok) setError(d.error ?? `Error ${res.status}`);
    else setNotice("Fecha propuesta cambiada. Sigue siendo borrador: apruébalo en la Cola.");
    setMoving(null);
    await load();
  }

  function dropOn(day: string) {
    const item = data?.items.find((i) => i.id === dragId) ?? data?.undated.find((i) => i.id === dragId);
    setDragId(null);
    if (!item || item.status !== "draft") return;
    const tz = brandOf(item.brand_id)?.timezone ?? DEFAULT_TZ;
    const [h, m] = (item.time || "11:00").split(":").map(Number);
    void moveDraft(item, zonedToUtcIso(day, h, m, tz));
  }

  function shift(n: number) {
    setAnchor(view === "semana" ? addDays(anchor, 7 * n) : (() => {
      const [y, m] = anchor.split("-").map(Number);
      const mm = m + n;
      const year = y + Math.floor((mm - 1) / 12);
      const month = ((mm - 1) % 12 + 12) % 12 + 1;
      return `${year}-${String(month).padStart(2, "0")}-01`;
    })());
  }

  const title =
    view === "semana"
      ? `Semana del ${dayLabel(from)} al ${dayLabel(to)}`
      : `${MONTHS[Number(anchor.slice(5, 7)) - 1]} ${anchor.slice(0, 4)}`;

  function ItemCard({ item, compact = false }: { item: Item; compact?: boolean }) {
    const draggable = item.status === "draft";
    return (
      <div
        draggable={draggable}
        onDragStart={() => setDragId(item.id)}
        className={`rounded border-l-4 bg-white p-1.5 text-xs shadow-sm ${draggable ? "cursor-grab" : ""}`}
        style={{ borderLeftColor: item.color }}
        title={item.text}
      >
        <div className="flex flex-wrap items-center gap-1">
          <span className="font-semibold">{item.time}</span>
          <span className="text-stone-500">{item.platforms.map((p) => PLATFORM_SPECS[p].label).join(", ") || "sin red"}</span>
        </div>
        {!compact && (
          <>
            <p className="mt-0.5 line-clamp-2 text-stone-700">{item.text || "(sin texto)"}</p>
            <div className="mt-1 flex flex-wrap items-center gap-1">
              <StatusBadge status={item.status} />
              {item.ai_generated && <AiBadge provider={item.ai_provider} />}
              {item.guardrail_score !== null && (
                <span className={`rounded-full px-1.5 text-[10px] ${item.blocking ? "bg-red-100 text-red-900" : "bg-stone-100 text-stone-700"}`}>
                  {item.guardrail_score}/10
                </span>
              )}
              {draggable && (
                <button
                  type="button"
                  onClick={() => setMoving({ item, value: `${item.date || addDays(today, 1)}T${item.time || "11:00"}` })}
                  className="rounded border border-stone-300 px-1.5 text-[10px]"
                >
                  Mover
                </button>
              )}
            </div>
          </>
        )}
      </div>
    );
  }

  function GapCard({ gap }: { gap: Gap }) {
    const b = brandOf(gap.brand_id);
    const time = localParts(gap.at, b?.timezone ?? DEFAULT_TZ);
    return (
      <Link
        href={`/autopiloto?brand=${gap.brand_id}`}
        className="block rounded border border-dashed p-1 text-[11px] text-stone-500 hover:bg-stone-50"
        style={{ borderColor: b?.color ?? "#a8a29e" }}
        title={gap.reason}
      >
        Hueco: {PLATFORM_SPECS[gap.platform].label} {String(time.hour).padStart(2, "0")}:00 · {b?.name}
      </Link>
    );
  }

  return (
    <div>
      <Nav />
      <main className="mx-auto max-w-6xl px-4 py-6">
        <h1 className="text-2xl font-bold">Calendario</h1>
        <p className="mt-1 text-sm text-stone-600">
          Todas las marcas en su color. Arrastra un borrador (o usa “Mover”) para cambiar su fecha propuesta: eso no lo
          aprueba ni lo programa.
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
          <div className="flex rounded-md border border-stone-300">
            {(["semana", "mes"] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setView(v)}
                className={`px-3 py-1.5 ${view === v ? "bg-stone-900 text-white" : "bg-white"}`}
              >
                {v === "semana" ? "Semana" : "Mes"}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => shift(-1)} className="rounded-md border border-stone-300 bg-white px-3 py-1.5" aria-label="Anterior">
            ◀
          </button>
          <button type="button" onClick={() => setAnchor(today)} className="rounded-md border border-stone-300 bg-white px-3 py-1.5">
            Hoy
          </button>
          <button type="button" onClick={() => shift(1)} className="rounded-md border border-stone-300 bg-white px-3 py-1.5" aria-label="Siguiente">
            ▶
          </button>
          <span className="font-semibold capitalize">{title}</span>
        </div>

        <div className="mt-3 flex flex-wrap gap-2 text-sm">
          <select value={brandId} onChange={(e) => setBrandId(e.target.value)} className="rounded-md border border-stone-300 bg-white px-2 py-1.5">
            <option value="">Todas las marcas</option>
            {allBrands.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          <select value={platform} onChange={(e) => setPlatform(e.target.value)} className="rounded-md border border-stone-300 bg-white px-2 py-1.5">
            <option value="">Todas las redes</option>
            {PLATFORMS.map((p) => (
              <option key={p} value={p}>
                {PLATFORM_SPECS[p].label}
              </option>
            ))}
          </select>
          <select value={status} onChange={(e) => setStatus(e.target.value)} className="rounded-md border border-stone-300 bg-white px-2 py-1.5">
            <option value="">Todos los estados</option>
            <option value="draft">Borradores</option>
            <option value="scheduled">Programados</option>
            <option value="published">Publicados</option>
            <option value="failed">Fallidos</option>
          </select>
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={showGaps} onChange={(e) => setShowGaps(e.target.checked)} />
            Huecos sugeridos
          </label>
        </div>

        {allBrands.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-3 text-xs text-stone-600">
            {allBrands.map((b) => (
              <span key={b.id} className="flex items-center gap-1">
                <span className="inline-block h-3 w-3 rounded-full" style={{ background: b.color }} />
                {b.name}
              </span>
            ))}
          </div>
        )}

        {error && <p className="mt-3 rounded bg-red-50 px-3 py-2 text-sm text-red-900">{error}</p>}
        {notice && <p className="mt-3 rounded bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{notice}</p>}
        {loading && <p className="mt-3 text-sm text-stone-500">Cargando…</p>}

        {moving && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-md border border-stone-300 bg-white p-3 text-sm">
            <span>Nueva fecha propuesta para “{moving.item.text.slice(0, 40)}…”</span>
            <input
              type="datetime-local"
              value={moving.value}
              onChange={(e) => setMoving({ ...moving, value: e.target.value })}
              className="rounded border border-stone-300 px-2 py-1"
            />
            <button
              type="button"
              onClick={() => {
                const [d, t] = moving.value.split("T");
                const [h, m] = (t ?? "11:00").split(":").map(Number);
                const tz = brandOf(moving.item.brand_id)?.timezone ?? DEFAULT_TZ;
                void moveDraft(moving.item, zonedToUtcIso(d, h, m, tz));
              }}
              className="rounded bg-stone-900 px-3 py-1 text-white"
            >
              Guardar fecha
            </button>
            <button type="button" onClick={() => setMoving(null)} className="rounded border border-stone-300 px-3 py-1">
              Cancelar
            </button>
          </div>
        )}

        {view === "semana" ? (
          <div className="mt-4 grid gap-2 md:grid-cols-7">
            {days.map((d, i) => (
              <section
                key={d}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => dropOn(d)}
                className={`min-h-[6rem] rounded-lg border p-2 ${d === today ? "border-stone-900 bg-stone-50" : "border-stone-300 bg-white"}`}
              >
                <h2 className="text-xs font-semibold text-stone-600">
                  {WEEK[i]} {dayLabel(d)}
                </h2>
                <div className="mt-1 space-y-1">
                  {(byDay.get(d) ?? []).map((item) => (
                    <ItemCard key={item.id} item={item} />
                  ))}
                  {showGaps && (gapsByDay.get(d) ?? []).map((g, n) => <GapCard key={`${g.brand_id}-${g.platform}-${n}`} gap={g} />)}
                </div>
              </section>
            ))}
          </div>
        ) : (
          <>
            <div className="mt-4 grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-stone-500">
              {WEEK.map((w) => (
                <div key={w}>{w}</div>
              ))}
            </div>
            <div className="mt-1 grid grid-cols-7 gap-1">
              {days.map((d) => {
                const list = byDay.get(d) ?? [];
                const gaps = gapsByDay.get(d) ?? [];
                const inMonth = d.slice(0, 7) === anchor.slice(0, 7);
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setSelectedDay(d)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => dropOn(d)}
                    className={`min-h-[4rem] rounded border p-1 text-left align-top ${
                      d === today ? "border-stone-900" : "border-stone-200"
                    } ${inMonth ? "bg-white" : "bg-stone-50 text-stone-400"} ${selectedDay === d ? "ring-2 ring-stone-400" : ""}`}
                  >
                    <span className="text-[11px] font-semibold">{Number(d.slice(8))}</span>
                    <span className="mt-0.5 flex flex-wrap gap-0.5">
                      {list.slice(0, 6).map((i) => (
                        <span
                          key={i.id}
                          className={`inline-block h-2 w-2 rounded-full ${i.status === "draft" ? "opacity-60" : ""}`}
                          style={{ background: i.color }}
                        />
                      ))}
                      {list.length > 6 && <span className="text-[10px]">+{list.length - 6}</span>}
                    </span>
                    {showGaps && gaps.length > 0 && <span className="block text-[10px] text-stone-400">{gaps.length} hueco{gaps.length > 1 ? "s" : ""}</span>}
                  </button>
                );
              })}
            </div>
            {selectedDay && (
              <section className="mt-3 rounded-lg border border-stone-300 bg-white p-3">
                <h2 className="text-sm font-semibold">{dayLabel(selectedDay)}</h2>
                <div className="mt-2 space-y-1">
                  {(byDay.get(selectedDay) ?? []).map((item) => (
                    <ItemCard key={item.id} item={item} />
                  ))}
                  {showGaps && (gapsByDay.get(selectedDay) ?? []).map((g, n) => <GapCard key={`${g.brand_id}-${n}`} gap={g} />)}
                  {(byDay.get(selectedDay) ?? []).length === 0 && (gapsByDay.get(selectedDay) ?? []).length === 0 && (
                    <p className="text-xs text-stone-500">Nada este día.</p>
                  )}
                </div>
              </section>
            )}
          </>
        )}

        {data && data.undated.length > 0 && (
          <section className="mt-6">
            <h2 className="text-sm font-semibold">Borradores sin fecha ({data.undated.length})</h2>
            <p className="text-xs text-stone-500">Arrástralos a un día o usa “Mover”.</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {data.undated.map((item) => (
                <ItemCard key={item.id} item={item} />
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
