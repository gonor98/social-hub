// GET /api/accounts — lista las cuentas (sin tokens).
//   Query: ?brand_id=<id> (opcional; sin él, las de todas las marcas).
// DELETE /api/accounts — desconecta una cuenta: borra sus tokens cifrados
//   y la marca como disconnected. Query ?id=<id> o cuerpo { "id": ... }.
//   Solo owner o aprobador con acceso a la marca de la cuenta.
// Una persona limitada a ciertas marcas solo ve las cuentas de esas marcas.

import { NextRequest, NextResponse } from "next/server";
import {
  APPROVER_ROLES,
  brandAllowed,
  brandForbiddenResponse,
  callerBrandScope,
  callerCanSeeBrand,
  requireCaller,
  requireRole,
} from "@/lib/auth";
import { dbNotConfiguredResponse, getSql } from "@/lib/db";

export async function GET(request: NextRequest) {
  const caller = await requireCaller(request);
  if (caller instanceof Response) return caller;
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  const brandId = request.nextUrl.searchParams.get("brand_id");
  if (brandId && !callerCanSeeBrand(caller, brandId)) return brandForbiddenResponse();
  const rows = (brandId
    ? await sql`SELECT id, brand_id, platform, display_name, handle, external_id, status, scopes, connected_at, token_expires_at FROM social_accounts WHERE brand_id = ${brandId} ORDER BY platform ASC`
    : await sql`SELECT id, brand_id, platform, display_name, handle, external_id, status, scopes, connected_at, token_expires_at FROM social_accounts ORDER BY brand_id ASC, platform ASC`) as Record<
    string,
    unknown
  >[];
  const scope = callerBrandScope(caller);
  return NextResponse.json({
    accounts: scope ? rows.filter((r) => scope.includes(String(r.brand_id))) : rows,
  });
}

export async function DELETE(request: NextRequest) {
  const user = await requireRole(request, APPROVER_ROLES);
  if (user instanceof Response) return user;
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  let id = request.nextUrl.searchParams.get("id");
  if (!id) {
    try {
      const body = (await request.json()) as { id?: string };
      id = body.id ?? null;
    } catch {
      id = null;
    }
  }
  if (!id) {
    return NextResponse.json(
      { error: "Falta id de la cuenta (?id=... o cuerpo { id })." },
      { status: 400 }
    );
  }
  const found = (await sql`SELECT brand_id FROM social_accounts WHERE id = ${id}`) as {
    brand_id: string;
  }[];
  if (!found[0] || !brandAllowed(user, String(found[0].brand_id))) {
    return NextResponse.json({ error: "Cuenta no encontrada." }, { status: 404 });
  }
  const rows = (await sql`UPDATE social_accounts SET
    status = 'disconnected',
    encrypted_access_token = NULL,
    encrypted_refresh_token = NULL,
    token_expires_at = NULL
    WHERE id = ${id} RETURNING id`) as { id: string }[];
  if (rows.length === 0) {
    return NextResponse.json(
      { error: "Cuenta no encontrada." },
      { status: 404 }
    );
  }
  return NextResponse.json({ ok: true, id: rows[0].id });
}
