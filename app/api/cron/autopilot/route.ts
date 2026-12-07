// POST /api/cron/autopilot?brand_id= — autopiloto diario. Solo el cron
// (Authorization: Bearer <CRON_SECRET>). Deja BORRADORES para los próximos
// días; nunca aprueba, programa ni publica.
//
// Dos frenos para no llenar la cola de ruido:
//   - Sin IA configurada no hace nada (las plantillas a diario no aportan).
//   - Si la marca ya tiene muchos borradores de IA esperando revisión, espera.

import { NextResponse } from "next/server";
import { aiStatus } from "@/lib/ai/providers";
import { runAutopilot } from "@/lib/autopilot-run";
import { dbNotConfiguredResponse, getSql } from "@/lib/db";
import { notifyNewDrafts } from "@/lib/push";
import { getCaller } from "@/lib/users";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Días que llena cada corrida y tope de borradores de IA sin revisar por marca. */
const DAILY_AUTOPILOT_DAYS = 3;
const MAX_PENDING_AI_DRAFTS = 10;

export async function POST(request: Request) {
  const caller = await getCaller(request.headers);
  if (!caller) return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  if (caller.kind !== "cron") {
    return NextResponse.json({ error: "Esto solo lo corre el cron con CRON_SECRET." }, { status: 403 });
  }
  const sql = getSql();
  if (!sql) return dbNotConfiguredResponse();
  const brandId = new URL(request.url).searchParams.get("brand_id");
  if (!brandId) return NextResponse.json({ error: "brand_id es obligatorio." }, { status: 400 });

  if (!aiStatus().providers.some((p) => p.usable)) {
    return NextResponse.json({
      skipped: true,
      reason: "Sin IA configurada. El autopiloto diario empieza solo cuando exista una llave gratis (GEMINI_API_KEY).",
    });
  }
  const pending = await sql`
    SELECT COUNT(*)::int AS n FROM posts
    WHERE brand_id = ${brandId} AND status = 'draft' AND approved = false AND ai_generated = true
      AND (scheduled_at IS NULL OR scheduled_at >= ${new Date().toISOString()})`;
  const waiting = Number(pending[0]?.n ?? 0);
  if (waiting >= MAX_PENDING_AI_DRAFTS) {
    return NextResponse.json({
      skipped: true,
      reason: `La marca ya tiene ${waiting} borradores de IA esperando revisión. No se crean más hasta que alguien los revise.`,
    });
  }
  const outcome = await runAutopilot(sql, { brand_id: brandId, days: DAILY_AUTOPILOT_DAYS }, "cron");
  if (!outcome.ok) return NextResponse.json({ error: outcome.error }, { status: outcome.status });
  // Avisa a quien aprueba que hay borradores nuevos (nunca falla ni bloquea).
  if (outcome.drafts.length > 0) await notifyNewDrafts(sql, brandId);
  return NextResponse.json(outcome, { status: 201 });
}
