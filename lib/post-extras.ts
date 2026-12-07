// Extras de multimarca e IA para las rutas de posts (solo servidor):
// marca de IA (ai_generated + proveedor/modelo), red objetivo, candados de la
// marca y el freno de aprobación. Vive aparte para que las rutas existentes
// solo agreguen un par de llamadas y no cambie lib/approval.ts. El principal
// llega como texto ("owner", "agent"...) para no atarse a los tipos de
// lib/auth.ts, que otro agente está cambiando.

import { checkGuardrails, guardrailSummary } from "./guardrails";
import { jsonArray, loadAccounts, loadProfile, platformsOf } from "./hub-data";
import { isPlatform } from "./platform-specs";
import type { Sql } from "./db";
import type { GuardrailIssue, GuardrailResult, Platform, Post, PostKind } from "./types";

function text(v: unknown, max: number): string | null {
  return typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null;
}

function issuesOf(v: unknown): GuardrailIssue[] {
  return jsonArray(v).filter(
    (i): i is GuardrailIssue => !!i && typeof i === "object" && typeof (i as GuardrailIssue).code === "string"
  );
}

/** Campos nuevos del post (para sumar a rowToPost con un spread). */
export function postMetaFromRow(row: Record<string, unknown>): Partial<Post> {
  return {
    ai_generated: row.ai_generated === true,
    ai_provider: text(row.ai_provider, 100),
    ai_model: text(row.ai_model, 200),
    ai_notes: text(row.ai_notes, 4000),
    target_platform: isPlatform(row.target_platform) ? row.target_platform : null,
    source_post_id: text(row.source_post_id, 200),
    guardrail_score:
      row.guardrail_score === null || row.guardrail_score === undefined ? null : Number(row.guardrail_score),
    guardrail_issues: issuesOf(row.guardrail_issues),
  };
}

export interface PostAnnotation {
  ai_generated: boolean;
  ai_provider: string | null;
  ai_model: string | null;
  ai_notes: string | null;
  target_platform: Platform | null;
  source_post_id: string | null;
}

/**
 * Marca de IA al crear: todo lo que crea un agente (MCP_TOKEN) queda
 * ai_generated=true aunque no lo diga; la sesión del dueño solo si lo pide.
 */
export function annotationFromBody(body: Record<string, unknown>, principal: string | null): PostAnnotation {
  return {
    ai_generated: principal === "agent" || body.ai_generated === true,
    ai_provider: text(body.ai_provider, 100) ?? (principal === "agent" ? "agente-mcp" : null),
    ai_model: text(body.ai_model, 200),
    ai_notes: text(body.ai_notes, 4000),
    target_platform: isPlatform(body.target_platform) ? body.target_platform : null,
    source_post_id: text(body.source_post_id, 200),
  };
}

export interface GuardrailTarget {
  brand_id: string;
  text: string;
  kind?: PostKind;
  account_ids: unknown;
  target_platform?: unknown;
  ai_generated?: boolean;
}

/** Corre los candados de la marca sobre un post (perfil + redes de sus cuentas). */
export async function evaluatePostGuardrails(sql: Sql, t: GuardrailTarget): Promise<GuardrailResult> {
  const [profile, accounts] = await Promise.all([loadProfile(sql, t.brand_id), loadAccounts(sql, t.brand_id)]);
  return checkGuardrails(profile, {
    text: t.text,
    kind: t.kind,
    ai_generated: t.ai_generated === true,
    platforms: platformsOf({ account_ids: t.account_ids, target_platform: t.target_platform }, accounts),
  });
}

/**
 * Freno de aprobación: si el post va a quedar aprobado (o programado) y los
 * candados encuentran algo grave, 422 con la lista. Se corrige y se aprueba.
 */
export function guardrailDenied(result: GuardrailResult, approving: boolean): Response | null {
  if (!approving || !result.blocking) return null;
  return Response.json(
    {
      error: `No se puede aprobar: ${guardrailSummary(result)} Corrige el texto y vuelve a aprobar.`,
      guardrails: result,
    },
    { status: 422 }
  );
}

