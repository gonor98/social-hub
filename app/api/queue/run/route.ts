// POST /api/queue/run — ejecuta runDuePosts: publica los posts
// programados, aprobados y vencidos (opcionalmente de una marca).
// Protección: si MCP_TOKEN está configurado, exige
// Authorization: Bearer <MCP_TOKEN>. Sin MCP_TOKEN configurado, el
// endpoint queda abierto en local; configúralo siempre en Vercel.
// La aprobación sigue siendo obligatoria: runDuePosts solo toma posts con
// approved=true en la base de datos.
// Cuerpo opcional: { "brandId": "..." }

import { NextRequest, NextResponse } from "next/server";
import { dbNotConfiguredResponse, getSql } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { runDuePosts } from "@/lib/publish";

export async function POST(request: NextRequest) {
  const mcpToken = getEnv("MCP_TOKEN");
  if (mcpToken) {
    const auth = request.headers.get("authorization") ?? "";
    if (auth !== `Bearer ${mcpToken}`) {
      return NextResponse.json(
        { error: "No autorizado. Falta o no coincide el token MCP." },
        { status: 401 }
      );
    }
  }
  if (!getSql()) return dbNotConfiguredResponse();

  const body = (await request.json().catch(() => null)) as {
    brandId?: string;
  } | null;
  const summary = await runDuePosts(body?.brandId);
  return NextResponse.json(summary);
}
