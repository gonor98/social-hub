import { denyBrandAccess } from "../../../../../lib/users";
import { requireOwner } from "../../../../../lib/auth";
import { badRequest, readJsonObject } from "../../../../../lib/api-helpers";
import { normalizeProfile } from "../../../../../lib/brand-profile";
import { dbNotConfiguredResponse, getSql } from "../../../../../lib/db";
import { loadBrand, loadProfile, saveProfile } from "../../../../../lib/hub-data";

/** GET /api/brands/[id]/profile — perfil de la marca (voz, candados, horarios). */
export async function GET(req: Request, { params }: { params: { id: string } }) {
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  const denied = await denyBrandAccess(req, params.id);
  if (denied) return denied;
  const brand = await loadBrand(sql, params.id);
  if (!brand) return badRequest("Marca no encontrada.", 404);
  return Response.json({ brand, profile: await loadProfile(sql, params.id) });
}

/**
 * PUT /api/brands/[id]/profile — guarda el perfil (solo la sesión del dueño).
 * Un agente no lo cambia: propone cambios en /profile/proposals.
 */
export async function PUT(req: Request, { params }: { params: { id: string } }) {
  const denied = await requireOwner(req);
  if (denied) return denied;
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  const body = await readJsonObject(req);
  if (body instanceof Response) return body;
  const brand = await loadBrand(sql, params.id);
  if (!brand) return badRequest("Marca no encontrada.", 404);
  const current = await loadProfile(sql, params.id);
  const profile = await saveProfile(sql, normalizeProfile(body, current));
  return Response.json({ brand, profile });
}
