import { denyBrandAccess, requireBrandWrite } from "../../../lib/users";
import { badRequest, readJsonObject } from "../../../lib/api-helpers";
import { dbNotConfiguredResponse, getSql } from "../../../lib/db";
import { loadBrand } from "../../../lib/hub-data";
import { notifyNewDrafts } from "../../../lib/push";
import { createRecycleDrafts, recycleCandidates } from "../../../lib/recycle-run";

/** GET /api/recycle?brand_id= — posts de hace más de 60 días que funcionaron arriba del promedio. */
export async function GET(req: Request) {
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  const brandId = new URL(req.url).searchParams.get("brand_id");
  if (!brandId) return badRequest("Falta brand_id.");
  const denied = await denyBrandAccess(req, brandId);
  if (denied) return denied;
  if (!(await loadBrand(sql, brandId))) return badRequest("Marca no encontrada.", 404);
  return Response.json({ brand_id: brandId, candidates: await recycleCandidates(sql, brandId) });
}

/**
 * POST /api/recycle — { brand_id, post_id | post_ids (máx. 5), platform? }.
 * Crea la versión nueva como BORRADOR (ai_generated=true, source_post_id).
 */
export async function POST(req: Request) {
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  const body = await readJsonObject(req);
  if (body instanceof Response) return body;
  const who = await requireBrandWrite(req, typeof body.brand_id === "string" ? body.brand_id : null);
  if (who instanceof Response) return who;
  const outcome = await createRecycleDrafts(sql, body);
  if (!outcome.ok) return Response.json({ error: outcome.error }, { status: outcome.status });
  if (who.kind === "agent" && outcome.drafts.length > 0 && typeof body.brand_id === "string") {
    await notifyNewDrafts(sql, body.brand_id);
  }
  return Response.json(outcome, { status: 201 });
}
