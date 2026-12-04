// Rutas de multimarca e IA contra una base real en memoria (pglite):
// perfil y propuestas, candados (con el freno de aprobación), autopiloto,
// bandeja con IA, reportes, reciclaje, calendario y mejores horas.
// Sin llaves de IA: todo sale de plantillas. Nada se aprueba, programa,
// publica ni envía. Correr con: npm test

import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { SESSION_COOKIE, createSessionToken } from "../lib/auth";
import { getSql, resetSqlForTests } from "../lib/db";
import { addDays, localParts } from "../lib/tz";
import { migrate } from "../scripts/migrate";
import { GET as profileGet, PUT as profilePut } from "../app/api/brands/[id]/profile/route";
import { GET as proposalsGet, POST as proposalsPost } from "../app/api/brands/[id]/profile/proposals/route";
import { PATCH as proposalPatch } from "../app/api/brands/[id]/profile/proposals/[pid]/route";
import { POST as guardrailsCheck } from "../app/api/guardrails/check/route";
import { POST as postsPost } from "../app/api/posts/route";
import { PATCH as postPatch } from "../app/api/posts/[id]/route";
import { GET as autopilotGet, POST as autopilotPost } from "../app/api/autopilot/route";
import { POST as triagePost } from "../app/api/inbox/triage/route";
import { GET as reportsGet } from "../app/api/reports/route";
import { GET as recycleGet, POST as recyclePost } from "../app/api/recycle/route";
import { GET as calendarGet } from "../app/api/calendar/route";
import { GET as bestTimesGet } from "../app/api/best-times/route";

const MCP_TOKEN = "token-de-agente-de-prueba-0123456789abcdef";
const BRAND = "brand-ndg";
const PHONE = "33 1801 3015";
const AI_VARS = ["GEMINI_API_KEY", "GROQ_API_KEY", "OPENROUTER_API_KEY"];
let ownerCookie = "";

