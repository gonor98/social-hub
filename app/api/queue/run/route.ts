// /api/queue/run — ejecuta runDuePosts: publica los posts programados,
// aprobados por Gonzalo (approved_by='owner') y vencidos.
// Quién puede correrlo:
//   - Gonzalo con su sesión (POST, cuerpo opcional { "brandId": "..." }).
//   - El cron con Authorization: Bearer <CRON_SECRET> (GET para Vercel Cron,
//     o POST). Query opcional ?brand_id=.
// Los agentes (MCP_TOKEN) NO pueden: el middleware y esta ruta los rechazan.
// Esto no aprueba nada: solo publica lo que Gonzalo ya aprobó.

import { NextRequest, NextResponse } from "next/server";
import { getPrincipal } from "@/lib/auth";
import { dbNotConfiguredResponse, getSql } from "@/lib/db";
import { runDuePosts } from "@/lib/publish";

async function run(request: NextRequest, brandId: string | undefined) {
  const principal = await getPrincipal(request.headers);
  if (principal !== "owner" && principal !== "cron") {
    return NextResponse.json(
      {
        error:
          principal === null
            ? "No autorizado: sesión de Gonzalo o Bearer CRON_SECRET."
            : "Los agentes no pueden correr la cola de publicación.",
      },
      { status: principal === null ? 401 : 403 }
    );
  }
  if (!getSql()) return dbNotConfiguredResponse();
  return NextResponse.json(await runDuePosts(brandId));
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as {
    brandId?: string;
  } | null;
  return run(request, body?.brandId ?? request.nextUrl.searchParams.get("brand_id") ?? undefined);
}

export async function GET(request: NextRequest) {
  return run(request, request.nextUrl.searchParams.get("brand_id") ?? undefined);
}
