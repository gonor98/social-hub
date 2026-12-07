import { brandForbiddenResponse, callerBrandScope, callerCanSeeBrand, requireBrandWrite, requireCaller } from "../../../lib/users";
import { getPrincipal } from "../../../lib/auth";
import { readJsonObject } from "../../../lib/api-helpers";
import { aiStatus } from "../../../lib/ai/providers";
import { listRuns, runAutopilot } from "../../../lib/autopilot-run";
import { dbNotConfiguredResponse, getSql } from "../../../lib/db";
import { notifyNewDrafts } from "../../../lib/push";

/**
 * GET /api/autopilot?brand_id= — últimas corridas y qué proveedores de IA hay (sin llaves).
 * Sin brand_id, una persona limitada a ciertas marcas solo ve las corridas de esas marcas.
 */
export async function GET(req: Request) {
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  const brandId = new URL(req.url).searchParams.get("brand_id");
  const caller = await requireCaller(req);
  if (caller instanceof Response) return caller;
  if (brandId && !callerCanSeeBrand(caller, brandId)) return brandForbiddenResponse();
  return Response.json({ runs: await listRuns(sql, brandId, 20, callerBrandScope(caller)), ai: aiStatus() });
}

/**
 * POST /api/autopilot — { brand_id, days?=7, start_date?, platforms? }.
 * Crea BORRADORES por red con fecha propuesta (status draft, approved=false,
 * ai_generated=true). Nunca aprueba, programa ni publica.
 */
export async function POST(req: Request) {
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  const body = await readJsonObject(req);
  if (body instanceof Response) return body;
  const who = await requireBrandWrite(req, typeof body.brand_id === "string" ? body.brand_id : null);
  if (who instanceof Response) return who;
  const principal = await getPrincipal(req.headers);
  const outcome = await runAutopilot(sql, body, principal ?? "desconocido");
  if (!outcome.ok) return Response.json({ error: outcome.error }, { status: outcome.status });
  if (who.kind === "agent" && outcome.drafts.length > 0) await notifyNewDrafts(sql, outcome.run.brand_id);
  return Response.json(outcome, { status: 201 });
}