function req(url: string, method: string, who: "owner" | "agent" | "none", body?: unknown): NextRequest {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (who === "owner") headers.cookie = ownerCookie;
  if (who === "agent") headers.authorization = `Bearer ${MCP_TOKEN}`;
  return new NextRequest(`http://localhost${url}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const sql = () => getSql()!;
const p = (id: string) => ({ params: { id } });
const today = () => localParts(new Date(), "America/Mexico_City").ymd;

before(async () => {
  process.env.OWNER_PASSWORD = "una-frase-larga-de-prueba";
  process.env.SESSION_SECRET = "sesion-secreta-de-prueba-0123456789abcdef";
  process.env.MCP_TOKEN = MCP_TOKEN;
  process.env.CRON_SECRET = "token-de-cron-de-prueba-0123456789abcdef";
  for (const k of AI_VARS) delete process.env[k];
  process.env.DATABASE_URL = "pglite:";
  resetSqlForTests();
  await migrate();
  ownerCookie = `${SESSION_COOKIE}=${await createSessionToken()}`;
  await sql()`
    INSERT INTO social_accounts (id, brand_id, platform, display_name, handle, status)
    VALUES ('acc-ig', ${BRAND}, 'instagram', 'ndg IG', '@ndg', 'connected'),
           ('acc-fb', ${BRAND}, 'facebook', 'ndg FB', 'ndg', 'connected')
  `;
});

after(() => {
  delete process.env.DATABASE_URL;
  resetSqlForTests();
});

describe("perfil de marca y propuestas", () => {
  test("GET da un perfil por defecto", async () => {
    const res = await profileGet(req(`/api/brands/${BRAND}/profile`, "GET", "owner"), p(BRAND));
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.profile.timezone, "America/Mexico_City");
    assert.deepEqual(data.profile.banned_words, []);
  });

  test("el dueño guarda el perfil; un agente no puede (403)", async () => {
    const body = {
      voice: "Cercana y clara",
      pillars: ["SEO local", "Sitios que venden"],
      banned_words: ["Gratis"],
      required_data: [PHONE],
      base_hashtags: ["ndgstudio"],
      frequency: { instagram: 3, facebook: 2 },
    };
    const denied = await profilePut(req(`/api/brands/${BRAND}/profile`, "PUT", "agent", body), p(BRAND));
    assert.equal(denied.status, 403);
    const res = await profilePut(req(`/api/brands/${BRAND}/profile`, "PUT", "owner", body), p(BRAND));
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.deepEqual(data.profile.banned_words, ["gratis"]);
    assert.deepEqual(data.profile.base_hashtags, ["#ndgstudio"]);
    assert.equal(data.profile.frequency.instagram, 3);
  });

  test("un agente propone; solo el dueño aplica", async () => {
    const res = await proposalsPost(
      req(`/api/brands/${BRAND}/profile/proposals`, "POST", "agent", {
        changes: { audience: "Pymes de Guadalajara" },
        note: "Lo vi en los comentarios",
      }),
      p(BRAND)
    );
    assert.equal(res.status, 201);
    const { proposal, changed } = await res.json();
    assert.deepEqual(changed, ["audience"]);
    assert.equal(proposal.created_by, "agent");
    assert.equal(proposal.ai_generated, true);

    const list = await (await proposalsGet(req(`/api/brands/${BRAND}/profile/proposals`, "GET", "agent"), p(BRAND))).json();
    assert.equal(list.proposals.length, 1);

    const params = { params: { id: BRAND, pid: proposal.id } };
    const byAgent = await proposalPatch(req("/x", "PATCH", "agent", { action: "apply" }), params);
    assert.equal(byAgent.status, 403);
    const applied = await proposalPatch(req("/x", "PATCH", "owner", { action: "apply" }), params);
    assert.equal(applied.status, 200);
    const prof = await (await profileGet(req("/x", "GET", "owner"), p(BRAND))).json();
    assert.equal(prof.profile.audience, "Pymes de Guadalajara");
    assert.deepEqual(prof.profile.banned_words, ["gratis"], "lo demás no cambia");
  });
});

describe("candados y freno de aprobación", () => {
  test("POST /api/guardrails/check marca palabra prohibida y falta de dato", async () => {
    const res = await guardrailsCheck(
      req("/api/guardrails/check", "POST", "agent", { brand_id: BRAND, text: "Envío gratis hoy", account_ids: ["acc-ig"] })
    );
    const { guardrails } = await res.json();
    const codes = guardrails.issues.map((i: { code: string }) => i.code);
    assert.ok(codes.includes("palabra_prohibida"));
    assert.ok(codes.includes("falta_dato_obligatorio"));
    assert.equal(guardrails.blocking, true);
    assert.ok(guardrails.score < 5);
  });

  test("el dueño no puede crear aprobado un post con problema grave (422)", async () => {
    const res = await postsPost(
      req("/api/posts", "POST", "owner", { brand_id: BRAND, text: "Todo gratis", account_ids: ["acc-ig"], approved: true })
    );
    assert.equal(res.status, 422);
    const data = await res.json();
    assert.equal(data.guardrails.blocking, true);
    const n = await sql()`SELECT COUNT(*)::int AS n FROM posts WHERE text = 'Todo gratis'`;
    assert.equal(n[0].n, 0);
  });

  test("borrador con problema grave: se guarda, no se aprueba hasta corregirlo", async () => {
    const created = await postsPost(
      req("/api/posts", "POST", "agent", { brand_id: BRAND, text: "Diseño web gratis", account_ids: ["acc-ig"], ai_model: "x" })
    );
    assert.equal(created.status, 201);
    const { post } = await created.json();
    assert.equal(post.status, "draft");
    assert.equal(post.approved, false);
    assert.equal(post.ai_generated, true, "lo que crea un agente queda marcado como IA");
    assert.equal(post.ai_provider, "agente-mcp");
    assert.ok(post.guardrail_issues.some((i: { code: string }) => i.code === "palabra_prohibida"));

    const blocked = await postPatch(req(`/api/posts/${post.id}`, "PATCH", "owner", { approved: true }), p(post.id));
    assert.equal(blocked.status, 422);
    const still = await sql()`SELECT approved, status FROM posts WHERE id = ${post.id}`;
    assert.equal(still[0].approved, false);

    const fixed = await postPatch(
      req(`/api/posts/${post.id}`, "PATCH", "owner", { text: `Diseño web que vende. Llámanos: ${PHONE}` }),
      p(post.id)
    );
    assert.equal(fixed.status, 200);
    const ok = await postPatch(req(`/api/posts/${post.id}`, "PATCH", "owner", { approved: true }), p(post.id));
    assert.equal(ok.status, 200);
    const data = await ok.json();
    assert.equal(data.post.approved, true);
    assert.equal(data.post.guardrail_issues.filter((i: { severity: string }) => i.severity === "grave").length, 0);
  });
});

describe("autopiloto", () => {
  test("crea borradores por red (draft, sin aprobar, marcados como IA) y registra la corrida", async () => {
    const res = await autopilotPost(
      req("/api/autopilot", "POST", "agent", { brand_id: BRAND, days: 7, platforms: ["instagram", "facebook"] })
    );
    assert.equal(res.status, 201);
    const data = await res.json();
    assert.ok(data.drafts.length >= 4, `esperaba ~5 borradores, hubo ${data.drafts.length}`);
    assert.equal(data.run.requested_by, "agent");
    assert.equal(data.run.drafts_created, data.drafts.length);
    assert.equal(data.run.status, "ok_plantillas");

    const ids: string[] = data.run.post_ids;
    const all = await sql()`SELECT * FROM posts WHERE brand_id = ${BRAND}`;
    const mine = all.filter((r) => ids.includes(String(r.id)));
    assert.equal(mine.length, ids.length);
    for (const r of mine) {
      assert.equal(r.status, "draft");
      assert.equal(r.approved, false);
      assert.equal(r.approved_by, null);
      assert.equal(r.ai_generated, true);
      assert.equal(r.ai_provider, "plantilla");
      assert.ok(["instagram", "facebook"].includes(r.target_platform));
      assert.ok(r.scheduled_at, "lleva fecha propuesta");
      assert.ok(String(r.text).includes(PHONE), "agrega el dato obligatorio");
      assert.ok(!/gratis/i.test(String(r.text)));
    }
    const ig = mine.filter((r) => r.target_platform === "instagram").length;
    assert.equal(ig, 3, "frecuencia objetivo de IG: 3 por semana");

    const runs = await (await autopilotGet(req(`/api/autopilot?brand_id=${BRAND}`, "GET", "agent"))).json();
    assert.equal(runs.runs[0].id, data.run.id);
    assert.equal(runs.ai.fallback, "plantillas");
  });

  test("si el proveedor da 429 se registra el intento y se usan plantillas", async () => {
    process.env.GEMINI_API_KEY = "llave-falsa-de-prueba";
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response("{}", { status: 429 })) as typeof fetch;
    try {
      const res = await autopilotPost(
        req("/api/autopilot", "POST", "owner", { brand_id: "brand-finple", days: 3, platforms: ["instagram"] })
      );
      assert.equal(res.status, 201);
      const data = await res.json();
      assert.ok(data.drafts.length >= 1);
      assert.equal(data.run.attempts[0].provider, "gemini");
      assert.equal(data.run.attempts[0].status, 429);
      assert.ok(!JSON.stringify(data).includes("llave-falsa-de-prueba"), "nunca imprime la llave");
      assert.ok(data.drafts.every((d: { provider: string }) => d.provider === "plantilla"));
    } finally {
      globalThis.fetch = realFetch;
      delete process.env.GEMINI_API_KEY;
    }
  });

  test("otra corrida no repite los días que ya tienen borrador", async () => {
    const res = await autopilotPost(
      req("/api/autopilot", "POST", "owner", { brand_id: BRAND, days: 7, platforms: ["instagram", "facebook"] })
    );
    const data = await res.json();
    assert.equal(data.drafts.length, 0);
    assert.equal(data.run.status, "vacio");
  });
});

describe("bandeja con IA", () => {
  test("clasifica, deja borrador de respuesta y nunca envía", async () => {
    await sql()`
      INSERT INTO inbox_threads (id, account_id, platform, contact_name, contact_handle, last_message, updated_at)
      VALUES ('th-venta', 'acc-ig', 'instagram', 'Laura Pérez', '@laura', '¿Cuánto cuesta una página?', now()),
             ('th-humano', 'acc-ig', 'instagram', 'Pedro', '@pedro', 'Pésimo servicio', now())
    `;
    await sql()`UPDATE inbox_threads SET draft_reply = 'Hola Pedro, ya te marco.' WHERE id = 'th-humano'`;
    await sql()`
      INSERT INTO inbox_messages (id, thread_id, sender, body, incoming)
      VALUES ('m1', 'th-venta', '@laura', 'Hola, ¿cuánto cuesta una página web? Me interesa', true),
             ('m2', 'th-humano', '@pedro', 'Pésimo servicio, nunca llegó mi factura', true)
    `;
    const before = await sql()`SELECT COUNT(*)::int AS n FROM inbox_messages`;
    const res = await triagePost(req("/api/inbox/triage", "POST", "agent", { brand_id: BRAND }));
    assert.equal(res.status, 200);
    const data = await res.json();
    const venta = data.threads.find((t: { id: string }) => t.id === "th-venta");
    assert.equal(venta.category, "venta");
    assert.equal(venta.priority, "alta");
    assert.ok(venta.draft_reply.includes(PHONE));
    const humano = data.threads.find((t: { id: string }) => t.id === "th-humano");
    assert.equal(humano.category, "queja");
    assert.equal(humano.sentiment, "negativo");
    assert.equal(humano.kept_human_draft, true);

    const rows = await sql()`SELECT id, draft_reply, draft_reply_ai, ai_category, unread FROM inbox_threads ORDER BY id`;
    const h = rows.find((r) => r.id === "th-humano")!;
    assert.equal(h.draft_reply, "Hola Pedro, ya te marco.", "no pisa el borrador de una persona");
    assert.equal(h.draft_reply_ai, false);
    const v = rows.find((r) => r.id === "th-venta")!;
    assert.equal(v.draft_reply_ai, true);
    assert.equal(v.unread, true, "no marca como leído");
    const after = await sql()`SELECT COUNT(*)::int AS n FROM inbox_messages`;
    assert.equal(after[0].n, before[0].n, "no se envió ningún mensaje");
  });
});

describe("reportes, reciclaje, calendario y mejores horas", () => {
  test("siembra historia: posts publicados hace 90-70 días y métricas diarias", async () => {
    const s = sql();
    for (let i = 0; i < 12; i++) {
      const day = addDays(today(), -(90 - i * 2));
      const reach = i === 3 ? 5000 : 1000 + i * 10;
      await s`INSERT INTO metric_snapshots (id, brand_id, platform, date, followers, reach, impressions)
        VALUES (${`snap-${i}`}, ${BRAND}, 'instagram', ${day}::date, ${500 + i}, ${reach}, ${reach * 2})`;
      await s`INSERT INTO posts (id, brand_id, account_ids, kind, text, status, published_at)
        VALUES (${`pub-${i}`}, ${BRAND}, '["acc-ig"]'::jsonb, 'post', ${`Post viejo ${i}: cómo elegir hosting`},
          'published', ${`${day}T17:00:00.000Z`})`;
    }
    for (let i = 1; i <= 8; i++) {
      const day = addDays(today(), -i);
      await s`INSERT INTO metric_snapshots (id, brand_id, platform, date, followers, reach, impressions)
        VALUES (${`snap-r${i}`}, ${BRAND}, 'instagram', ${day}::date, ${600 - i}, ${2000}, ${4000})`;
    }
    await s`INSERT INTO posts (id, brand_id, account_ids, kind, text, status, published_at)
      VALUES ('pub-recent', ${BRAND}, '["acc-ig"]'::jsonb, 'post', 'Post de esta semana', 'published',
        ${`${addDays(today(), -2)}T17:00:00.000Z`})`;
  });

  test("GET /api/reports en JSON y en markdown", async () => {
    const res = await reportsGet(req(`/api/reports?brand_id=${BRAND}&period=semana`, "GET", "agent"));
    assert.equal(res.status, 200);
    const { reports } = await res.json();
    const r = reports[0];
    assert.equal(r.brand_id, BRAND);
    const ig = r.platforms.find((x: { platform: string }) => x.platform === "instagram");
    assert.equal(ig.followers, 599);
    assert.equal(ig.posts_published, 1);
    assert.ok(r.actions.length > 0);
    assert.equal(r.generated_by.provider, "plantilla");

    const md = await reportsGet(req(`/api/reports?brand_id=${BRAND}&format=markdown`, "GET", "owner"));
    assert.match(md.headers.get("content-type") ?? "", /text\/markdown/);
    const text = await md.text();
    assert.ok(text.startsWith("# Reporte semanal: ndg studio"));
    assert.ok(text.includes("## Qué hacer la próxima semana"));
  });

  test("reciclaje: propone el post viejo que funcionó y crea la versión como borrador", async () => {
    const list = await (await recycleGet(req(`/api/recycle?brand_id=${BRAND}`, "GET", "agent"))).json();
    assert.equal(list.candidates[0].post_id, "pub-3");
    assert.ok(list.candidates[0].age_days >= 60);

    const res = await recyclePost(req("/api/recycle", "POST", "agent", { brand_id: BRAND, post_id: "pub-3" }));
    assert.equal(res.status, 201);
    const { drafts } = await res.json();
    const [row] = await sql()`SELECT * FROM posts WHERE id = ${drafts[0].id}`;
    assert.equal(row.status, "draft");
    assert.equal(row.approved, false);
    assert.equal(row.ai_generated, true);
    assert.equal(row.source_post_id, "pub-3");

    const again = await (await recycleGet(req(`/api/recycle?brand_id=${BRAND}`, "GET", "agent"))).json();
    assert.ok(!again.candidates.some((c: { post_id: string }) => c.post_id === "pub-3"), "no se recicla dos veces");
  });

  test("calendario: posts con color de marca y huecos sugeridos", async () => {
    const from = today();
    const to = addDays(from, 13);
    const res = await calendarGet(req(`/api/calendar?from=${from}&to=${to}`, "GET", "agent"));
    assert.equal(res.status, 200);
    const data = await res.json();
    const mine = data.items.filter((i: { brand_id: string }) => i.brand_id === BRAND);
    assert.ok(mine.length >= 5);
    assert.ok(mine.every((i: { color: string }) => i.color === "#c08a4b"));
    assert.ok(data.gaps.some((g: { brand_id: string }) => g.brand_id === BRAND), "la segunda semana tiene huecos");
    const filtered = await (await calendarGet(req(`/api/calendar?from=${from}&to=${to}&brand_id=${BRAND}&platform=facebook&gaps=0`, "GET", "owner"))).json();
    assert.ok(filtered.items.every((i: { platforms: string[] }) => i.platforms.includes("facebook")));
    assert.equal(filtered.gaps.length, 0);
    const bad = await calendarGet(req(`/api/calendar?from=2026-01-01&to=2026-12-31`, "GET", "owner"));
    assert.equal(bad.status, 400);
  });

  test("mejores horas por red", async () => {
    const res = await bestTimesGet(req(`/api/best-times?brand_id=${BRAND}`, "GET", "agent"));
    const data = await res.json();
    const ig = data.results.find((r: { platform: string }) => r.platform === "instagram");
    assert.ok(ig.slots.length > 0);
    assert.ok(["mezcla", "por_defecto", "propio"].includes(ig.source));
    assert.equal(data.timezone, "America/Mexico_City");
  });
});
