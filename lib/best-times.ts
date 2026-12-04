// Mejores horas para publicar, por marca y red. Funciones PURAS.
//
// Fuente propia: cada post publicado se convierte en una "observación" con
// el desempeño de su red ese día (alcance, o impresiones, del snapshot del día
// de publicación o del siguiente) dividido entre la mediana de esa red en la
// marca: 1.0 = un día normal, 1.5 = 50 % arriba. Es una señal APROXIMADA: la
// analítica de v1 guarda métricas por día y red, no por post. Cuando existan
// métricas por post, solo cambia observationsFromHistory().
//
// Sin datos (o con pocos) se usan valores por defecto: horarios que los
// estudios públicos de la industria (Sprout Social, Hootsuite y Later,
// 2024-2025) reportan como buenos, pasados a hora local de México. Los datos
// propios se mezclan con esos valores (encogimiento hacia el valor por
// defecto con peso K=3): con 20+ observaciones manda lo propio.

import { PLATFORM_SPECS } from "./platform-specs";
import { localParts, WEEKDAY_NAMES, hhmm } from "./tz";
import type { Platform, PostingWindow } from "./types";

export interface Observation {
  platform: Platform;
  at: string; // ISO del momento de publicación
  score: number; // relativo: 1 = día normal de esa red
}

export interface BestTimeSlot {
  weekday: number;
  hour: number;
  score: number;
  samples: number;
  label: string; // "jueves 12:00"
}

export interface BestTimesResult {
  platform: Platform;
  source: "propio" | "mezcla" | "por_defecto";
  sample: number;
  slots: BestTimeSlot[];
  /** Puntaje por día de la semana (0=domingo), el mejor horario de cada día. */
  days: { weekday: number; score: number; hour: number }[];
  note: string;
}

type Prior = [weekday: number, hour: number, score: number];

/** Horarios por defecto (hora local de México). Ver encabezado. */
export const DEFAULT_BEST_TIMES: Record<Platform, Prior[]> = {
  instagram: [[3, 11, 1.35], [2, 11, 1.3], [4, 12, 1.3], [4, 19, 1.25], [2, 19, 1.2], [3, 19, 1.2], [5, 11, 1.2], [1, 12, 1.1], [6, 10, 1.05], [0, 19, 1.0]],
  facebook: [[3, 9, 1.3], [2, 9, 1.25], [4, 10, 1.25], [3, 13, 1.2], [5, 9, 1.15], [4, 13, 1.15], [1, 10, 1.1]],
  tiktok: [[4, 19, 1.35], [2, 19, 1.3], [3, 20, 1.3], [5, 18, 1.25], [0, 20, 1.2], [6, 12, 1.15], [1, 20, 1.1]],
  youtube: [[4, 15, 1.3], [5, 15, 1.3], [6, 11, 1.25], [0, 11, 1.2], [3, 16, 1.15], [6, 16, 1.15]],
  linkedin: [[3, 9, 1.35], [2, 8, 1.3], [4, 8, 1.3], [2, 12, 1.2], [3, 12, 1.2], [4, 12, 1.15], [1, 9, 1.05]],
  x: [[3, 9, 1.3], [2, 9, 1.25], [4, 9, 1.25], [3, 12, 1.2], [1, 9, 1.15], [5, 9, 1.1]],
};

const K = 3;
const OWN_ENOUGH = 20;

/** Valor por defecto de una hora cualquiera (fuera de la tabla). */
export function priorScore(platform: Platform, weekday: number, hour: number): number {
  const hit = DEFAULT_BEST_TIMES[platform].find(([d, h]) => d === weekday && h === hour);
  if (hit) return hit[2];
  if (hour >= 8 && hour <= 21) return 0.8;
  if (hour === 7 || hour === 22) return 0.6;
  return 0.3;
}

function inWindows(windows: PostingWindow[] | undefined, weekday: number, hour: number): boolean {
  if (!windows || windows.length === 0) return true;
  const t = hhmm(hour);
  return windows.some((w) => w.days.includes(weekday) && t >= w.start && t < w.end);
}

function label(weekday: number, hour: number): string {
  return `${WEEKDAY_NAMES[weekday]} ${hhmm(hour)}`;
}

/**
 * Calcula las mejores horas de una red a partir de observaciones propias,
 * mezcladas con los valores por defecto y limitadas a las ventanas de
 * publicación de la marca (si las tiene).
 */
