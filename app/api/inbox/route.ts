import { NextRequest } from "next/server";
import { brandForbiddenResponse, callerCanSeeBrand, requireCaller } from "@/lib/auth";
import { dbNotConfiguredResponse, getSql } from "@/lib/db";
import type { InboxThread } from "@/lib/types";

// GET /api/inbox?account_id= — hilos de una cuenta.
// GET /api/inbox?brand_id= — hilos de todas las cuentas de una marca.
// Una persona limitada a ciertas marcas solo ve el inbox de esas marcas.
export async function GET(req: NextRequest) {
  const caller = await requireCaller(req);
  if (caller instanceof Response) return caller;
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  const accountId = req.nextUrl.searchParams.get("account_id");
  const brandId = req.nextUrl.searchParams.get("brand_id");
  if (!accountId && !brandId) {
    return Response.json(
      { error: "Falta account_id o brand_id." },
      { status: 400 }
    );
  }
  if (brandId && !callerCanSeeBrand(caller, brandId)) return brandForbiddenResponse();
  if (accountId) {
    const acc = (await sql`SELECT brand_id FROM social_accounts WHERE id = ${accountId}`) as {
      brand_id: string;
    }[];
    if (acc[0] && !callerCanSeeBrand(caller, String(acc[0].brand_id))) {
      return brandForbiddenResponse();
    }
  }
  let threads: InboxThread[];
  if (accountId) {
    threads = (await sql`
      SELECT id, account_id, platform, contact_name, contact_handle,
             last_message, unread, needs_follow_up, draft_reply, updated_at,
             ai_category, ai_priority, ai_sentiment, ai_triaged_at, draft_reply_ai, ai_provider, ai_model
      FROM inbox_threads WHERE account_id = ${accountId}
      ORDER BY updated_at DESC
    `) as InboxThread[];
  } else {
    threads = (await sql`
      SELECT t.id, t.account_id, t.platform, t.contact_name, t.contact_handle,
             t.last_message, t.unread, t.needs_follow_up, t.draft_reply, t.updated_at,
             t.ai_category, t.ai_priority, t.ai_sentiment, t.ai_triaged_at, t.draft_reply_ai,
             t.ai_provider, t.ai_model
      FROM inbox_threads t
      JOIN social_accounts a ON a.id = t.account_id
      WHERE a.brand_id = ${brandId}
      ORDER BY t.updated_at DESC
    `) as InboxThread[];
  }
  return Response.json({ threads });
}
