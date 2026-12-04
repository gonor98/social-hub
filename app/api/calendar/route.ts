import { brandForbiddenResponse, callerCanSeeBrand, requireCaller } from "../../../lib/users";
import { badRequest } from "../../../lib/api-helpers";
import { suggestGaps, type GapSuggestion } from "../../../lib/autopilot";
import { choosePlatforms } from "../../../lib/autopilot-run";
import { dbNotConfiguredResponse, getSql } from "../../../lib/db";
import { bestTimesFor, iso, jsonArray, loadBrands, loadHistory, loadProfile, platformsOf } from "../../../lib/hub-data";
import { isPlatform } from "../../../lib/platform-specs";
import { addDays, daysBetween, DEFAULT_TZ, hhmm, isYmd, localParts } from "../../../lib/tz";
import type { BrandProfile, Platform } from "../../../lib/types";

interface CalendarItem {
  id: string;
  brand_id: string;
  brand_name: string;
  color: string;
  platforms: Platform[];
  kind: string;
  status: string;
  approved: boolean;
  at: string;
  date: string; // YYYY-MM-DD en la zona de la marca
  time: string; // HH:MM
  text: string;
  ai_generated: boolean;
  ai_provider: string | null;
  guardrail_score: number | null;
  blocking: boolean;
}

const MAX_RANGE_DAYS = 62;

/**
 * GET /api/calendar?from=YYYY-MM-DD&to=YYYY-MM-DD&brand_id=&platform=&status=&gaps=0
 * Posts de todas las marcas (o una) en el rango, con color de marca, más
 * huecos sugeridos según la frecuencia objetivo y las mejores horas. Solo lee.
 */
export async function GET(req: Request) {
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  const q = new URL(req.url).searchParams;
  const today = localParts(new Date(), DEFAULT_TZ).ymd;
  const from = q.get("from") ?? today;
  const to = q.get("to") ?? addDays(from, 6);
  if (!isYmd(from) || !isYmd(to) || to < from) return badRequest("from y to deben ser YYYY-MM-DD (to >= from).");
  if (daysBetween(from, to) > MAX_RANGE_DAYS) return badRequest(`Rango máximo: ${MAX_RANGE_DAYS} días.`);
  const brandFilter = q.get("brand_id");
  const caller = await requireCaller(req);
  if (caller instanceof Response) return caller;
  if (brandFilter && !callerCanSeeBrand(caller, brandFilter)) return brandForbiddenResponse();
  const platformFilter = q.get("platform");
  const statusFilter = q.get("status");
  const withGaps = q.get("gaps") !== "0";

  const brands = (await loadBrands(sql)).filter(
    (b) => (!brandFilter || b.id === brandFilter) && callerCanSeeBrand(caller, b.id)
  );
  const brandById = new Map(brands.map((b) => [b.id, b] as const));
  const profiles = new Map<string, BrandProfile>();
  for (const b of brands) profiles.set(b.id, await loadProfile(sql, b.id));

  const accountRows = await sql`SELECT id, brand_id, platform, status FROM social_accounts`;
  const accounts = accountRows
    .filter((a) => isPlatform(a.platform))
    .map((a) => ({ id: String(a.id), brand_id: String(a.brand_id), platform: a.platform as Platform, status: String(a.status) }));

  const rows = await sql`
    SELECT id, brand_id, account_ids, target_platform, kind, text, status, approved, scheduled_at,
      published_at, ai_generated, ai_provider, guardrail_score, guardrail_issues
    FROM posts
    WHERE COALESCE(published_at, scheduled_at) >= ${`${addDays(from, -1)}T00:00:00.000Z`}
      AND COALESCE(published_at, scheduled_at) < ${`${addDays(to, 2)}T00:00:00.000Z`}
    ORDER BY COALESCE(published_at, scheduled_at) ASC
    LIMIT 2000
  `;

  const toItem = (r: Record<string, unknown>, at: string | null): CalendarItem | null => {
    const brand = brandById.get(String(r.brand_id));
    if (!brand) return null;
    const tz = profiles.get(brand.id)?.timezone ?? DEFAULT_TZ;
    const local = at ? localParts(at, tz) : null;
    const issues = jsonArray(r.guardrail_issues) as { severity?: string }[];
    return {
      id: String(r.id),
      brand_id: brand.id,
      brand_name: brand.name,
      color: brand.color,
      platforms: platformsOf(r, accounts.filter((a) => a.brand_id === brand.id)),
      kind: String(r.kind),
      status: String(r.status),
      approved: r.approved === true,
      at: at ?? "",
      date: local?.ymd ?? "",
      time: local ? hhmm(local.hour, local.minute) : "",
      text: String(r.text ?? "").slice(0, 280),
      ai_generated: r.ai_generated === true,
      ai_provider: r.ai_provider ? String(r.ai_provider) : null,
      guardrail_score: r.guardrail_score === null || r.guardrail_score === undefined ? null : Number(r.guardrail_score),
      blocking: issues.some((i) => i.severity === "grave"),
    };
  };
  const keep = (item: CalendarItem | null): item is CalendarItem =>
    !!item &&
    (!platformFilter || item.platforms.includes(platformFilter as Platform)) &&
    (!statusFilter || item.status === statusFilter);

  const all = rows.map((r) => toItem(r, iso(r.published_at) ?? iso(r.scheduled_at))).filter((i): i is CalendarItem => !!i);
  const items = all.filter((i) => i.date >= from && i.date <= to).filter(keep);

  const undatedRows = await sql`
    SELECT id, brand_id, account_ids, target_platform, kind, text, status, approved, scheduled_at,
      published_at, ai_generated, ai_provider, guardrail_score, guardrail_issues
    FROM posts WHERE status = 'draft' AND scheduled_at IS NULL
    ORDER BY created_at DESC LIMIT 50
  `;
  const undated = undatedRows.map((r) => toItem(r, null)).filter(keep);

  const gaps: GapSuggestion[] = [];
  if (withGaps) {
    const nowIso = new Date().toISOString();
    for (const b of brands) {
      const profile = profiles.get(b.id)!;
      const history = await loadHistory(sql, b.id, today);
      let platforms = choosePlatforms(undefined, history.accounts, profile);
      if (isPlatform(platformFilter)) platforms = platforms.filter((p) => p === platformFilter);
      if (platforms.length === 0) continue;
      gaps.push(
        ...suggestGaps({
          brandId: b.id,
          profile,
          from,
          to,
          posts: all
            .filter((i) => i.brand_id === b.id && i.status !== "failed")
            .map((i) => ({ brand_id: i.brand_id, platforms: i.platforms, at: i.at })),
          bestTimes: bestTimesFor(profile, history, platforms),
          platforms,
          nowIso,
        })
      );
    }
  }

  return Response.json({
    from,
    to,
    brands: brands.map((b) => ({ id: b.id, name: b.name, color: b.color, timezone: profiles.get(b.id)?.timezone ?? DEFAULT_TZ })),
    items,
    undated,
    gaps,
  });
}
