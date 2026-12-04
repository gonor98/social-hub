// Reciclaje: posts publicados hace más de 60 días que funcionaron mejor que
// el promedio de su red en la marca. Función PURA para elegir candidatos; la
// creación del borrador nuevo vive en lib/recycle-run.ts.

import type { PostPerformance, PublishedPostLite } from "./best-times";
import type { Platform } from "./types";

export const RECYCLE_MIN_AGE_DAYS = 60;

export interface RecycleCandidate {
  post_id: string;
  platform: Platform;
  text: string;
  published_at: string;
  age_days: number;
  /** Rendimiento / promedio de la red en la marca (1 = promedio). */
  vs_average: number;
  value: number;
}

export function findRecycleCandidates(
  performance: PostPerformance[],
  posts: PublishedPostLite[],
  alreadyRecycled: string[],
  nowIso: string,
  opts: { minAgeDays?: number; limit?: number } = {}
): RecycleCandidate[] {
  const minAge = opts.minAgeDays ?? RECYCLE_MIN_AGE_DAYS;
  const now = Date.parse(nowIso);
  const byId = new Map(posts.map((p) => [p.id, p] as const));
  const recycled = new Set(alreadyRecycled);

  const sums: Record<string, { total: number; n: number }> = {};
  for (const p of performance) {
    const s = sums[p.platform] ?? { total: 0, n: 0 };
    s.total += p.value;
    s.n += 1;
    sums[p.platform] = s;
  }

  const seen = new Set<string>();
  const out: RecycleCandidate[] = [];
  for (const p of performance) {
    const post = byId.get(p.post_id);
    if (!post || recycled.has(p.post_id) || seen.has(p.post_id)) continue;
    const age = Math.floor((now - Date.parse(post.published_at)) / 86_400_000);
    const s = sums[p.platform];
    // Con menos de 3 posts medidos en la red no hay promedio que valga.
    if (age < minAge || !s || s.n < 3) continue;
    const avg = s.total / s.n;
    if (avg <= 0 || p.value <= avg) continue;
    seen.add(p.post_id);
    out.push({
      post_id: p.post_id,
      platform: p.platform,
      text: post.text ?? "",
      published_at: post.published_at,
      age_days: age,
      vs_average: Math.round((p.value / avg) * 100) / 100,
      value: p.value,
    });
  }
  return out.sort((a, b) => b.vs_average - a.vs_average).slice(0, opts.limit ?? 10);
}
