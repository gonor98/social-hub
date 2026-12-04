import { NextRequest } from "next/server";
import { callerCanEdit, callerCanSeeBrand, readOnlyResponse, requireCaller, type Caller } from "@/lib/auth";
import { dbNotConfiguredResponse, getSql, type Sql } from "@/lib/db";
import type { InboxMessage, InboxThread } from "@/lib/types";

const MAX_DRAFT = 5000;

/** true si el hilo existe y quien llama puede ver la marca de su cuenta. */
async function threadVisible(sql: Sql, caller: Caller, id: string): Promise<boolean> {
  const rows = (await sql`
    SELECT a.brand_id FROM inbox_threads t
    LEFT JOIN social_accounts a ON a.id = t.account_id
    WHERE t.id = ${id}
  `) as { brand_id: string | null }[];
  if (!rows[0]) return false;
  return callerCanSeeBrand(caller, rows[0].brand_id);
}

// GET /api/inbox/[id] — hilo con sus mensajes.
// PATCH /api/inbox/[id] — { needs_follow_up?: boolean, unread?: boolean,
//   draft_reply?: string | null }. draft_reply es un BORRADOR: nunca se envía
//   desde aquí; un owner o aprobador lo revisa y lo manda desde el Inbox de
//   la web. Editores y agentes pueden dejar borradores; el lector solo mira.
// Quien no ve la marca de la cuenta del hilo recibe 404.
export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const caller = await requireCaller(req);
  if (caller instanceof Response) return caller;
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  if (!(await threadVisible(sql, caller, params.id))) {
    return Response.json({ error: "Hilo no encontrado." }, { status: 404 });
  }
  const rows = (await sql`
    SELECT id, account_id, platform, contact_name, contact_handle,
           last_message, unread, needs_follow_up, draft_reply, updated_at,
           ai_category, ai_priority, ai_sentiment, ai_triaged_at, draft_reply_ai, ai_provider, ai_model
    FROM inbox_threads WHERE id = ${params.id}
  `) as InboxThread[];
  if (!rows[0]) {
    return Response.json({ error: "Hilo no encontrado." }, { status: 404 });
  }
  const messages = (await sql`
    SELECT id, thread_id, sender, body, incoming, created_at
    FROM inbox_messages WHERE thread_id = ${params.id}
    ORDER BY created_at ASC
  `) as InboxMessage[];
  return Response.json({ thread: { ...rows[0], messages } });
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const caller = await requireCaller(req);
  if (caller instanceof Response) return caller;
  if (!callerCanEdit(caller)) return readOnlyResponse();
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  const body = (await req.json().catch(() => null)) as {
    needs_follow_up?: unknown;
    unread?: unknown;
    draft_reply?: unknown;
  } | null;
  const hasDraft =
    body !== null &&
    "draft_reply" in body &&
    (body.draft_reply === null || typeof body.draft_reply === "string");
  if (
    !body ||
    (typeof body.needs_follow_up !== "boolean" &&
      typeof body.unread !== "boolean" &&
      !hasDraft)
  ) {
    return Response.json(
      { error: "Nada que actualizar. Envía needs_follow_up, unread o draft_reply." },
      { status: 400 }
    );
  }
  if (!(await threadVisible(sql, caller, params.id))) {
    return Response.json({ error: "Hilo no encontrado." }, { status: 404 });
  }
  // Consultas estáticas (el cliente Neon no expone .query para SET dinámico).
  if (typeof body.needs_follow_up === "boolean") {
    await sql`
      UPDATE inbox_threads
      SET needs_follow_up = ${body.needs_follow_up}, updated_at = now()
      WHERE id = ${params.id}
    `;
  }
  if (typeof body.unread === "boolean") {
    await sql`
      UPDATE inbox_threads
      SET unread = ${body.unread}, updated_at = now()
      WHERE id = ${params.id}
    `;
  }
  if (hasDraft) {
    const draft =
      typeof body.draft_reply === "string" && body.draft_reply.trim() !== ""
        ? body.draft_reply.slice(0, MAX_DRAFT)
        : null;
    await sql`
      UPDATE inbox_threads
      SET draft_reply = ${draft}, draft_reply_ai = false, updated_at = now()
      WHERE id = ${params.id}
    `;
  }
  return Response.json({ ok: true });
}
