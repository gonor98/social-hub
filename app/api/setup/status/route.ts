// GET /api/setup/status: qué está listo y qué falta para que Social Hub
// funcione. Solo la sesión de Gonzalo (o Nat). Devuelve únicamente
// booleanos y URLs públicas: nunca valores de variables ni secretos.

import { requireOwner } from "@/lib/auth";
import { getSetupStatus } from "@/lib/setup-status";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const denied = await requireOwner(request);
  if (denied) return denied;
  const url = new URL(request.url);
  // ?parte=redes: solo lo que necesita /cuentas, sin consultar la base.
  const status = await getSetupStatus(url.origin, { skipDatabase: url.searchParams.get("parte") === "redes" });
  return Response.json(status, { headers: { "Cache-Control": "no-store" } });
}
