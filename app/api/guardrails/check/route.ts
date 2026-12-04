import { denyBrandAccess } from "../../../../lib/users";
import { badRequest, readJsonObject } from "../../../../lib/api-helpers";
import { dbNotConfiguredResponse, getSql } from "../../../../lib/db";
import { evaluatePostGuardrails } from "../../../../lib/post-extras";

/**
 * POST /api/guardrails/check — revisa un texto contra los candados de la marca.
 * Body: { brand_id, text, account_ids?, target_platform?, ai_generated?, kind? }
 * o { post_id } para revisar un post guardado. Solo lee: no cambia nada.
 */
export async function POST(req: Request) {
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  const body = await readJsonObject(req);
  if (body instanceof Response) return body;
  if (typeof body.post_id === "string") {
    const rows = await sql`SELECT * FROM posts WHERE id = ${body.post_id}`;
    const post = rows[0];
    if (!post) return badRequest("Post no encontrado.", 404);
    const deniedPost = await denyBrandAccess(req, String(post.brand_id));
    if (deniedPost) return deniedPost;
    const result = await evaluatePostGuardrails(sql, {
      brand_id: String(post.brand_id),
      text: String(post.text ?? ""),
      kind: post.kind,
      account_ids: post.account_ids,
      target_platform: post.target_platform,
      ai_generated: post.ai_generated === true,
    });
    return Response.json({ post_id: body.post_id, guardrails: result });
  }
  if (typeof body.brand_id !== "string" || !body.brand_id) return badRequest("Falta brand_id (o post_id).");
  if (typeof body.text !== "string") return badRequest("Falta text.");
  const denied = await denyBrandAccess(req, body.brand_id);
  if (denied) return denied;
  const result = await evaluatePostGuardrails(sql, {
    brand_id: body.brand_id,
    text: body.text.slice(0, 70000),
    kind: typeof body.kind === "string" ? (body.kind as "post") : undefined,
    account_ids: body.account_ids ?? [],
    target_platform: body.target_platform,
    ai_generated: body.ai_generated === true,
  });
  return Response.json({ guardrails: result });
}
