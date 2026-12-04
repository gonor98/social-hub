import { brandForbiddenResponse, callerCanSeeBrand, requireCaller } from "../../../lib/users";
import { badRequest } from "../../../lib/api-helpers";
import { dbNotConfiguredResponse, getSql } from "../../../lib/db";
import { loadBrands } from "../../../lib/hub-data";
import { reportToMarkdown, type BrandReport } from "../../../lib/reports";
import { brandReport } from "../../../lib/reports-run";

/**
 * GET /api/reports?brand_id=&period=semana|mes&format=json|markdown&ai=1
 * Resumen por marca: seguidores, alcance, mejores posts y qué hacer la
 * próxima semana. Sin brand_id devuelve todas las marcas (sin IA). Solo lee.
 */
export async function GET(req: Request) {
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  const q = new URL(req.url).searchParams;
  const period = q.get("period") === "mes" ? "mes" : "semana";
  const format = q.get("format") === "markdown" ? "markdown" : "json";
  const brandId = q.get("brand_id");
  const caller = await requireCaller(req);
  if (caller instanceof Response) return caller;
  if (brandId && !callerCanSeeBrand(caller, brandId)) return brandForbiddenResponse();
  const ai = q.get("ai") === "1" && !!brandId;

  const ids = brandId ? [brandId] : (await loadBrands(sql)).map((b) => b.id).filter((id) => callerCanSeeBrand(caller, id));
  const reports: BrandReport[] = [];
  for (const id of ids) {
    const r = await brandReport(sql, id, period, { ai });
    if (r) reports.push(r.report);
  }
  if (brandId && reports.length === 0) return badRequest("Marca no encontrada.", 404);

  if (format === "markdown") {
    const md = reports.map(reportToMarkdown).join("\n\n---\n\n");
    const name = `reporte-${period}-${brandId ?? "todas"}-${reports[0]?.range.to ?? "hoy"}.md`;
    return new Response(md, {
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": `attachment; filename="${name.replace(/[^a-z0-9._-]/gi, "-")}"`,
      },
    });
  }
  return Response.json({ period, reports });
}
