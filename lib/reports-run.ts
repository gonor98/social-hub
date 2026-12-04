// Reporte de una marca (solo servidor): junta datos, arma el reporte con
// lib/reports.ts y, si se pide (ai=1), deja que un modelo gratis escriba el
// resumen; si no hay llave o falla, el resumen sale de plantilla.

import { generateTextWithAttempts, TEMPLATE_MODEL, TEMPLATE_PROVIDER, type AiAttempt, type AiOptions } from "./ai/providers";
import { buildReportPrompt, parseReportResponse } from "./ai/prompts";
import { templateReportSummary } from "./ai/templates";
import { postPerformance } from "./best-times";
import { choosePlatforms } from "./autopilot-run";
import { bestTimesFor, loadBrand, loadHistory, loadProfile } from "./hub-data";
import { findRecycleCandidates } from "./recycle";
import { buildReport, periodRange, type BrandReport, type ReportPeriod } from "./reports";
import { localParts } from "./tz";
import type { Sql } from "./db";

export async function brandReport(
  sql: Sql,
  brandId: string,
  period: ReportPeriod,
  opts: AiOptions & { ai?: boolean; nowIso?: string } = {}
): Promise<{ report: BrandReport; attempts: AiAttempt[] } | null> {
  const brand = await loadBrand(sql, brandId);
  if (!brand) return null;
  const nowIso = opts.nowIso ?? new Date().toISOString();
  const profile = await loadProfile(sql, brandId);
  const today = localParts(nowIso, profile.timezone).ymd;
  const range = periodRange(period, today);
  const history = await loadHistory(sql, brandId, today);
  const platforms = choosePlatforms(undefined, history.accounts, profile);
  const performance = postPerformance(history.published, history.snapshots);

  const drafts = await sql`SELECT COUNT(*)::int AS n FROM posts WHERE brand_id = ${brandId} AND status = 'draft'`;
  const inbox = await sql`
    SELECT COUNT(*)::int AS n FROM inbox_threads t JOIN social_accounts a ON a.id = t.account_id
    WHERE a.brand_id = ${brandId} AND t.ai_priority = 'alta' AND t.unread = true
  `;
  const recycledRows = await sql`
    SELECT DISTINCT source_post_id FROM posts WHERE brand_id = ${brandId} AND source_post_id IS NOT NULL
  `;
  const recycle = findRecycleCandidates(
    performance,
    history.published,
    recycledRows.map((r) => String(r.source_post_id)),
    nowIso
  );

  const base = buildReport({
    brand,
    profile,
    range,
    platforms,
    snapshots: history.snapshots,
    published: history.published,
    performance,
    bestTimes: bestTimesFor(profile, history, platforms),
    draftsWaiting: Number(drafts[0]?.n ?? 0),
    inboxHighPriority: Number(inbox[0]?.n ?? 0),
    recycleCount: recycle.length,
  });

  const attempts: AiAttempt[] = [];
  let summary = templateReportSummary(base.facts, base.actions);
  let generatedBy = { provider: TEMPLATE_PROVIDER, model: TEMPLATE_MODEL };
  if (opts.ai) {
    const result = await generateTextWithAttempts(buildReportPrompt(brand.name, profile, base.facts), attempts, opts);
    const parsed = result ? parseReportResponse(result.text) : null;
    if (parsed && result) {
      // Las acciones por reglas se quedan; las del modelo se suman sin repetir.
      const actions = [...base.actions];
      for (const a of parsed.actions) if (!actions.includes(a)) actions.push(a);
      summary = { summary: parsed.summary, actions: actions.slice(0, 8) };
      generatedBy = { provider: result.provider, model: result.model };
    }
  }
  return {
    report: { ...base, summary: summary.summary, actions: summary.actions, generated_by: generatedBy },
    attempts,
  };
}
