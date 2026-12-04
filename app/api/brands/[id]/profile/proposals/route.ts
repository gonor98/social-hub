import { denyBrandAccess, requireBrandWrite } from "../../../../../../lib/users";
import { randomUUID } from "node:crypto";
import { getPrincipal } from "../../../../../../lib/auth";
import { badRequest, jsonObject, readJsonObject } from "../../../../../../lib/api-helpers";
import { diffProfiles, normalizeProfile } from "../../../../../../lib/brand-profile";
import { dbNotConfiguredResponse, getSql } from "../../../../../../lib/db";
import { iso, loadBrand, loadProfile } from "../../../../../../lib/hub-data";

function rowToProposal(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    brand_id: String(r.brand_id),
    proposed: jsonObject(r.proposed),
    note: String(r.note ?? ""),
    status: String(r.status),
    created_by: String(r.created_by),
    ai_generated: r.ai_generated === true,
    created_at: iso(r.created_at),
    decided_at: iso(r.decided_at),
  };
}

/** GET /api/brands/[id]/profile/proposals?status=pending — propuestas de cambio al perfil. */
export async function GET(req: Request, { params }: { params: { id: string } }) {
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  const denied = await denyBrandAccess(req, params.id);
  if (denied) return denied;
  const status = new URL(req.url).searchParams.get("status") ?? "pending";
  const rows = await sql`
    SELECT * FROM brand_profile_proposals WHERE brand_id = ${params.id} AND status = ${status}
    ORDER BY created_at DESC LIMIT 50
  `;
  return Response.json({ proposals: rows.map(rowToProposal) });
}

/**
 * POST /api/brands/[id]/profile/proposals — un agente (o el dueño) PROPONE
 * cambios al perfil: { changes: {...campos del perfil}, note? }. No cambia
 * nada: queda pendiente hasta que el dueño la aplique en /marcas.
 */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  const who = await requireBrandWrite(req, params.id);
  if (who instanceof Response) return who;
  const body = await readJsonObject(req);
  if (body instanceof Response) return body;
  const brand = await loadBrand(sql, params.id);
  if (!brand) return badRequest("Marca no encontrada.", 404);
  const changes =
    body.changes && typeof body.changes === "object" && !Array.isArray(body.changes)
      ? (body.changes as Record<string, unknown>)
      : null;
  if (!changes) return badRequest("Falta changes (objeto con los campos del perfil a cambiar).");
  const current = await loadProfile(sql, params.id);
  const next = normalizeProfile(changes, current);
  const keys = diffProfiles(current, next);
  if (keys.length === 0) return badRequest("La propuesta no cambia nada del perfil actual.");
  const proposed: Record<string, unknown> = {};
  for (const k of keys) proposed[k] = next[k as keyof typeof next];
  const principal = await getPrincipal(req.headers);
  const note = typeof body.note === "string" ? body.note.slice(0, 2000) : "";
  const rows = await sql`
    INSERT INTO brand_profile_proposals (id, brand_id, proposed, note, status, created_by, ai_generated)
    VALUES (${`prop-${randomUUID()}`}, ${params.id}, ${JSON.stringify(proposed)}::jsonb, ${note}, 'pending',
      ${principal ?? "desconocido"}, ${principal !== "owner"})
    RETURNING *
  `;
  return Response.json({ proposal: rowToProposal(rows[0]), changed: keys }, { status: 201 });
}
