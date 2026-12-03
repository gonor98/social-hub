import { randomUUID } from "crypto";
import { NextRequest } from "next/server";
import { requireOwnerApproval } from "@/lib/approval";
import { dbNotConfiguredResponse, getSql } from "@/lib/db";
import { sendInboxReply } from "@/lib/inbox-reply";
import type { Platform } from "@/lib/types";

// POST /api/inbox/[id]/reply — { body, approved: true }.
// Solo Gonzalo, con su sesión, desde el Inbox de la web: es él quien da el
// clic final. Un agente recibe 403 aunque mande approved=true; los agentes
// dejan un borrador con PATCH /api/inbox/[id] { draft_reply }.
// Guarda la respuesta y, cuando la plataforma lo permite en v1, la envía; si
// no, la devuelve como manual para copiar y pegar.
export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const payload = (await req.json().catch(() => null)) as {
    body?: unknown;
    approved?: boolean;
  } | null;
  const denied = await requireOwnerApproval(req, payload);
  if (denied) return denied;
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  const text = typeof payload?.body === "string" ? payload.body.trim() : "";
  if (!text) {
    return Response.json(
      { error: "El texto de la respuesta está vacío." },
      { status: 400 }
    );
  }
  const threads = (await sql`
    SELECT id, account_id, platform FROM inbox_threads WHERE id = ${params.id}
  `) as { id: string; account_id: string; platform: string }[];
  if (!threads[0]) {
    return Response.json({ error: "Hilo no encontrado." }, { status: 404 });
  }
  const result = await sendInboxReply({
    threadId: params.id,
    accountId: threads[0].account_id,
    platform: threads[0].platform as Platform,
    text,
  });
  const messageId = randomUUID();
  await sql`
    INSERT INTO inbox_messages (id, thread_id, sender, body, incoming)
    VALUES (${messageId}, ${params.id}, 'Social Hub', ${text}, false)
  `;
  await sql`
    UPDATE inbox_threads
    SET last_message = ${text}, unread = false, draft_reply = NULL, updated_at = now()
    WHERE id = ${params.id}
  `;
  return Response.json({
    ok: true,
    sent: result.sent,
    manual: result.manual,
    note: result.note,
    message_id: messageId,
  });
}
