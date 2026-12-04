// Integración acceso × multimarca: las rutas nuevas de IA respetan las marcas
// de cada persona y el rol de solo lectura (calendario, reportes, mejores
// horas, autopiloto, reciclaje, perfil y candados).

import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { getSql, resetSqlForTests, type Sql } from "../lib/db";
import type { SessionUser } from "../lib/roles";
import { SESSION_COOKIE, createUserSessionToken } from "../lib/session";
import { updateTeamMember, upsertUserOnLogin } from "../lib/users";
import { migrate } from "../scripts/migrate";
import { GET as calendarGet } from "../app/api/calendar/route";
import { GET as reportsGet } from "../app/api/reports/route";
import { GET as bestTimesGet } from "../app/api/best-times/route";
import { POST as autopilotPost } from "../app/api/autopilot/route";
import { GET as recycleGet } from "../app/api/recycle/route";
import { GET as profileGet } from "../app/api/brands/[id]/profile/route";
import { POST as proposalsPost } from "../app/api/brands/[id]/profile/proposals/route";
import { POST as guardrailsCheck } from "../app/api/guardrails/check/route";

const BASE = "https://hub.example.com";
let sql: Sql;
let owner: SessionUser;
let editora: SessionUser;
let lectora: SessionUser;

function setEnv() {
  process.env.SESSION_SECRET = "sesion-secreta-de-prueba-0123456789abcdef";
  process.env.MCP_TOKEN = "token-de-agente-de-prueba-0123456789abcdef";
  process.env.OWNER_EMAILS = "ejemplo@dominio.com";
  process.env.ALLOWED_EMAILS = "editora@dominio.com, lectora@dominio.com";
  delete process.env.GEMINI_API_KEY;
  delete process.env.GROQ_API_KEY;
  delete process.env.OPENROUTER_API_KEY;
}

async function as(user: SessionUser): Promise<Record<string, string>> {
  return { cookie: `${SESSION_COOKIE}=${await createUserSessionToken(user)}` };
}

function call(path: string, headers: Record<string, string>, method = "GET", body?: unknown) {
  return new NextRequest(`${BASE}${path}`, {
    method,
    headers: body === undefined ? headers : { ...headers, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const params = (id: string) => ({ params: { id } });

before(async () => {
  setEnv();
  process.env.DATABASE_URL = "pglite:";
  resetSqlForTests();
  await migrate();
  sql = getSql()!;
  owner = (await upsertUserOnLogin(sql, { email: "ejemplo@dominio.com", name: "Dueño" }))!;
  editora = (await upsertUserOnLogin(sql, { email: "editora@dominio.com", name: "Edi" }))!;
  lectora = (await upsertUserOnLogin(sql, { email: "lectora@dominio.com", name: "Lec" }))!;
  assert.ok((await updateTeamMember(sql, owner, editora.id, { brand_ids: ["brand-ndg"] })).ok);
  assert.ok((await updateTeamMember(sql, owner, lectora.id, { role: "lector" })).ok);
  editora = { ...editora, brandIds: ["brand-ndg"] };
  lectora = { ...lectora, role: "lector" };
  const when = new Date(Date.now() + 86_400_000).toISOString();
  await sql`INSERT INTO posts (id, brand_id, kind, text, status, scheduled_at)
    VALUES ('p-ndg', 'brand-ndg', 'post', 'Hola ndg', 'draft', ${when}),
           ('p-fin', 'brand-finple', 'post', 'Hola finple', 'draft', ${when})`;
});

after(() => {
  delete process.env.DATABASE_URL;
  resetSqlForTests();
});

beforeEach(setEnv);

describe("rutas de multimarca con acceso por marca", () => {
  test("calendario: la editora limitada solo ve su marca; el owner ve todas", async () => {
    const ids = async (h: Record<string, string>) => {
      const res = await calendarGet(call("/api/calendar?gaps=0", h));
      assert.equal(res.status, 200);
      const body = (await res.json()) as { items?: { brand_id: string }[] };
      return new Set((body.items ?? []).map((i) => i.brand_id));
    };
    const edi = await ids(await as(editora));
    assert.ok(!edi.has("brand-finple"), "no ve Finple");
    const own = await ids(await as(owner));
    assert.ok(own.has("brand-finple") && own.has("brand-ndg"));
    const res = await calendarGet(call("/api/calendar?brand_id=brand-finple", await as(editora)));
    assert.equal(res.status, 403);
  });

  test("reportes y mejores horas de otra marca: 403", async () => {
    const h = await as(editora);
    assert.equal((await reportsGet(call("/api/reports?brand_id=brand-finple", h))).status, 403);
    assert.equal((await bestTimesGet(call("/api/best-times?brand_id=brand-finple", h))).status, 403);
    assert.equal((await recycleGet(call("/api/recycle?brand_id=brand-finple", h))).status, 403);
    assert.equal((await profileGet(call("/api/brands/brand-finple/profile", h), params("brand-finple"))).status, 403);
    const all = (await (await reportsGet(call("/api/reports", h))).json()) as { reports: { brand_id?: string; brand?: { id?: string } }[] };
    assert.ok(all.reports.every((r) => (r.brand_id ?? r.brand?.id) !== "brand-finple"));
  });

  test("la lectora no crea borradores ni propuestas; sí puede revisar candados", async () => {
    const h = await as(lectora);
    assert.equal((await autopilotPost(call("/api/autopilot", h, "POST", { brand_id: "brand-ndg", days: 1 }))).status, 403);
    assert.equal(
      (await proposalsPost(call("/api/brands/brand-ndg/profile/proposals", h, "POST", { voice: "x" }), params("brand-ndg"))).status,
      403
    );
    const check = await guardrailsCheck(call("/api/guardrails/check", h, "POST", { brand_id: "brand-ndg", text: "Hola" }));
    assert.equal(check.status, 200);
  });

  test("la editora no corre el autopiloto de otra marca", async () => {
    const res = await autopilotPost(call("/api/autopilot", await as(editora), "POST", { brand_id: "brand-finple", days: 1 }));
    assert.equal(res.status, 403);
  });
});
