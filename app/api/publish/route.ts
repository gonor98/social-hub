// POST /api/publish — publica un post por id, ahora.
// Solo una persona owner o aprobador con su sesión, approved=true en el
// cuerpo y acceso a la marca del post; además el post debe tener una
// aprobación humana vigente en la base (approved_by). Un agente o un editor
// reciben 403 aunque manden approved=true (ver lib/approval.ts y lib/publish.ts).
// Cuerpo: { "postId": "...", "approved": true }

import { NextRequest, NextResponse } from "next/server";
import { requireApproval } from "@/lib/approval";
import { brandAllowed } from "@/lib/auth";
import { dbNotConfiguredResponse, getSql } from "@/lib/db";
import { publishPost } from "@/lib/publish";

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as {
    postId?: string;
    post_id?: string;
    approved?: boolean;
  } | null;
  const user = await requireApproval(request, body);
  if (user instanceof Response) return user;
  const postId = body?.postId ?? body?.post_id;
  if (!postId || typeof postId !== "string") {
    return NextResponse.json(
      { error: "Falta postId en el cuerpo." },
      { status: 400 }
    );
  }
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  const rows = await sql`SELECT brand_id FROM posts WHERE id = ${postId}`;
  if (!rows[0] || !brandAllowed(user, String(rows[0].brand_id))) {
    return NextResponse.json({ error: "Post no encontrado." }, { status: 404 });
  }

  const result = await publishPost(postId);
  const status =
    result.outcome === "published"
      ? 200
      : result.outcome === "manual"
        ? 200
        : 502;
  return NextResponse.json(result, { status });
}
