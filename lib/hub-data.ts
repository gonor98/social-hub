// Lecturas de la base para multimarca e IA (solo servidor). Normaliza fechas
// y JSON porque cada controlador (Neon, pg, pglite) los devuelve distinto.

import { computeBestTimes, observationsFromHistory, type BestTimesResult, type PublishedPostLite, type SnapshotLite } from "./best-times";
import { rowToProfile } from "./brand-profile";
import { isPlatform } from "./platform-specs";
import { addDays } from "./tz";
import type { Sql } from "./db";
import type { BrandProfile, Platform } from "./types";

export function iso(v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function jsonArray(v: unknown): unknown[] {
  if (Array.isArray(v)) return v;
  if (typeof v === "string") {
    try {
      const parsed: unknown = JSON.parse(v);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

export interface BrandLite {
  id: string;
  name: string;
  color: string;
}

export async function loadBrand(sql: Sql, brandId: string): Promise<BrandLite | null> {
  const rows = await sql`SELECT id, name, color FROM brands WHERE id = ${brandId}`;
  return rows[0] ? { id: String(rows[0].id), name: String(rows[0].name), color: String(rows[0].color) } : null;
}

export async function loadBrands(sql: Sql): Promise<BrandLite[]> {
  const rows = await sql`SELECT id, name, color FROM brands ORDER BY created_at ASC`;
  return rows.map((r) => ({ id: String(r.id), name: String(r.name), color: String(r.color) }));
}

export async function loadProfile(sql: Sql, brandId: string): Promise<BrandProfile> {
  const rows = await sql`SELECT * FROM brand_profiles WHERE brand_id = ${brandId}`;
  return rowToProfile(brandId, rows[0]);
}

export async function saveProfile(sql: Sql, p: BrandProfile): Promise<BrandProfile> {
  const rows = await sql`
    INSERT INTO brand_profiles (brand_id, voice, audience, pillars, banned_words, required_data,
      base_hashtags, max_hashtags, emojis, business_hours, timezone, posting_windows, frequency,
      ai_disclosure_required, ai_disclosure_text, updated_at)
    VALUES (${p.brand_id}, ${p.voice}, ${p.audience}, ${JSON.stringify(p.pillars)}::jsonb,
      ${JSON.stringify(p.banned_words)}::jsonb, ${JSON.stringify(p.required_data)}::jsonb,
      ${JSON.stringify(p.base_hashtags)}::jsonb, ${p.max_hashtags}, ${p.emojis}, ${p.business_hours},
      ${p.timezone}, ${JSON.stringify(p.posting_windows)}::jsonb, ${JSON.stringify(p.frequency)}::jsonb,
      ${p.ai_disclosure_required}, ${p.ai_disclosure_text}, now())
    ON CONFLICT (brand_id) DO UPDATE SET
      voice = EXCLUDED.voice, audience = EXCLUDED.audience, pillars = EXCLUDED.pillars,
      banned_words = EXCLUDED.banned_words, required_data = EXCLUDED.required_data,
      base_hashtags = EXCLUDED.base_hashtags, max_hashtags = EXCLUDED.max_hashtags,
      emojis = EXCLUDED.emojis, business_hours = EXCLUDED.business_hours, timezone = EXCLUDED.timezone,
      posting_windows = EXCLUDED.posting_windows, frequency = EXCLUDED.frequency,
      ai_disclosure_required = EXCLUDED.ai_disclosure_required,
      ai_disclosure_text = EXCLUDED.ai_disclosure_text, updated_at = now()
    RETURNING *
  `;
  return rowToProfile(p.brand_id, rows[0]);
}

export interface AccountLite {
  id: string;
  platform: Platform;
  status: string;
}

export async function loadAccounts(sql: Sql, brandId: string): Promise<AccountLite[]> {
  const rows = await sql`SELECT id, platform, status FROM social_accounts WHERE brand_id = ${brandId}`;
  return rows
    .filter((r) => isPlatform(r.platform))
    .map((r) => ({ id: String(r.id), platform: r.platform as Platform, status: String(r.status) }));
}

/** Redes de un post: las de sus cuentas, o su red objetivo si no tiene cuentas. */
export function platformsOf(
  row: { account_ids?: unknown; target_platform?: unknown },
  accounts: { id: string; platform: Platform }[]
): Platform[] {
  const ids = jsonArray(row.account_ids).map(String);
  const out = accounts.filter((a) => ids.includes(a.id)).map((a) => a.platform);
  if (isPlatform(row.target_platform) && !out.includes(row.target_platform)) out.push(row.target_platform);
  return Array.from(new Set(out));
}

export interface SnapshotRow extends SnapshotLite {
  followers: number | null;
  clicks: number | null;
  spend_mxn: number | null;
}

function num(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export async function loadSnapshots(sql: Sql, brandId: string, sinceYmd: string): Promise<SnapshotRow[]> {
  const rows = await sql`
    SELECT platform, to_char(date, 'YYYY-MM-DD') AS date, followers, reach, impressions, clicks, spend_mxn
    FROM metric_snapshots WHERE brand_id = ${brandId} AND date >= ${sinceYmd}::date
    ORDER BY date ASC
  `;
  return rows.map((r) => ({
    platform: String(r.platform),
    date: String(r.date),
    followers: num(r.followers),
    reach: num(r.reach),
    impressions: num(r.impressions),
    clicks: num(r.clicks),
    spend_mxn: num(r.spend_mxn),
  }));
}

export async function loadPublishedPosts(
  sql: Sql,
  brandId: string,
  accounts: AccountLite[],
  sinceIso: string
): Promise<PublishedPostLite[]> {
  const rows = await sql`
    SELECT id, account_ids, target_platform, text, published_at FROM posts
    WHERE brand_id = ${brandId} AND status = 'published' AND published_at IS NOT NULL
      AND published_at >= ${sinceIso}
    ORDER BY published_at DESC LIMIT 1000
  `;
  return rows
    .map((r) => ({
      id: String(r.id),
      platforms: platformsOf(r, accounts),
      published_at: iso(r.published_at) ?? "",
      text: String(r.text ?? ""),
    }))
    .filter((p) => p.published_at && p.platforms.length > 0);
}

export interface HistoryBundle {
  accounts: AccountLite[];
  published: PublishedPostLite[];
  snapshots: SnapshotRow[];
}

/** Lo que hace falta para mejores horas, reportes y reciclaje (último año). */
export async function loadHistory(sql: Sql, brandId: string, todayYmd: string): Promise<HistoryBundle> {
  const accounts = await loadAccounts(sql, brandId);
  const since = addDays(todayYmd, -400);
  const [published, snapshots] = await Promise.all([
    loadPublishedPosts(sql, brandId, accounts, `${since}T00:00:00.000Z`),
    loadSnapshots(sql, brandId, since),
  ]);
  return { accounts, published, snapshots };
}

export function bestTimesFor(
  profile: BrandProfile,
  history: HistoryBundle,
  platforms: Platform[]
): Partial<Record<Platform, BestTimesResult>> {
  const observations = observationsFromHistory(history.published, history.snapshots);
  const out: Partial<Record<Platform, BestTimesResult>> = {};
  for (const platform of platforms) {
    out[platform] = computeBestTimes(observations, platform, {
      tz: profile.timezone,
      windows: profile.posting_windows[platform],
      top: 5,
    });
  }
  return out;
}

export async function loadLearnings(sql: Sql, brandId: string): Promise<{ title: string; body: string }[]> {
  const rows = await sql`
    SELECT title, body FROM learning_notes WHERE brand_id = ${brandId}
    ORDER BY created_at DESC LIMIT 5
  `;
  return rows.map((r) => ({ title: String(r.title), body: String(r.body) }));
}

export function todayYmd(): string {
  return new Date().toISOString().slice(0, 10);
}
