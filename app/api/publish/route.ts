// POST /api/publish — publica un post por id.
// Exige approved=true en el cuerpo Y en la base de datos: nada se publica
// sin aprobación explícita de Gonzalo (ver lib/approval.ts y lib/publish.ts).
// Cuerpo: { "postId": "...", "approved": true }

import { NextRequest, NextResponse } from "next/server";
import { approvalErrorResponse, assertApproved } from "@/lib/approval";
import { dbNotConfiguredResponse, getSql } from "@/lib/db";
import { publishPost } from "@/lib/publish";

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as {
    postId?: string;
    approved?: boolean;
  } | null;
  if (!body?.postId) {
    return NextResponse.json(
      { error: "Falta postId en el cuerpo." },
      { status: 400 }
    );
  }
  if (!assertApproved(body).ok) return approvalErrorResponse();
  if (!getSql()) return dbNotConfiguredResponse();

  const result = await publishPost(body.postId);
  const status =
    result.outcome === "published"
      ? 200
      : result.outcome === "manual"
        ? 200
        : 502;
  return NextResponse.json(result, { status });
}
