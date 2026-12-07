// GET /api/users — el equipo (solo owners, para /equipo).
// Nadie se da de alta aquí: las personas aparecen la primera vez que entran
// con un correo de la lista blanca (ALLOWED_EMAILS / OWNER_EMAILS).
// No está en AGENT_RULES: los agentes no ven ni tocan el equipo.

import { NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { ROLES, ROLE_DESCRIPTIONS, ROLE_LABELS } from "@/lib/roles";
import { PSEUDO_OWNER_ID } from "@/lib/session";
import { allowedEmails, lastLoginLinks, listTeam, requireRole } from "@/lib/users";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const actor = await requireRole(request, ["owner"]);
  if (actor instanceof Response) return actor;
  const sql = getSql();
  if (!sql) return NextResponse.json({ error: "Base de datos no configurada." }, { status: 503 });
  try {
    const [members, brands, links] = await Promise.all([
      listTeam(sql),
      sql`SELECT id, name FROM brands ORDER BY name ASC`,
      lastLoginLinks(sql),
    ]);
    const known = new Set(members.map((m) => m.email));
    const res = NextResponse.json({
      me: { id: actor.id, pseudo: actor.id === PSEUDO_OWNER_ID },
      members,
      // Correos de la lista que todavía no han entrado ni una vez.
      pending: allowedEmails().filter((e) => !known.has(e)),
      // Último enlace de entrada que un owner creó para cada correo que todavía no entra
      // (los de quienes ya entraron van en members[].lastLoginLink).
      pending_links: Object.fromEntries(
        allowedEmails()
          .filter((e) => !known.has(e) && links.has(e))
          .map((e) => [e, links.get(e)])
      ),
      brands: brands.map((b) => ({ id: String(b.id), name: String(b.name) })),
      roles: ROLES.map((r) => ({ id: r, label: ROLE_LABELS[r], description: ROLE_DESCRIPTIONS[r] })),
    });
    res.headers.set("Cache-Control", "no-store");
    return res;
  } catch {
    return NextResponse.json(
      { error: "No se pudo leer el equipo. ¿Ya corriste npm run db:migrate?" },
      { status: 500 }
    );
  }
}
