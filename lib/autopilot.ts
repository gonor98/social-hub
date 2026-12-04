// Planeación del autopiloto y huecos del calendario. Funciones PURAS.
//
// El código decide QUÉ red, QUÉ día, A QUÉ hora y CON QUÉ pilar; el modelo
// (o la plantilla) solo redacta. Reglas:
// - Cuántas piezas por red: frecuencia objetivo del perfil (posts/semana)
//   prorrateada a los días pedidos (DEFAULT_FREQUENCY si la marca no la fijó).
// - Qué días: los de mejor puntaje según las mejores horas, separando las
//   piezas de una misma red y saltando los días que ya tienen algo en esa red
//   (anti-repetición). Las fechas especiales de México suben de puntaje.
// - A qué hora: la mejor hora de ese día de la semana (lib/best-times.ts),
//   dentro de las ventanas de publicación de la marca.
// - Pilares: en rotación, para no repetir el mismo tema seguido.

import { bestHourFor, dayScore, type BestTimesResult } from "./best-times";
import { DEFAULT_FREQUENCY, PLATFORM_SPECS } from "./platform-specs";
import { addDays, hhmm, localParts, weekdayOf, WEEKDAY_NAMES, zonedToUtcIso } from "./tz";
import { stableHash } from "./ai/templates";
import type { SpecialDate } from "./fechas-mx";
import type { BrandProfile, Platform, PostKind } from "./types";

export interface PlanSlot {
  slot: number;
  platform: Platform;
  date: string; // YYYY-MM-DD local de la marca
  hour: number;
  at: string; // ISO UTC
  pillar: string | null;
  special: SpecialDate | null;
  kind: PostKind;
  cta: string;
  reason: string;
}

export interface PlanOptions {
  startDate: string;
  days: number;
  platforms: Platform[];
  profile: BrandProfile;
  bestTimes: Partial<Record<Platform, BestTimesResult>>;
  specialDates: SpecialDate[];
  /** "plataforma|YYYY-MM-DD" que ya tienen post: no se repiten. */
  occupied: string[];
  nowIso: string;
  /** Piezas exactas por red (para huecos); si falta, sale de la frecuencia. */
  counts?: Partial<Record<Platform, number>>;
  maxSlots?: number;
}

export function weeklyTarget(profile: BrandProfile, platform: Platform): number {
  return profile.frequency[platform] ?? DEFAULT_FREQUENCY[platform];
}

function dateLabel(ymd: string, hour: number): string {
  const [, m, d] = ymd.split("-").map(Number);
  const months = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  return `${WEEKDAY_NAMES[weekdayOf(ymd)]} ${d} ${months[m - 1]}, ${hhmm(hour)}`;
}

/** Piezas para N días con una frecuencia semanal f (mínimo 1 si f > 0). */
export function targetCount(perWeek: number, days: number): number {
  return perWeek > 0 ? Math.max(1, Math.round((perWeek * days) / 7)) : 0;
}

export function slotWhen(s: Pick<PlanSlot, "date" | "hour">): string {
  return dateLabel(s.date, s.hour);
}