export function computeBestTimes(
  observations: Observation[],
  platform: Platform,
  opts: { tz: string; windows?: PostingWindow[]; top?: number }
): BestTimesResult {
  const own = observations.filter((o) => o.platform === platform && Number.isFinite(o.score));
  const buckets = new Map<string, { sum: number; n: number }>();
  for (const o of own) {
    const p = localParts(o.at, opts.tz);
    const key = `${p.weekday}|${p.hour}`;
    const b = buckets.get(key) ?? { sum: 0, n: 0 };
    b.sum += o.score;
    b.n += 1;
    buckets.set(key, b);
  }

  // Candidatos: horas de 7 a 22 de cada día, dentro de las ventanas.
  const candidates: BestTimeSlot[] = [];
  for (let weekday = 0; weekday < 7; weekday++) {
    for (let hour = 7; hour <= 22; hour++) {
      if (!inWindows(opts.windows, weekday, hour)) continue;
      const b = buckets.get(`${weekday}|${hour}`);
      const prior = priorScore(platform, weekday, hour);
      const score = b ? (b.sum + K * prior) / (b.n + K) : prior;
      candidates.push({ weekday, hour, score: Math.round(score * 100) / 100, samples: b?.n ?? 0, label: label(weekday, hour) });
    }
  }
  // Ventanas que no caen entre 7 y 22 h: se respetan igual.
  if (candidates.length === 0 && opts.windows) {
    for (const w of opts.windows) {
      const hour = Number(w.start.slice(0, 2));
      for (const weekday of w.days) {
        candidates.push({ weekday, hour, score: priorScore(platform, weekday, hour), samples: 0, label: label(weekday, hour) });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score || b.samples - a.samples || a.weekday - b.weekday || a.hour - b.hour);
  const days: BestTimesResult["days"] = [];
  for (let weekday = 0; weekday < 7; weekday++) {
    const best = candidates.find((c) => c.weekday === weekday);
    if (best) days.push({ weekday, score: best.score, hour: best.hour });
  }

  const sample = own.length;
  const source = sample === 0 ? "por_defecto" : sample >= OWN_ENOUGH ? "propio" : "mezcla";
  const spec = PLATFORM_SPECS[platform];
  const note =
    source === "por_defecto"
      ? `Sin publicaciones medidas en ${spec.label}: horarios por defecto de estudios de la industria, en hora de México.`
      : source === "mezcla"
        ? `${sample} publicaciones medidas en ${spec.label}: se mezclan con los horarios por defecto hasta tener ${OWN_ENOUGH}.`
        : `${sample} publicaciones medidas en ${spec.label}: horarios calculados con datos propios.`;

  return { platform, source, sample, slots: candidates.slice(0, opts.top ?? 5), days, note };
}

export interface PublishedPostLite {
  id: string;
  platforms: Platform[];
  published_at: string;
  text?: string;
}

export interface SnapshotLite {
  platform: string;
  date: string; // YYYY-MM-DD
  reach: number | null;
  impressions: number | null;
}

export interface PostPerformance {
  post_id: string;
  platform: Platform;
  at: string;
  value: number;
  /** value / mediana de la red en la marca. 1 = normal. */
  relative: number;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function snapshotValue(s: SnapshotLite): number | null {
  const v = s.reach ?? s.impressions;
  return v === null || v === undefined ? null : Number(v);
}

function ymdUtc(iso: string): string {
  return new Date(iso).toISOString().slice(0, 10);
}

function nextYmd(ymd: string): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Desempeño estimado de cada post publicado (ver encabezado). */
export function postPerformance(posts: PublishedPostLite[], snapshots: SnapshotLite[]): PostPerformance[] {
  const byKey = new Map<string, number>();
  const perPlatform = new Map<string, number[]>();
  for (const s of snapshots) {
    const v = snapshotValue(s);
    if (v === null || !Number.isFinite(v)) continue;
    const date = String(s.date).slice(0, 10);
    byKey.set(`${s.platform}|${date}`, v);
    perPlatform.set(s.platform, [...(perPlatform.get(s.platform) ?? []), v]);
  }
  const out: PostPerformance[] = [];
  for (const post of posts) {
    if (!post.published_at) continue;
    const day = ymdUtc(post.published_at);
    for (const platform of post.platforms) {
      const value = byKey.get(`${platform}|${day}`) ?? byKey.get(`${platform}|${nextYmd(day)}`);
      const med = median(perPlatform.get(platform) ?? []);
      if (value === undefined || med <= 0) continue;
      out.push({
        post_id: post.id,
        platform,
        at: post.published_at,
        value,
        relative: Math.round((value / med) * 100) / 100,
      });
    }
  }
  return out;
}

export function observationsFromHistory(posts: PublishedPostLite[], snapshots: SnapshotLite[]): Observation[] {
  return postPerformance(posts, snapshots).map((p) => ({ platform: p.platform, at: p.at, score: p.relative }));
}

/** Mejor hora (local) para un día de la semana, según el resultado. */
export function bestHourFor(result: BestTimesResult, weekday: number): number {
  return result.days.find((d) => d.weekday === weekday)?.hour ?? result.slots[0]?.hour ?? 12;
}

/** Puntaje del día de la semana (0 si la marca no publica ese día). */
export function dayScore(result: BestTimesResult, weekday: number): number {
  return result.days.find((d) => d.weekday === weekday)?.score ?? 0;
}
