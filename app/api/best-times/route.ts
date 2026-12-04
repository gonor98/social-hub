import { denyBrandAccess } from "../../../lib/users";
import { badRequest } from "../../../lib/api-helpers";
import { choosePlatforms } from "../../../lib/autopilot-run";
import { dbNotConfiguredResponse, getSql } from "../../../lib/db";
import { bestTimesFor, loadBrand, loadHistory, loadProfile } from "../../../lib/hub-data";
import { isPlatform } from "../../../lib/platform-specs";
import { localParts } from "../../../lib/tz";

/**
 * GET /api/best-times?brand_id=&platform= — mejores días y horas por red con
 * los datos propios de la marca (posts publicados + métricas); si hay pocos,
 * se mezclan con valores por defecto documentados en lib/best-times.ts.
 */
export async function GET(req: Request) {
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  const params = new URL(req.url).searchParams;
  const brandId = params.get("brand_id");
  if (!brandId) return badRequest("Falta brand_id.");
  const denied = await denyBrandAccess(req, brandId);
  if (denied) return denied;
  const brand = await loadBrand(sql, brandId);
  if (!brand) return badRequest("Marca no encontrada.", 404);
  const profile = await loadProfile(sql, brandId);
  const history = await loadHistory(sql, brandId, localParts(new Date(), profile.timezone).ymd);
  const asked = params.get("platform");
  const platforms = isPlatform(asked) ? [asked] : choosePlatforms(undefined, history.accounts, profile);
  const results = bestTimesFor(profile, history, platforms);
  return Response.json({
    brand_id: brandId,
    timezone: profile.timezone,
    results: platforms.map((p) => results[p]).filter(Boolean),
  });
}
