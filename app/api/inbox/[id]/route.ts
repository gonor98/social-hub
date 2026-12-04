import { NextRequest } from "next/server";
import { dbNotConfiguredResponse, getSql } from "@/lib/db";
import type { InboxMessage, InboxThread } from "@/lib/types";

const MAX_DRAFT = 5000;

// GET /api/inbox/[id] — hilo con sus mensajes.
// PATCH /api/inbox/[id] — { needs_follow_up?: boolean, unread?: boolean,
//   draft_reply?: string | null }. draft_reply es un BORRADOR: nunca se envía
//   desde aquí; Gonzalo lo revisa y lo manda desde el Inbox de la web.
export async function GET(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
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
  const exists = (await sql`SELECT id FROM inbox_threads WHERE id = ${params.id}`) as { id: string }[];
  if (!exists[0]) {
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
