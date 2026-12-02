import { dbNotConfiguredResponse, getSql } from "../../../../lib/db";
import { approvalErrorResponse } from "../../../../lib/approval";
import type { Post, PostKind, PostStatus } from "../../../../lib/types";

function parseJsonArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === "string") {
    try {
      const parsed: unknown = JSON.parse(value);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function parseJsonRecord(value: unknown): Record<string, string> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, string>;
  }
  if (typeof value === "string") {
    try {
      const parsed: unknown = JSON.parse(value);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, string>)
        : {};
    } catch {
      return {};
    }
  }
  return {};
}

function rowToPost(row: Record<string, unknown>): Post {
  return {
    id: String(row.id),
    brand_id: String(row.brand_id),
    account_ids: parseJsonArray(row.account_ids),
    kind: String(row.kind) as PostKind,
    text: String(row.text ?? ""),
    media_ids: parseJsonArray(row.media_ids),
    status: String(row.status) as PostStatus,
    scheduled_at: row.scheduled_at ? String(row.scheduled_at) : null,
    published_at: row.published_at ? String(row.published_at) : null,
    approved: row.approved === true,
    approved_at: row.approved_at ? String(row.approved_at) : null,
    external_ids: parseJsonRecord(row.external_ids),
    error: row.error ? String(row.error) : null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

async function findPost(
  sql: NonNullable<ReturnType<typeof getSql>>,
  id: string
): Promise<Record<string, unknown> | null> {
  const rows = (await sql`SELECT * FROM posts WHERE id = ${id}`) as Record<
    string,
    unknown
  >[];
  return rows[0] ?? null;
}

/** GET /api/posts/[id] — un post. */
export async function GET(
  _req: Request,
  { params }: { params: { id: string } }
) {
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  const row = await findPost(sql, params.id);
  if (!row) return Response.json({ error: "Post no encontrado." }, { status: 404 });
  return Response.json({ post: rowToPost(row) });
}

/**
 * PATCH /api/posts/[id] — aprobar y/o programar (o editar un borrador).
 * - { approved: true } marca aprobación con fecha.
 * - { status: "scheduled", scheduled_at, approved: true } programa el post.
 *   Programar SIN approved=true se rechaza con 403: nada se publica sin
 *   el "sí" explícito de Gonzalo.
 * - { status: "draft" } vuelve un post programado a borrador.
 * - { text?, kind?, account_ids?, media_ids? } edita un borrador.
 */
export async function PATCH(
  req: Request,
  { params }: { params: { id: string } }
) {
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  const existing = await findPost(sql, params.id);
  if (!existing) {
    return Response.json({ error: "Post no encontrado." }, { status: 404 });
  }
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Cuerpo JSON inválido." }, { status: 400 });
  }
  const current = rowToPost(existing);
  const wantsSchedule = body.status === "scheduled";
  const wantsApprove = body.approved === true;
  if (wantsSchedule && !wantsApprove && !current.approved) {
    return approvalErrorResponse();
  }
  const scheduledRaw =
    typeof body.scheduled_at === "string" && body.scheduled_at.trim() !== ""
      ? body.scheduled_at
      : current.scheduled_at;
  const nextStatus: PostStatus =
    body.status === "scheduled" || body.status === "draft"
      ? (body.status as PostStatus)
      : current.status;
  const nextText = typeof body.text === "string" ? body.text : current.text;
  const nextKind =
    typeof body.kind === "string" ? (body.kind as PostKind) : current.kind;
  const nextAccountIds =
    body.account_ids !== undefined
      ? parseJsonArray(body.account_ids)
      : current.account_ids;
  const nextMediaIds =
    body.media_ids !== undefined
      ? parseJsonArray(body.media_ids)
      : current.media_ids;
  const nextApproved = wantsApprove ? true : current.approved;
  const nextApprovedAt = wantsApprove
    ? new Date().toISOString()
    : current.approved_at;
  const nextScheduledAt = nextStatus === "scheduled" ? scheduledRaw : null;
  const rows = (await sql`
    UPDATE posts
    SET kind = ${nextKind}, text = ${nextText},
        account_ids = ${JSON.stringify(nextAccountIds)}::jsonb,
        media_ids = ${JSON.stringify(nextMediaIds)}::jsonb,
        status = ${nextStatus}, scheduled_at = ${nextScheduledAt},
        approved = ${nextApproved}, approved_at = ${nextApprovedAt},
        updated_at = now()
    WHERE id = ${params.id}
    RETURNING *
  `) as Record<string, unknown>[];
  return Response.json({ post: rowToPost(rows[0]) });
}

/** DELETE /api/posts/[id] — eliminar un post (borrador o programado). */
export async function DELETE(
  _req: Request,
  { params }: { params: { id: string } }
) {
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  const existing = await findPost(sql, params.id);
  if (!existing) {
    return Response.json({ error: "Post no encontrado." }, { status: 404 });
  }
  await sql`DELETE FROM posts WHERE id = ${params.id}`;
  return Response.json({ ok: true });
}
