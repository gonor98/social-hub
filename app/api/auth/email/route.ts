// POST /api/auth/email — { "email": "..." }: pide un enlace para entrar.
// Lo dispara la persona que quiere entrar (no un agente: el middleware cierra
// esta ruta al bearer de MCP_TOKEN/CRON_SECRET). La respuesta es la misma
// esté o no el correo en la lista blanca. Sin SMTP, en desarrollo el enlace
// sale solo en la consola del servidor; en producción no se manda nada.

import { NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { requestMagicLink } from "@/lib/magic-link";
import { defaultLoginLinkSender } from "@/lib/mailer";
import { appBaseUrl } from "@/lib/oidc";
import { clientIp } from "@/lib/rate-limit";
import { loginMethods, ownerAuthConfigured } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const send = defaultLoginLinkSender();
  const baseUrl = appBaseUrl();
  const sql = getSql();
  if (!send || !baseUrl || !sql || !loginMethods().email || !ownerAuthConfigured()) {
    return NextResponse.json(
      { error: "Entrar con enlace por correo no está configurado." },
      { status: 503 }
    );
  }
  const body = (await request.json().catch(() => null)) as { email?: unknown } | null;
  const result = await requestMagicLink(
    { email: body?.email, ip: clientIp(request.headers) },
    { sql, send, baseUrl }
  );
  const res = NextResponse.json(result.body, { status: result.status });
  res.headers.set("Cache-Control", "no-store");
  return res;
}
