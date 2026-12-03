// POST /api/publish — publica un post por id, ahora.
// Solo con la sesión de Gonzalo y approved=true en el cuerpo, y además el
// post debe estar aprobado por él en la base (approved_by='owner'). Un agente
// recibe 403 aunque mande approved=true (ver lib/approval.ts y lib/publish.ts).
// Cuerpo: { "postId": "...", "approved": true }

import { NextRequest, NextResponse } from "next/server";
import { requireOwnerApproval } from "@/lib/approval";
import { dbNotConfiguredResponse, getSql } from "@/lib/db";
import { publishPost } from "@/lib/publish";

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as {
    postId?: string;
    post_id?: string;
    approved?: boolean;
  } | null;
  const denied = await requireOwnerApproval(request, body);
  if (denied) return denied;
  const postId = body?.postId ?? body?.post_id;
  if (!postId) {
    return NextResponse.json(
      { error: "Falta postId en el cuerpo." },
      { status: 400 }
    );
  }
  if (!getSql()) return dbNotConfiguredResponse();

  const result = await publishPost(postId);
  const status =
    result.outcome === "published"
      ? 200
      : result.outcome === "manual"
        ? 200
        : 502;
  return NextResponse.json(result, { status });
}
