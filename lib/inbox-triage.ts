// Bandeja con IA (solo servidor): clasifica hilos (venta, soporte, queja,
// spam, otro) con prioridad y sentimiento y deja un BORRADOR de respuesta en
// la voz de la marca. Nunca envía, no marca como leído ni da like: el envío
// lo hace una persona desde /inbox. Si alguien ya escribió un borrador a mano
// (draft_reply_ai=false), no se pisa; solo se agrega la clasificación.

import { generateTextWithAttempts, TEMPLATE_MODEL, TEMPLATE_PROVIDER, type AiAttempt, type AiOptions } from "./ai/providers";
import { buildTriagePrompt, parseTriageResponse, type ParsedTriage, type TriageThreadForPrompt } from "./ai/prompts";
import { templateTriage } from "./ai/templates";
import { stripEmojis } from "./guardrails";
import { loadBrand, loadProfile } from "./hub-data";
import type { Sql } from "./db";
import { isPlatform } from "./platform-specs";
import type { InboxCategory, InboxPriority, InboxSentiment, Platform } from "./types";

export const TRIAGE_CHUNK = 8;
export const TRIAGE_MAX = 30;
const MAX_MESSAGES = 6;
const MAX_BODY = 600;

export interface TriagedThread {
  id: string;
  contact_name: string;
  platform: string;
  category: InboxCategory;
  priority: InboxPriority;
  sentiment: InboxSentiment;
  draft_reply: string | null;
  kept_human_draft: boolean;
  provider: string;
  model: string;
}

export type TriageOutcome =
  | { ok: true; brand_id: string; threads: TriagedThread[]; attempts: AiAttempt[] }
  | { ok: false; status: number; error: string };

export async function triageInbox(
  sql: Sql,
  input: { brand_id?: unknown; thread_ids?: unknown; limit?: unknown; all?: unknown },
  opts: AiOptions = {}
): Promise<TriageOutcome> {
  const brandId = typeof input.brand_id === "string" ? input.brand_id : "";
  if (!brandId) return { ok: false, status: 400, error: "brand_id es obligatorio." };
  const brand = await loadBrand(sql, brandId);
  if (!brand) return { ok: false, status: 404, error: "Marca no encontrada." };
  const profile = await loadProfile(sql, brandId);
  const ids = Array.isArray(input.thread_ids) ? input.thread_ids.map(String) : [];
  const limitNum = Number(input.limit ?? 20);
  const limit = Number.isFinite(limitNum) ? Math.max(1, Math.min(TRIAGE_MAX, Math.floor(limitNum))) : 20;

  const all = await sql`
    SELECT t.id, t.platform, t.contact_name, t.contact_handle, t.draft_reply, t.draft_reply_ai,
           t.ai_triaged_at, t.updated_at
    FROM inbox_threads t JOIN social_accounts a ON a.id = t.account_id
    WHERE a.brand_id = ${brandId}
    ORDER BY t.updated_at DESC LIMIT 300
  `;
  // Por defecto: los que no se han clasificado o tuvieron movimiento después.
  const pending = all.filter((t) => {
    if (ids.length) return ids.includes(String(t.id));
    if (input.all === true) return true;
    if (!t.ai_triaged_at) return true;
    return new Date(t.updated_at as string).getTime() > new Date(t.ai_triaged_at as string).getTime();
  });
  const threads = pending.slice(0, limit);
  if (threads.length === 0) return { ok: true, brand_id: brandId, threads: [], attempts: [] };

  const wanted = new Set(threads.map((t) => String(t.id)));
  const msgRows = await sql`
    SELECT m.thread_id, m.body, m.incoming, m.created_at
    FROM inbox_messages m JOIN inbox_threads t ON t.id = m.thread_id
    JOIN social_accounts a ON a.id = t.account_id
    WHERE a.brand_id = ${brandId}
    ORDER BY m.created_at ASC
  `;
  const messages = new Map<string, { incoming: boolean; body: string }[]>();
  for (const m of msgRows) {
    const id = String(m.thread_id);
    if (!wanted.has(id)) continue;
    const list = messages.get(id) ?? [];
    list.push({ incoming: m.incoming !== false, body: String(m.body ?? "").slice(0, MAX_BODY) });
    messages.set(id, list);
  }
  const forPrompt: TriageThreadForPrompt[] = threads.map((t) => ({
    id: String(t.id),
    platform: (isPlatform(t.platform) ? t.platform : "instagram") as Platform,
    contact: String(t.contact_name || t.contact_handle || ""),
    messages: (messages.get(String(t.id)) ?? []).slice(-MAX_MESSAGES),
  }));

  const attempts: AiAttempt[] = [];
  const decided = new Map<string, { t: ParsedTriage; provider: string; model: string }>();
  for (let i = 0; i < forPrompt.length; i += TRIAGE_CHUNK) {
    const chunk = forPrompt.slice(i, i + TRIAGE_CHUNK);
    const result = await generateTextWithAttempts(buildTriagePrompt(brand.name, profile, chunk), attempts, opts);
    if (!result) break; // sin proveedores: el resto va con plantilla
    const parsed = parseTriageResponse(result.text, chunk.map((c) => c.id));
    parsed.forEach((t, id) => decided.set(id, { t, provider: result.provider, model: result.model }));
  }

  const out: TriagedThread[] = [];
  for (const row of threads) {
    const id = String(row.id);
    const thread = forPrompt.find((f) => f.id === id);
    const d = decided.get(id) ?? {
      t: templateTriage(brand.name, profile, { contact: thread?.contact ?? "", messages: thread?.messages ?? [] }),
      provider: TEMPLATE_PROVIDER,
      model: TEMPLATE_MODEL,
    };
    let reply = d.t.reply.trim();
    if (!profile.emojis) reply = stripEmojis(reply).trim();
    const humanDraft = typeof row.draft_reply === "string" && row.draft_reply.trim() !== "" && row.draft_reply_ai !== true;
    if (humanDraft) {
      await sql`
        UPDATE inbox_threads SET ai_category = ${d.t.category}, ai_priority = ${d.t.priority},
          ai_sentiment = ${d.t.sentiment}, ai_triaged_at = now(), ai_provider = ${d.provider}, ai_model = ${d.model}
        WHERE id = ${id}
      `;
    } else {
      await sql`
        UPDATE inbox_threads SET ai_category = ${d.t.category}, ai_priority = ${d.t.priority},
          ai_sentiment = ${d.t.sentiment}, ai_triaged_at = now(), ai_provider = ${d.provider}, ai_model = ${d.model},
          draft_reply = ${reply || null}, draft_reply_ai = ${reply !== ""}
        WHERE id = ${id}
      `;
    }
    out.push({
      id,
      contact_name: String(row.contact_name ?? ""),
      platform: String(row.platform),
      category: d.t.category,
      priority: d.t.priority,
      sentiment: d.t.sentiment,
      draft_reply: humanDraft ? String(row.draft_reply) : reply || null,
      kept_human_draft: humanDraft,
      provider: d.provider,
      model: d.model,
    });
  }
  return { ok: true, brand_id: brandId, threads: out, attempts };
}
