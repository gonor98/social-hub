// GET /api/queue — cola de publicación de una marca: posts en scheduled,
// publishing o failed, ordenados por fecha programada.
// Query: ?brand_id=<id> (obligatorio).

import { NextRequest, NextResponse } from "next/server";
import { denyBrandAccess } from "@/lib/auth";
import { dbNotConfiguredResponse, getSql } from "@/lib/db";

export async function GET(request: NextRequest) {
  const brandId = request.nextUrl.searchParams.get("brand_id");
  const denied = await denyBrandAccess(request, brandId);
  if (denied) return denied;
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  if (!brandId) {
    return NextResponse.json(
      { error: "Falta brand_id en la query (?brand_id=...)." },
      { status: 400 }
    );
  }
  const rows = (await sql`SELECT * FROM posts
    WHERE brand_id = ${brandId}
      AND status IN ('scheduled', 'publishing', 'failed')
    ORDER BY scheduled_at ASC NULLS LAST, created_at ASC`) as Record<
    string,
    unknown
  >[];
  return NextResponse.json({ queue: rows });
}
