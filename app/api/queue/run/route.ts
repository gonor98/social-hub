// /api/queue/run — ejecuta runDuePosts: publica los posts programados,
// aprobados por una persona con permiso (owner o aprobador) y vencidos.
// Quién puede correrlo:
//   - Una persona owner o aprobador con su sesión (POST, cuerpo opcional
//     { "brandId": "..." }). Si está limitada a ciertas marcas, solo corre
//     esas.
//   - El cron con Authorization: Bearer <CRON_SECRET> (GET para Vercel Cron,
//     o POST). Query opcional ?brand_id=.
// El GET es SOLO del cron: una persona con sesión que abra esta URL (un enlace
// o una imagen en otra página, CSRF por GET) recibe 403; las personas usan POST,
// que el middleware protege con la revisión de origen.
// Los agentes (MCP_TOKEN), editores y lectores NO pueden.
// Esto no aprueba nada: solo publica lo que una persona ya aprobó.

import { NextRequest, NextResponse } from "next/server";
import { brandForbiddenResponse, brandScope, canApprove, getCaller } from "@/lib/auth";
import { dbNotConfiguredResponse, getSql } from "@/lib/db";
import { runDuePosts } from "@/lib/publish";

async function run(request: NextRequest, brandId: string | undefined, cronOnly = false) {
  const caller = await getCaller(request.headers);
  if (!caller) {
    return NextResponse.json(
      { error: "No autorizado: sesión de owner/aprobador o Bearer CRON_SECRET." },
      { status: 401 }
    );
  }
  if (cronOnly && caller.kind !== "cron") {
    return NextResponse.json(
      { error: "El GET de esta ruta es solo del cron (Bearer CRON_SECRET). Las personas usan POST." },
      { status: 403 }
    );
  }
  if (caller.kind === "agent") {
    return NextResponse.json(
      { error: "Los agentes no pueden correr la cola de publicación." },
      { status: 403 }
    );
  }
  let brands: string | string[] | undefined = brandId;
  if (caller.kind === "human") {
    if (!canApprove(caller.user.role)) {
      return NextResponse.json(
        { error: "Correr la cola es de owner o aprobador." },
        { status: 403 }
      );
    }
    const scope = brandScope(caller.user);
    if (scope) {
      if (brandId && !scope.includes(brandId)) return brandForbiddenResponse();
      brands = brandId ?? scope;
    }
  }
  if (!getSql()) return dbNotConfiguredResponse();
  return NextResponse.json(await runDuePosts(brands));
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as {
    brandId?: string;
  } | null;
  return run(request, body?.brandId ?? request.nextUrl.searchParams.get("brand_id") ?? undefined);
}

export async function GET(request: NextRequest) {
  return run(request, request.nextUrl.searchParams.get("brand_id") ?? undefined, true);
}
