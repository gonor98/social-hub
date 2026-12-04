import { requireBrandWrite } from "../../../../lib/users";
import { readJsonObject } from "../../../../lib/api-helpers";
import { dbNotConfiguredResponse, getSql } from "../../../../lib/db";
import { triageInbox } from "../../../../lib/inbox-triage";

/**
 * POST /api/inbox/triage — { brand_id, thread_ids?, limit?, all? }.
 * Clasifica hilos (venta, soporte, queja, spam, otro) con prioridad y
 * sentimiento y deja un BORRADOR de respuesta. Nunca envía nada.
 */
export async function POST(req: Request) {
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  const body = await readJsonObject(req);
  if (body instanceof Response) return body;
  const who = await requireBrandWrite(req, typeof body.brand_id === "string" ? body.brand_id : null);
  if (who instanceof Response) return who;
  const outcome = await triageInbox(sql, body);
  if (!outcome.ok) return Response.json({ error: outcome.error }, { status: outcome.status });
  return Response.json(outcome);
}
