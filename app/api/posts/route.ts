import { randomUUID } from "node:crypto";
import { brandForbiddenResponse, callerBrandScope, callerCanSeeBrand, requireCaller } from "../../../lib/auth";
import { actorFromCaller, deniedResponse, planPostCreate } from "../../../lib/approval";
import { dbNotConfiguredResponse, getSql } from "../../../lib/db";
import { notifyNewDrafts } from "../../../lib/push";
import { denyForeignMedia, guardNewPost, postMetaFromRow, savePostExtras } from "../../../lib/post-extras";
import type { Post, PostKind, PostStatus } from "../../../lib/types";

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
    approved_by: row.approved_by ? String(row.approved_by) : null,
    external_ids: parseJsonRecord(row.external_ids),
    error: row.error ? String(row.error) : null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
    ...postMetaFromRow(row),
  };
}

/**
 * GET /api/posts?brand_id=&status= — lista de posts.
 * Sin brand_id devuelve los de todas las marcas que quien llama puede ver
 * (una persona limitada a ciertas marcas solo ve las suyas).
 */
export async function GET(req: Request) {
  const caller = await requireCaller(req);
  if (caller instanceof Response) return caller;
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  const { searchParams } = new URL(req.url);
  const brandId = searchParams.get("brand_id");
  const status = searchParams.get("status");
  if (brandId && !callerCanSeeBrand(caller, brandId)) return brandForbiddenResponse();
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
  const scope = callerBrandScope(caller);
  if (scope) rows = rows.filter((r) => scope.includes(String(r.brand_id)));
  return Response.json({ posts: rows.map(rowToPost) });
}

/**
 * POST /api/posts — crear borrador.
 * Body: { brand_id, kind, text?, account_ids?, media_ids?, scheduled_at?,
 *   approved? }. Todo nace borrador (approved=false). Solo una persona owner o
 * aprobador (con acceso a la marca) puede crear un post aprobado (y
 * programado si trae fecha); un agente o un editor que manden approved=true
 * reciben 403 y el lector no crea nada. La fecha que proponga un agente o un
 * editor se guarda como sugerencia en el borrador, sin programarlo.
 */
export async function POST(req: Request) {
  const caller = await requireCaller(req);
  if (caller instanceof Response) return caller;
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Cuerpo JSON inválido." }, { status: 400 });
  }
  if (!body || typeof body !== "object") {
    return Response.json({ error: "Cuerpo JSON inválido." }, { status: 400 });
  }
  const brandId = typeof body.brand_id === "string" ? body.brand_id : "";
  if (!brandId) {
    return Response.json({ error: "brand_id es obligatorio." }, { status: 400 });
  }
  const decision = planPostCreate(
    actorFromCaller(caller),
    body,
    new Date().toISOString()
  );
  if (!decision.ok) return deniedResponse(decision);
  const { plan } = decision;
  // Candados de la marca y marca de IA (lib/post-extras.ts).
  const principal = caller.kind === "human" ? "owner" : caller.kind;
  const guard = await guardNewPost(sql, body, principal, plan.approved);
  if (guard.denied) return guard.denied;
  const text = typeof body.text === "string" ? body.text : "";
  const accountIds = parseJsonArray(body.account_ids);
  const mediaIds = parseJsonArray(body.media_ids);
  // Los medios deben ser de la misma marca del post.
  const foreign = await denyForeignMedia(sql, brandId, mediaIds);
  if (foreign) return foreign;
  const id = `post-${randomUUID()}`;
  try {
    const rows = (await sql`
      INSERT INTO posts (id, brand_id, account_ids, kind, text, media_ids, status, scheduled_at, approved, approved_at, approved_by)
      VALUES (${id}, ${brandId}, ${JSON.stringify(accountIds)}::jsonb, ${plan.kind}, ${text}, ${JSON.stringify(mediaIds)}::jsonb, ${plan.status}, ${plan.scheduled_at}, ${plan.approved}, ${plan.approved_at}, ${plan.approved_by})
      RETURNING *
    `) as Record<string, unknown>[];
    const saved = await savePostExtras(sql, id, guard.result, guard.annotation);
    // Un agente dejó un borrador: avisa a quien aprueba (nunca falla ni bloquea).
    if (caller.kind === "agent" && plan.status === "draft") await notifyNewDrafts(sql, brandId);
    return Response.json({ post: rowToPost(saved ?? rows[0]) }, { status: 201 });
  } catch {
    return Response.json(
      { error: "No se pudo crear el post (¿existe la marca? ¿aplicaste db/schema.sql?)." },
      { status: 500 }
    );
  }
}
