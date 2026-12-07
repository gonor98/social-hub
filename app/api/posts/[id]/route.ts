import { dbNotConfiguredResponse, getSql } from "../../../../lib/db";
import {
  APPROVER_ROLES,
  brandAllowed,
  callerCanSeeBrand,
  requireCaller,
  requireRole,
} from "../../../../lib/auth";
import { actorFromCaller, deniedResponse, planPostPatch } from "../../../../lib/approval";
import { denyForeignMedia, guardPatchedPost, postMetaFromRow, savePostExtras } from "../../../../lib/post-extras";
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
    approved_by: row.approved_by ? String(row.approved_by) : null,
    external_ids: parseJsonRecord(row.external_ids),
    error: row.error ? String(row.error) : null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
    ...postMetaFromRow(row),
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

const NOT_FOUND = { error: "Post no encontrado." };

/** GET /api/posts/[id] — un post (404 si es de una marca que no puedes ver). */
export async function GET(
  req: Request,
  { params }: { params: { id: string } }
) {
  const caller = await requireCaller(req);
  if (caller instanceof Response) return caller;
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  const row = await findPost(sql, params.id);
  if (!row || !callerCanSeeBrand(caller, String(row.brand_id))) {
    return Response.json(NOT_FOUND, { status: 404 });
  }
  return Response.json({ post: rowToPost(row) });
}

/**
 * PATCH /api/posts/[id] — editar, aprobar o programar (reglas en
 * lib/approval.ts planPostPatch).
 * - { approved: true } y { status: "scheduled", scheduled_at } solo una
 *   persona owner o aprobador con acceso a la marca (approved_by = su id);
 *   un agente o un editor reciben 403 aunque manden approved=true.
 * - El lector no edita. Quien no ve la marca recibe 404.
 * - { status: "draft" } o { approved: false } desprograma / quita aprobación.
 * - { text?, kind?, account_ids?, media_ids?, scheduled_at? } edita; si el
 *   post estaba aprobado, pierde la aprobación y vuelve a borrador.
 */
export async function PATCH(
  req: Request,
  { params }: { params: { id: string } }
) {
  const caller = await requireCaller(req);
  if (caller instanceof Response) return caller;
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  const existing = await findPost(sql, params.id);
  if (!existing) {
    return Response.json(NOT_FOUND, { status: 404 });
  }
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Cuerpo JSON inválido." }, { status: 400 });
  }
  if (!body || typeof body !== "object") {
    return Response.json({ error: "Cuerpo JSON inválido." }, { status: 400 });
  }
  const decision = planPostPatch(
    rowToPost(existing),
    body,
    actorFromCaller(caller),
    new Date().toISOString()
  );
  if (!decision.ok) return deniedResponse(decision);
  const next = decision.plan;
  // Si se cambia la lista de medios, deben ser de la misma marca del post.
  if (Array.isArray(body.media_ids)) {
    const foreign = await denyForeignMedia(sql, String(existing.brand_id), next.media_ids);
    if (foreign) return foreign;
  }
  // Un borrador con un problema grave de los candados no se aprueba ni se programa.
  const guard = await guardPatchedPost(sql, existing, next);
  if (guard.denied) return guard.denied;
  // La condición sobre updated_at evita pisar un cambio concurrente (p. ej.
  // que la cola lo esté publicando justo ahora).
  const rows = (await sql`
    UPDATE posts
    SET kind = ${next.kind}, text = ${next.text},
        account_ids = ${JSON.stringify(next.account_ids)}::jsonb,
        media_ids = ${JSON.stringify(next.media_ids)}::jsonb,
        status = ${next.status}, scheduled_at = ${next.scheduled_at},
        approved = ${next.approved}, approved_at = ${next.approved_at},
        approved_by = ${next.approved_by},
        updated_at = now()
    WHERE id = ${params.id} AND status NOT IN ('publishing', 'published')
    RETURNING *
  `) as Record<string, unknown>[];
  if (!rows[0]) {
    return Response.json(
      { error: "El post cambió de estado (se está publicando o ya se publicó)." },
      { status: 409 }
    );
  }
  const saved = await savePostExtras(sql, params.id, guard.result);
  return Response.json({ post: rowToPost(saved ?? rows[0]) });
}

/** DELETE /api/posts/[id] — eliminar un post (owner o aprobador de esa marca). */
export async function DELETE(
  req: Request,
  { params }: { params: { id: string } }
) {
  const user = await requireRole(req, APPROVER_ROLES);
  if (user instanceof Response) return user;
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  const existing = await findPost(sql, params.id);
  if (!existing || !brandAllowed(user, String(existing.brand_id))) {
    return Response.json(NOT_FOUND, { status: 404 });
  }
  await sql`DELETE FROM posts WHERE id = ${params.id}`;
  return Response.json({ ok: true });
}
