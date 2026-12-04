// Reciclaje (solo servidor): lista candidatos y crea la versión nueva como
// BORRADOR (status='draft', approved=false, ai_generated=true,
// source_post_id = el original), con fecha propuesta en la mejor hora libre
// de los próximos 7 días. Nunca aprueba ni publica.

import { randomUUID } from "node:crypto";
import { planSlots } from "./autopilot";
import { generateTextWithAttempts, TEMPLATE_MODEL, TEMPLATE_PROVIDER, type AiAttempt, type AiOptions } from "./ai/providers";
import { buildRecyclePrompt, parseRecycleResponse } from "./ai/prompts";
import { templateRecycle } from "./ai/templates";
import { postPerformance } from "./best-times";
import { finalizeVariant } from "./copy";
import { checkGuardrails } from "./guardrails";
import { bestTimesFor, iso, loadBrand, loadHistory, loadProfile, platformsOf } from "./hub-data";
import { isPlatform, PLATFORM_SPECS } from "./platform-specs";
import { findRecycleCandidates, type RecycleCandidate } from "./recycle";
import { addDays, localParts } from "./tz";
import type { Sql } from "./db";
import type { Platform } from "./types";

export async function recycleCandidates(
  sql: Sql,
  brandId: string,
  nowIso = new Date().toISOString(),
  limit = 10
): Promise<RecycleCandidate[]> {
  const profile = await loadProfile(sql, brandId);
  const history = await loadHistory(sql, brandId, localParts(nowIso, profile.timezone).ymd);
  const recycled = await sql`
    SELECT DISTINCT source_post_id FROM posts WHERE brand_id = ${brandId} AND source_post_id IS NOT NULL
  `;
  return findRecycleCandidates(
    postPerformance(history.published, history.snapshots),
    history.published,
    recycled.map((r) => String(r.source_post_id)),
    nowIso,
    { limit }
  );
}

export interface RecycleDraft {
  id: string;
  source_post_id: string;
  platform: Platform;
  scheduled_at: string | null;
  provider: string;
  model: string;
  guardrail_score: number;
  blocking: boolean;
  text: string;
}

export type RecycleOutcome =
  | { ok: true; drafts: RecycleDraft[]; attempts: AiAttempt[] }
  | { ok: false; status: number; error: string };

/** Crea la versión nueva de uno o varios posts (máx. 5 por llamada). */
export async function createRecycleDrafts(
  sql: Sql,
  input: { brand_id?: unknown; post_id?: unknown; post_ids?: unknown; platform?: unknown },
  opts: AiOptions & { nowIso?: string } = {}
): Promise<RecycleOutcome> {
  const brandId = typeof input.brand_id === "string" ? input.brand_id : "";
  if (!brandId) return { ok: false, status: 400, error: "brand_id es obligatorio." };
  const brand = await loadBrand(sql, brandId);
  if (!brand) return { ok: false, status: 404, error: "Marca no encontrada." };
  const ids = (Array.isArray(input.post_ids) ? input.post_ids.map(String) : [])
    .concat(typeof input.post_id === "string" ? [input.post_id] : [])
    .slice(0, 5);
  if (ids.length === 0) return { ok: false, status: 400, error: "Falta post_id (o post_ids)." };

  const nowIso = opts.nowIso ?? new Date().toISOString();
  const profile = await loadProfile(sql, brandId);
  const today = localParts(nowIso, profile.timezone).ymd;
  const history = await loadHistory(sql, brandId, today);
  const attempts: AiAttempt[] = [];
  const drafts: RecycleDraft[] = [];
  const occupied: string[] = [];

  for (const postId of ids) {
    const rows = await sql`SELECT * FROM posts WHERE id = ${postId} AND brand_id = ${brandId}`;
    const original = rows[0];
    if (!original) return { ok: false, status: 404, error: `Post ${postId} no encontrado en esta marca.` };
    if (original.status !== "published") {
      return { ok: false, status: 400, error: "Solo se reciclan posts ya publicados." };
    }
    const platforms = platformsOf(original, history.accounts);
    const platform: Platform | undefined = isPlatform(input.platform) ? input.platform : platforms[0];
    if (!platform) return { ok: false, status: 400, error: "No se sabe la red del post; manda platform." };
    const text = String(original.text ?? "");

    const result = await generateTextWithAttempts(buildRecyclePrompt(brand.name, profile, platform, text), attempts, opts);
    const parsed = result ? parseRecycleResponse(result.text) : null;
    const variant = parsed ?? templateRecycle(profile, platform, text);
    const provider = parsed && result ? result.provider : TEMPLATE_PROVIDER;
    const model = parsed && result ? result.model : TEMPLATE_MODEL;
    const finalText = finalizeVariant(profile, platform, variant, true);
    const check = checkGuardrails(profile, { text: finalText, platforms: [platform], ai_generated: true });

    // Fecha propuesta: la mejor hora libre de los próximos 7 días.
    const slot = planSlots({
      startDate: addDays(today, 1),
      days: 7,
      platforms: [platform],
      profile,
      bestTimes: bestTimesFor(profile, history, [platform]),
      specialDates: [],
      occupied,
      nowIso,
      counts: { [platform]: 1 },
    })[0];
    if (slot) occupied.push(`${platform}|${slot.date}`);

    const accounts = history.accounts.filter((a) => a.platform === platform);
    const accountIds = accounts.length ? [(accounts.find((a) => a.status === "connected") ?? accounts[0]).id] : [];
    const id = `post-${randomUUID()}`;
    const published = iso(original.published_at)?.slice(0, 10) ?? "?";
    const notes = [
      `Versión nueva de un post de ${PLATFORM_SPECS[platform].label} publicado el ${published} que funcionó arriba del promedio.`,
      variant.visual ? `Idea visual: ${variant.visual}` : "",
      `Redactado por: ${provider === TEMPLATE_PROVIDER ? "plantilla (sin modelo de IA)" : `${provider} · ${model}`}. Revísalo antes de aprobar.`,
    ]
      .filter(Boolean)
      .join("\n");
    await sql`
      INSERT INTO posts (id, brand_id, account_ids, kind, text, media_ids, status, scheduled_at,
        approved, approved_at, approved_by, ai_generated, ai_provider, ai_model, ai_notes,
        target_platform, source_post_id, guardrail_score, guardrail_issues)
      VALUES (${id}, ${brandId}, ${JSON.stringify(accountIds)}::jsonb, ${String(original.kind ?? "post")}, ${finalText},
        ${JSON.stringify(original.media_ids ?? [])}::jsonb, 'draft', ${slot?.at ?? null}, false, NULL, NULL, true,
        ${provider}, ${model}, ${notes}, ${platform}, ${postId}, ${check.score}, ${JSON.stringify(check.issues)}::jsonb)
    `;
    drafts.push({
      id,
      source_post_id: postId,
      platform,
      scheduled_at: slot?.at ?? null,
      provider,
      model,
      guardrail_score: check.score,
      blocking: check.blocking,
      text: finalText,
    });
  }
  return { ok: true, drafts, attempts };
}
