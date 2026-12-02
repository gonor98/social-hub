import { NextRequest } from "next/server";
import { dbNotConfiguredResponse, getSql } from "@/lib/db";
import type { InboxMessage, InboxThread } from "@/lib/types";

// GET /api/inbox/[id] — hilo con sus mensajes.
// PATCH /api/inbox/[id] — { needs_follow_up?: boolean, unread?: boolean }.
export async function GET(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  const rows = (await sql`
    SELECT id, account_id, platform, contact_name, contact_handle,
           last_message, unread, needs_follow_up, updated_at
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
  const body = (await req.json()) as {
    needs_follow_up?: boolean;
    unread?: boolean;
  };
  if (
    typeof body.needs_follow_up !== "boolean" &&
    typeof body.unread !== "boolean"
  ) {
    return Response.json(
      { error: "Nada que actualizar. Envía needs_follow_up o unread." },
      { status: 400 }
    );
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
  return Response.json({ ok: true });
}
