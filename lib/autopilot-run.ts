// Autopiloto (solo servidor): arma el plan de N días de una marca y crea los
// BORRADORES por red. Nunca aprueba, programa ni publica: cada post nace con
// status='draft', approved=false, approved_by=null y ai_generated=true con el
// proveedor/modelo que lo redactó (o "plantilla"). La fecha va en
// scheduled_at como fecha PROPUESTA; el publicador solo toma posts
// status='scheduled' aprobados por el dueño (lib/publish.ts).

import { randomUUID } from "node:crypto";
import { planSlots, slotWhen, targetCount, weeklyTarget, type PlanSlot } from "./autopilot";
import { generateTextWithAttempts, TEMPLATE_MODEL, TEMPLATE_PROVIDER, type AiAttempt, type AiOptions } from "./ai/providers";
import { buildPlanPrompt, parsePlanResponse, type ParsedVariant } from "./ai/prompts";
import { templateVariant } from "./ai/templates";
import { postPerformance } from "./best-times";
import { profilePlatforms } from "./brand-profile";
import { finalizeVariant } from "./copy";
import { specialDatesBetween } from "./fechas-mx";
import { checkGuardrails } from "./guardrails";
import {
  bestTimesFor,
  iso,
  jsonArray,
  loadAccounts,
  loadBrand,
  loadHistory,
  loadLearnings,
  loadProfile,
  platformsOf,
  type AccountLite,
} from "./hub-data";
import { isPlatform } from "./platform-specs";
import { addDays, isYmd, localParts } from "./tz";
import type { Sql } from "./db";
import type { AutopilotRun, AutopilotRunStatus, BrandProfile, Platform } from "./types";

/** Piezas por llamada al modelo: cabe en el límite de Groq (~8K tokens/min). */
export const CHUNK_SIZE = 10;
export const MAX_DAYS = 31;

export interface AutopilotInput {
  brand_id?: unknown;
  start_date?: unknown;
  days?: unknown;
  platforms?: unknown;
}

export interface AutopilotDraft {
  id: string;
  platform: Platform;
  scheduled_at: string;
  pillar: string | null;
  special: string | null;
  provider: string;
  model: string;
  guardrail_score: number;
  blocking: boolean;
  text: string;
}

export type AutopilotOutcome =
  | { ok: true; run: AutopilotRun; drafts: AutopilotDraft[]; plan: PlanSlot[] }
  | { ok: false; status: number; error: string };

/** Redes del plan: las pedidas; si no, las de las cuentas; si no, las del perfil. */
export function choosePlatforms(requested: unknown, accounts: AccountLite[], profile: BrandProfile): Platform[] {
  const asked = Array.isArray(requested) ? requested.filter(isPlatform) : [];
  if (asked.length) return Array.from(new Set(asked));
  const fromAccounts = Array.from(new Set(accounts.map((a) => a.platform)));
  if (fromAccounts.length) return fromAccounts;
  const fromProfile = profilePlatforms(profile);
  return fromProfile.length ? fromProfile : ["instagram", "facebook"];
}

function accountFor(accounts: AccountLite[], platform: Platform): string[] {
  const own = accounts.filter((a) => a.platform === platform);
  const best = own.find((a) => a.status === "connected") ?? own[0];
  return best ? [best.id] : [];
}

/** "plataforma|YYYY-MM-DD" (hora local de la marca) que ya tienen post en el rango. */
async function occupiedDays(
  sql: Sql,
  brandId: string,
  accounts: AccountLite[],
  tz: string,
  fromIso: string,
  toIso: string
): Promise<string[]> {
  const rows = await sql`
    SELECT account_ids, target_platform, scheduled_at, published_at FROM posts
    WHERE brand_id = ${brandId} AND status <> 'failed'
      AND COALESCE(scheduled_at, published_at) >= ${fromIso}
      AND COALESCE(scheduled_at, published_at) < ${toIso}
  `;
  const out: string[] = [];
  for (const r of rows) {
    const at = iso(r.scheduled_at) ?? iso(r.published_at);
    if (!at) continue;
    const ymd = localParts(at, tz).ymd;
    for (const p of platformsOf(r, accounts)) out.push(`${p}|${ymd}`);
  }
  return out;
}

