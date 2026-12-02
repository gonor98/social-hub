import { randomUUID } from "node:crypto";
import { dbNotConfiguredResponse, getSql } from "../../../lib/db";
import type { Post, PostKind, PostStatus } from "../../../lib/types";

const KINDS: PostKind[] = ["post", "carousel", "story", "short", "video"];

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

/**
 * GET /api/posts?brand_id=&status= — lista de posts.
 * Sin brand_id devuelve los de todas las marcas.
 */
export async function GET(req: Request) {
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  const { searchParams } = new URL(req.url);
  const brandId = searchParams.get("brand_id");
  const status = searchParams.get("status");
  let rows: Record<string, unknown>[];
  if (brandId && status) {
    rows = (await sql`SELECT * FROM posts WHERE brand_id = ${brandId} AND status = ${status} ORDER BY created_at DESC`) as Record<string, unknown>[];
  } else if (brandId) {
    rows = (await sql`SELECT * FROM posts WHERE brand_id = ${brandId} ORDER BY created_at DESC`) as Record<string, unknown>[];
  } else if (status) {
    rows = (await sql`SELECT * FROM posts WHERE status = ${status} ORDER BY created_at DESC`) as Record<string, unknown>[];
  } else {
    rows = (await sql`SELECT * FROM posts ORDER BY created_at DESC`) as Record<string, unknown>[];
  }
  return Response.json({ posts: rows.map(rowToPost) });
}

/**
 * POST /api/posts — crear borrador.
 * Body: { brand_id, kind, text?, account_ids?, media_ids?, scheduled_at?,
 *   approved? }. Todo nace borrador (approved=false). Solo si la petición
 * trae approved=true Y scheduled_at, el post queda programado; en cualquier
 * otro caso queda como borrador aunque traiga fecha.
 */
export async function POST(req: Request) {
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Cuerpo JSON inválido." }, { status: 400 });
  }
  const brandId = typeof body.brand_id === "string" ? body.brand_id : "";
  if (!brandId) {
    return Response.json({ error: "brand_id es obligatorio." }, { status: 400 });
  }
  const kind =
    typeof body.kind === "string" && (KINDS as string[]).includes(body.kind)
      ? (body.kind as PostKind)
      : "post";
  const text = typeof body.text === "string" ? body.text : "";
  const accountIds = parseJsonArray(body.account_ids);
  const mediaIds = parseJsonArray(body.media_ids);
  const scheduledRaw =
    typeof body.scheduled_at === "string" && body.scheduled_at.trim() !== ""
      ? body.scheduled_at
      : null;
  const wantsSchedule = scheduledRaw !== null;
  const approved = body.approved === true;
  if (wantsSchedule && !approved) {
    return Response.json(
      {
        error:
          "Para programar un post se requiere aprobación explícita de Gonzalo (approved=true). Se puede guardar como borrador sin aprobar.",
      },
      { status: 403 }
    );
  }
  const id = `post-${randomUUID()}`;
  const status: PostStatus = wantsSchedule && approved ? "scheduled" : "draft";
  const scheduledAt = status === "scheduled" ? scheduledRaw : null;
  const approvedAt = approved ? new Date().toISOString() : null;
  try {
    const rows = (await sql`
      INSERT INTO posts (id, brand_id, account_ids, kind, text, media_ids, status, scheduled_at, approved, approved_at)
      VALUES (${id}, ${brandId}, ${JSON.stringify(accountIds)}::jsonb, ${kind}, ${text}, ${JSON.stringify(mediaIds)}::jsonb, ${status}, ${scheduledAt}, ${approved}, ${approvedAt})
      RETURNING *
    `) as Record<string, unknown>[];
    return Response.json({ post: rowToPost(rows[0]) }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Error al crear el post.";
    return Response.json({ error: msg }, { status: 500 });
  }
}
