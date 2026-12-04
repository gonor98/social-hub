// PATCH /api/users/[id] — { role?, brand_ids?, active? } (solo owners).
// DELETE /api/users/[id] — quita el acceso (active=false). No borra la fila
// para conservar quién aprobó qué. Para devolver el acceso: PATCH active=true.
// Reglas en lib/users.ts (updateTeamMember).

import { NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { requireRole, updateTeamMember, type TeamChange } from "@/lib/users";

export const dynamic = "force-dynamic";

async function apply(request: Request, id: string, change: TeamChange) {
  const actor = await requireRole(request, ["owner"]);
  if (actor instanceof Response) return actor;
  const sql = getSql();
  if (!sql) return NextResponse.json({ error: "Base de datos no configurada." }, { status: 503 });
  const result = await updateTeamMember(sql, actor, id, change);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ member: result.member });
}

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Cuerpo JSON inválido." }, { status: 400 });
  }
  const change: TeamChange = {};
  if ("role" in body) change.role = body.role;
  if ("brand_ids" in body) change.brand_ids = body.brand_ids;
  if ("active" in body) change.active = body.active;
  if (Object.keys(change).length === 0) {
    return NextResponse.json({ error: "Nada que cambiar: manda role, brand_ids o active." }, { status: 400 });
  }
  return apply(request, params.id, change);
}

export async function DELETE(request: Request, { params }: { params: { id: string } }) {
  return apply(request, params.id, { active: false });
}