function notesFor(slot: PlanSlot, variant: ParsedVariant, source: string): string {
  return [
    variant.visual ? `Idea visual: ${variant.visual}` : "",
    `Por qué esta fecha: ${slot.reason}.`,
    slot.pillar ? `Pilar: ${slot.pillar}.` : "",
    slot.special ? `Fecha especial: ${slot.special.name}${slot.special.approx ? " (fecha aproximada, confírmala)" : ""}.` : "",
    `Redactado por: ${source}. Revísalo antes de aprobar.`,
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * Corre el autopiloto de una marca. `requestedBy` queda en el registro.
 * Los proveedores de IA son opcionales: sin llaves (o si todos dan 429/5xx)
 * se usan plantillas y la corrida igual termina con borradores.
 */
export async function runAutopilot(
  sql: Sql,
  input: AutopilotInput,
  requestedBy: string,
  opts: AiOptions & { nowIso?: string } = {}
): Promise<AutopilotOutcome> {
  const brandId = typeof input.brand_id === "string" ? input.brand_id : "";
  if (!brandId) return { ok: false, status: 400, error: "brand_id es obligatorio." };
  const brand = await loadBrand(sql, brandId);
  if (!brand) return { ok: false, status: 404, error: "Marca no encontrada." };
  const nowIso = opts.nowIso ?? new Date().toISOString();
  const profile = await loadProfile(sql, brandId);
  const today = localParts(nowIso, profile.timezone).ymd;
  if (input.start_date !== undefined && !isYmd(input.start_date)) {
    return { ok: false, status: 400, error: "start_date debe ser YYYY-MM-DD." };
  }
  const startDate = isYmd(input.start_date) && input.start_date >= today ? input.start_date : addDays(today, 1);
  const daysNum = Number(input.days ?? 7);
  const days = Number.isFinite(daysNum) ? Math.max(1, Math.min(MAX_DAYS, Math.floor(daysNum))) : 7;
  const endDate = addDays(startDate, days - 1);

  const history = await loadHistory(sql, brandId, today);
  const accounts = history.accounts.length ? history.accounts : await loadAccounts(sql, brandId);
  const platforms = choosePlatforms(input.platforms, accounts, profile);
  const bestTimes = bestTimesFor(profile, history, platforms);
  const specialDates = specialDatesBetween(startDate, endDate);
  const occupied = await occupiedDays(
    sql,
    brandId,
    accounts,
    profile.timezone,
    `${addDays(startDate, -1)}T00:00:00.000Z`,
    `${addDays(endDate, 2)}T00:00:00.000Z`
  );
  // Lo que ya existe en el rango cuenta para la frecuencia: correr "Generar
  // semana" dos veces no duplica la semana.
  const counts: Partial<Record<Platform, number>> = {};
  for (const platform of platforms) {
    const target = targetCount(weeklyTarget(profile, platform), days);
    const existing = occupied.filter((o) => {
      const [p, ymd] = o.split("|");
      return p === platform && ymd >= startDate && ymd <= endDate;
    }).length;
    counts[platform] = Math.max(0, target - existing);
  }
  const plan = planSlots({ startDate, days, platforms, profile, bestTimes, specialDates, occupied, nowIso, counts });

  const learnings = await loadLearnings(sql, brandId);
  const byId = new Map(history.published.map((p) => [p.id, p] as const));
  const topPosts = postPerformance(history.published, history.snapshots)
    .filter((p) => p.relative > 1)
    .sort((a, b) => b.relative - a.relative)
    .slice(0, 5)
    .map((p) => ({ text: (byId.get(p.post_id)?.text ?? "").slice(0, 400), platform: p.platform, relative: p.relative }))
    .filter((p) => p.text);

  // Redacción: el modelo por bloques; lo que falte, plantilla.
  const attempts: AiAttempt[] = [];
  const written = new Map<number, { variant: ParsedVariant; provider: string; model: string }>();
  let aiDown = false;
  for (let i = 0; i < plan.length && !aiDown; i += CHUNK_SIZE) {
    const chunk = plan.slice(i, i + CHUNK_SIZE);
    const prompt = buildPlanPrompt({
      brandName: brand.name,
      profile,
      learnings,
      topPosts,
      slots: chunk.map((s, j) => ({
        slot: j + 1,
        platform: s.platform,
        when: slotWhen(s),
        pillar: s.pillar,
        special: s.special ? { name: s.special.name, idea: s.special.idea } : null,
        cta: s.cta,
      })),
    });
    const result = await generateTextWithAttempts(prompt, attempts, opts);
    if (!result) {
      aiDown = true; // nadie respondió: no insistir con cada bloque.
      break;
    }
    const parsed = parsePlanResponse(result.text, chunk.length);
    chunk.forEach((s, j) => {
      const v = parsed.get(j + 1);
      if (v) written.set(s.slot, { variant: v, provider: result.provider, model: result.model });
    });
  }

  const drafts: AutopilotDraft[] = [];
  for (const slot of plan) {
    const w = written.get(slot.slot) ?? {
      variant: templateVariant(brand.name, profile, { ...slot, special: slot.special }),
      provider: TEMPLATE_PROVIDER,
      model: TEMPLATE_MODEL,
    };
    const text = finalizeVariant(profile, slot.platform, w.variant, true);
    const accountIds = accountFor(accounts, slot.platform);
    const check = checkGuardrails(profile, { text, platforms: [slot.platform], ai_generated: true, kind: slot.kind });
    const id = `post-${randomUUID()}`;
    const source = w.provider === TEMPLATE_PROVIDER ? "plantilla (sin modelo de IA)" : `${w.provider} · ${w.model}`;
    await sql`
      INSERT INTO posts (id, brand_id, account_ids, kind, text, media_ids, status, scheduled_at,
        approved, approved_at, approved_by, ai_generated, ai_provider, ai_model, ai_notes,
        target_platform, guardrail_score, guardrail_issues)
      VALUES (${id}, ${brandId}, ${JSON.stringify(accountIds)}::jsonb, ${slot.kind}, ${text}, '[]'::jsonb,
        'draft', ${slot.at}, false, NULL, NULL, true, ${w.provider}, ${w.model},
        ${notesFor(slot, w.variant, source)}, ${slot.platform}, ${check.score},
        ${JSON.stringify(check.issues)}::jsonb)
    `;
    drafts.push({
      id,
      platform: slot.platform,
      scheduled_at: slot.at,
      pillar: slot.pillar,
      special: slot.special?.name ?? null,
      provider: w.provider,
      model: w.model,
      guardrail_score: check.score,
      blocking: check.blocking,
      text,
    });
  }

  const providers = Array.from(new Set(drafts.map((d) => d.provider)));
  const models = Array.from(new Set(drafts.map((d) => d.model)));
  const runId = `run-${randomUUID()}`;
  const status: AutopilotRunStatus = plan.length === 0 ? "vacio" : aiDown || providers.includes(TEMPLATE_PROVIDER) ? "ok_plantillas" : "ok";
  const error =
    plan.length === 0
      ? "No hubo huecos: esos días ya tienen posts en esas redes o la frecuencia objetivo es 0."
      : null;
  const rows = await sql`
    INSERT INTO autopilot_runs (id, brand_id, requested_by, start_date, days, platforms, status, provider,
      model, drafts_created, post_ids, attempts, error)
    VALUES (${runId}, ${brandId}, ${requestedBy}, ${startDate}::date, ${days}, ${JSON.stringify(platforms)}::jsonb,
      ${status}, ${providers.join(", ") || TEMPLATE_PROVIDER}, ${models.join(", ") || TEMPLATE_MODEL},
      ${drafts.length}, ${JSON.stringify(drafts.map((d) => d.id))}::jsonb, ${JSON.stringify(attempts)}::jsonb, ${error})
    RETURNING *
  `;
  return { ok: true, run: rowToRun(rows[0]), drafts, plan };
}

export function rowToRun(r: Record<string, unknown>): AutopilotRun {
  const start = r.start_date instanceof Date ? r.start_date.toISOString().slice(0, 10) : String(r.start_date ?? "").slice(0, 10);
  return {
    id: String(r.id),
    brand_id: String(r.brand_id),
    requested_by: String(r.requested_by),
    start_date: start,
    days: Number(r.days),
    platforms: jsonArray(r.platforms).filter(isPlatform),
    status: (["ok", "ok_plantillas", "vacio", "error"].includes(String(r.status)) ? String(r.status) : "error") as AutopilotRunStatus,
    provider: r.provider ? String(r.provider) : null,
    model: r.model ? String(r.model) : null,
    drafts_created: Number(r.drafts_created ?? 0),
    post_ids: jsonArray(r.post_ids).map(String),
    attempts: jsonArray(r.attempts) as AutopilotRun["attempts"],
    error: r.error ? String(r.error) : null,
    created_at: iso(r.created_at) ?? "",
  };
}

/**
 * Últimas corridas. `scope` = marcas a las que se limita quien pregunta
 * (null = todas); sin brandId, una persona limitada solo ve corridas de sus marcas.
 */
export async function listRuns(
  sql: Sql,
  brandId: string | null,
  limit = 20,
  scope: readonly string[] | null = null
): Promise<AutopilotRun[]> {
  const rows = brandId
    ? await sql`SELECT * FROM autopilot_runs WHERE brand_id = ${brandId} ORDER BY created_at DESC LIMIT ${limit}`
    : scope
      ? await sql`SELECT * FROM autopilot_runs
          WHERE brand_id IN (SELECT jsonb_array_elements_text(${JSON.stringify(scope)}::jsonb))
          ORDER BY created_at DESC LIMIT ${limit}`
      : await sql`SELECT * FROM autopilot_runs ORDER BY created_at DESC LIMIT ${limit}`;
  return rows.map(rowToRun);
}