export function planSlots(opts: PlanOptions): PlanSlot[] {
  const tz = opts.profile.timezone;
  const days = Math.max(1, Math.min(31, Math.floor(opts.days)));
  const dates = Array.from({ length: days }, (_, i) => addDays(opts.startDate, i));
  const specialByDate = new Map(opts.specialDates.map((s) => [s.date, s] as const));
  const occupied = new Set(opts.occupied);
  const nowMs = Date.parse(opts.nowIso) + 30 * 60_000;
  const raw: Omit<PlanSlot, "slot" | "pillar">[] = [];

  for (const platform of opts.platforms) {
    const best = opts.bestTimes[platform];
    if (!best) continue;
    const count = opts.counts?.[platform] ?? targetCount(weeklyTarget(opts.profile, platform), days);
    if (count <= 0) continue;

    const candidates = dates
      .map((date) => {
        const weekday = weekdayOf(date);
        const hour = bestHourFor(best, weekday);
        const base = dayScore(best, weekday);
        return {
          date,
          hour,
          at: zonedToUtcIso(date, hour, 0, tz),
          score: base > 0 ? base + (specialByDate.has(date) ? 0.6 : 0) : 0,
        };
      })
      .filter((c) => c.score > 0 && !occupied.has(`${platform}|${c.date}`) && Date.parse(c.at) > nowMs)
      .sort((a, b) => b.score - a.score || a.date.localeCompare(b.date));

    const picked: typeof candidates = [];
    const spacing = count <= Math.ceil(candidates.length / 2);
    for (const c of candidates) {
      if (picked.length >= count) break;
      if (spacing && picked.some((p) => Math.abs(Date.parse(p.date) - Date.parse(c.date)) <= 86_400_000)) continue;
      picked.push(c);
    }
    for (const c of candidates) {
      if (picked.length >= count) break;
      if (!picked.includes(c)) picked.push(c);
    }

    const spec = PLATFORM_SPECS[platform];
    for (const c of picked) {
      raw.push({
        platform,
        date: c.date,
        hour: c.hour,
        at: c.at,
        special: specialByDate.get(c.date) ?? null,
        kind: spec.defaultKind,
        cta: spec.cta[stableHash(`${c.date}|${platform}`) % spec.cta.length],
        reason: `${dateLabel(c.date, c.hour)} · horario ${best.source === "por_defecto" ? "por defecto" : `${best.source} (${best.sample} medidos)`}`,
      });
    }
  }

  raw.sort((a, b) => a.at.localeCompare(b.at) || a.platform.localeCompare(b.platform));
  const pillars = opts.profile.pillars;
  const offset = pillars.length ? stableHash(opts.startDate) % pillars.length : 0;
  return raw.slice(0, opts.maxSlots ?? 60).map((s, i) => ({
    ...s,
    slot: i + 1,
    pillar: pillars.length ? pillars[(offset + i) % pillars.length] : null,
  }));
}

// ---------------------------------------------------------------------------
// Huecos del calendario
// ---------------------------------------------------------------------------

export interface CalendarPostLite {
  brand_id: string;
  platforms: Platform[];
  /** scheduled_at o published_at (ISO). */
  at: string | null;
}

export interface GapSuggestion {
  brand_id: string;
  platform: Platform;
  date: string;
  at: string;
  reason: string;
}

/**
 * Para una marca, cuenta lo que hay por red y por semana (bloques de 7 días
 * desde `from`) y propone fechas para lo que falta según la frecuencia
 * objetivo. Solo sugiere: no crea nada.
 */
export function suggestGaps(opts: {
  brandId: string;
  profile: BrandProfile;
  from: string;
  to: string;
  posts: CalendarPostLite[];
  bestTimes: Partial<Record<Platform, BestTimesResult>>;
  platforms: Platform[];
  nowIso: string;
}): GapSuggestion[] {
  const tz = opts.profile.timezone;
  const out: GapSuggestion[] = [];
  const occupied: string[] = [];
  const byWeekPlatform = new Map<string, number>();
  for (const p of opts.posts) {
    if (p.brand_id !== opts.brandId || !p.at) continue;
    const ymd = localParts(p.at, tz).ymd;
    for (const platform of p.platforms) {
      occupied.push(`${platform}|${ymd}`);
      const week = Math.floor((Date.parse(ymd) - Date.parse(opts.from)) / (7 * 86_400_000));
      const key = `${week}|${platform}`;
      byWeekPlatform.set(key, (byWeekPlatform.get(key) ?? 0) + 1);
    }
  }
  const totalDays = Math.round((Date.parse(opts.to) - Date.parse(opts.from)) / 86_400_000) + 1;
  for (let week = 0; week * 7 < totalDays; week++) {
    const start = addDays(opts.from, week * 7);
    const len = Math.min(7, totalDays - week * 7);
    const counts: Partial<Record<Platform, number>> = {};
    for (const platform of opts.platforms) {
      const target = Math.round((weeklyTarget(opts.profile, platform) * len) / 7);
      counts[platform] = Math.max(0, target - (byWeekPlatform.get(`${week}|${platform}`) ?? 0));
    }
    const slots = planSlots({
      startDate: start,
      days: len,
      platforms: opts.platforms,
      profile: opts.profile,
      bestTimes: opts.bestTimes,
      specialDates: [],
      occupied,
      nowIso: opts.nowIso,
      counts,
    });
    for (const s of slots) {
      out.push({
        brand_id: opts.brandId,
        platform: s.platform,
        date: s.date,
        at: s.at,
        reason: `Faltan posts de ${PLATFORM_SPECS[s.platform].label} para la frecuencia objetivo (${weeklyTarget(opts.profile, s.platform)}/semana). Mejor hora: ${s.reason}.`,
      });
    }
  }
  return out;
}
