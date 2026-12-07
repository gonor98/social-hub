import { requireApproverForBrand } from "../../../../../../../lib/users";
import { badRequest, jsonObject, readJsonObject } from "../../../../../../../lib/api-helpers";
import { normalizeProfile } from "../../../../../../../lib/brand-profile";
import { dbNotConfiguredResponse, getSql } from "../../../../../../../lib/db";
import { loadProfile, saveProfile } from "../../../../../../../lib/hub-data";

/**
 * PATCH /api/brands/[id]/profile/proposals/[pid] — { action: "apply" | "discard" }.
 * Solo owner o aprobador con acceso a ESA marca: aplicar cambia el perfil;
 * descartar solo cierra la propuesta. La propuesta debe ser de la marca de la URL.
 */
export async function PATCH(req: Request, { params }: { params: { id: string; pid: string } }) {
  const who = await requireApproverForBrand(req, params.id);
  if (who instanceof Response) return who;
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  const body = await readJsonObject(req);
  if (body instanceof Response) return body;
  if (body.action !== "apply" && body.action !== "discard") {
    return badRequest('action debe ser "apply" o "discard".');
  }
  const rows = await sql`
    SELECT * FROM brand_profile_proposals WHERE id = ${params.pid} AND brand_id = ${params.id}
  `;
  const proposal = rows[0];
  if (!proposal) return badRequest("Propuesta no encontrada.", 404);
  if (proposal.status !== "pending") return badRequest("La propuesta ya se decidió.", 409);
  let profile = null;
  if (body.action === "apply") {
    const current = await loadProfile(sql, params.id);
    profile = await saveProfile(sql, normalizeProfile(jsonObject(proposal.proposed), current));
  }
  const status = body.action === "apply" ? "applied" : "discarded";
  await sql`UPDATE brand_profile_proposals SET status = ${status}, decided_at = now() WHERE id = ${params.pid} AND brand_id = ${params.id}`;
  return Response.json({ ok: true, status, profile });
}
