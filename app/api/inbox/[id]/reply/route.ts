import { randomUUID } from "crypto";
import { NextRequest } from "next/server";
import { requireApproval } from "@/lib/approval";
import { brandAllowed } from "@/lib/auth";
import { dbNotConfiguredResponse, getSql } from "@/lib/db";
import { sendInboxReply } from "@/lib/inbox-reply";
import type { Platform } from "@/lib/types";

// POST /api/inbox/[id]/reply — { body, approved: true }.
// Solo una persona owner o aprobador (con acceso a la marca de la cuenta),
// con su sesión, desde el Inbox de la web: es ella quien da el clic final.
// Un agente o un editor reciben 403 aunque manden approved=true; dejan un
// borrador con PATCH /api/inbox/[id] { draft_reply }.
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
  const user = await requireApproval(req, payload);
  if (user instanceof Response) return user;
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
    SELECT t.id, t.account_id, t.platform, a.brand_id FROM inbox_threads t
    LEFT JOIN social_accounts a ON a.id = t.account_id
    WHERE t.id = ${params.id}
  `) as { id: string; account_id: string; platform: string; brand_id: string | null }[];
  if (!threads[0] || !brandAllowed(user, threads[0].brand_id)) {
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