/** Guarda puntaje, problemas y (si se da) la marca de IA. Devuelve la fila nueva. */
export async function savePostExtras(
  sql: Sql,
  postId: string,
  result: GuardrailResult,
  annotation?: PostAnnotation
): Promise<Record<string, unknown> | null> {
  const issues = JSON.stringify(result.issues);
  const rows = annotation
    ? await sql`
        UPDATE posts SET guardrail_score = ${result.score}, guardrail_issues = ${issues}::jsonb,
          ai_generated = ${annotation.ai_generated}, ai_provider = ${annotation.ai_provider},
          ai_model = ${annotation.ai_model}, ai_notes = ${annotation.ai_notes},
          target_platform = ${annotation.target_platform}, source_post_id = ${annotation.source_post_id}
        WHERE id = ${postId} RETURNING *
      `
    : await sql`
        UPDATE posts SET guardrail_score = ${result.score}, guardrail_issues = ${issues}::jsonb
        WHERE id = ${postId} RETURNING *
      `;
  return rows[0] ?? null;
}

/** Atajo para POST /api/posts: candados antes de insertar (bloquea si aprueba). */
export async function guardNewPost(
  sql: Sql,
  body: Record<string, unknown>,
  principal: string | null,
  approving: boolean
): Promise<{ result: GuardrailResult; annotation: PostAnnotation; denied: Response | null }> {
  const annotation = annotationFromBody(body, principal);
  const result = await evaluatePostGuardrails(sql, {
    brand_id: String(body.brand_id ?? ""),
    text: typeof body.text === "string" ? body.text : "",
    kind: typeof body.kind === "string" ? (body.kind as PostKind) : undefined,
    account_ids: body.account_ids,
    target_platform: annotation.target_platform,
    ai_generated: annotation.ai_generated,
  });
  return { result, annotation, denied: guardrailDenied(result, approving) };
}

/** Atajo para PATCH /api/posts/[id]: candados sobre cómo quedaría el post. */
export async function guardPatchedPost(
  sql: Sql,
  existing: Record<string, unknown>,
  next: { text: string; kind: PostKind; account_ids: string[]; approved: boolean; status: string }
): Promise<{ result: GuardrailResult; denied: Response | null }> {
  const result = await evaluatePostGuardrails(sql, {
    brand_id: String(existing.brand_id),
    text: next.text,
    kind: next.kind,
    account_ids: next.account_ids,
    target_platform: existing.target_platform,
    ai_generated: existing.ai_generated === true,
  });
  return { result, denied: guardrailDenied(result, next.approved === true || next.status === "scheduled") };
}

/** ids de `mediaIds` que NO son medios de esa marca (no existen o son de otra). */
export async function mediaOutsideBrand(sql: Sql, brandId: string, mediaIds: readonly string[]): Promise<string[]> {
  const wanted = Array.from(new Set(mediaIds));
  if (wanted.length === 0) return [];
  const rows = await sql`
    SELECT id FROM media_items
    WHERE brand_id = ${brandId}
      AND id IN (SELECT jsonb_array_elements_text(${JSON.stringify(wanted)}::jsonb))`;
  const own = new Set(rows.map((r) => String(r.id)));
  return wanted.filter((id) => !own.has(id));
}

/**
 * 400 si algún medio del post no es de la marca del post (la biblioteca de una
 * marca no se usa en los posts de otra). null = todo bien.
 */
export async function denyForeignMedia(sql: Sql, brandId: string, mediaIds: readonly string[]): Promise<Response | null> {
  const bad = await mediaOutsideBrand(sql, brandId, mediaIds);
  if (bad.length === 0) return null;
  return Response.json(
    {
      error: "Algunos medios no son de la marca del post (o ya no existen). Usa solo medios de la biblioteca de esa marca.",
      media_ids: bad,
    },
    { status: 400 }
  );
}
