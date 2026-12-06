// Autopiloto diario (solo cron, con frenos) y enlace de entrada creado por
// un owner para alguien de la lista.

import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { getSql, resetSqlForTests, type Sql } from "../lib/db";
import { consumeMagicLink } from "../lib/magic-link";
import type { SessionUser } from "../lib/roles";
import { SESSION_COOKIE, createUserSessionToken } from "../lib/session";
import { isCronAllowed } from "../lib/session";
import { upsertUserOnLogin } from "../lib/users";
import { migrate } from "../scripts/migrate";
import { POST as cronAutopilot } from "../app/api/cron/autopilot/route";
import { POST as loginLink } from "../app/api/users/login-link/route";

const BASE = "https://hub.example.com";
const CRON = "llave-del-cron-de-prueba-0123456789abcdef";
const AGENT = "token-de-agente-de-prueba-0123456789abcdef";
let sql: Sql;
let owner: SessionUser;
let editora: SessionUser;
const realFetch = globalThis.fetch;

function setEnv() {
  process.env.SESSION_SECRET = "sesion-secreta-de-prueba-0123456789abcdef";
  process.env.MCP_TOKEN = AGENT;
  process.env.CRON_SECRET = CRON;
  process.env.NEXT_PUBLIC_APP_URL = BASE;
  process.env.OWNER_EMAILS = "ejemplo@dominio.com";
  process.env.ALLOWED_EMAILS = "editora@dominio.com, nueva@dominio.com";
  delete process.env.GEMINI_API_KEY;
  delete process.env.GROQ_API_KEY;
  delete process.env.OPENROUTER_API_KEY;
  globalThis.fetch = realFetch;
}

const bearer = (t: string) => ({ authorization: `Bearer ${t}` });
async function as(user: SessionUser): Promise<Record<string, string>> {
  return { cookie: `${SESSION_COOKIE}=${await createUserSessionToken(user)}` };
}
function post(path: string, headers: Record<string, string>, body?: unknown) {
  return new NextRequest(`${BASE}${path}`, {
    method: "POST",
    headers: body === undefined ? headers : { ...headers, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
const drafts = async (brand: string) =>
  Number((await sql`SELECT COUNT(*)::int AS n FROM posts WHERE brand_id = ${brand}`)[0].n);

before(async () => {
  setEnv();
  process.env.DATABASE_URL = "pglite:";
  resetSqlForTests();
  await migrate();
  sql = getSql()!;
  owner = (await upsertUserOnLogin(sql, { email: "ejemplo@dominio.com", name: "Dueño" }))!;
  editora = (await upsertUserOnLogin(sql, { email: "editora@dominio.com", name: "Edi" }))!;
});

after(() => {
  globalThis.fetch = realFetch;
  delete process.env.DATABASE_URL;
  resetSqlForTests();
});

beforeEach(setEnv);

describe("autopiloto diario por cron", () => {
  test("la regla del cron cubre la ruta y nada más", () => {
    assert.ok(isCronAllowed("POST", "/api/cron/autopilot"));
    assert.ok(!isCronAllowed("GET", "/api/cron/autopilot"));
    assert.ok(!isCronAllowed("POST", "/api/posts"));
  });

  test("solo el cron: sin llave 401, agente y persona 403", async () => {
    const path = "/api/cron/autopilot?brand_id=brand-ndg";
    assert.equal((await cronAutopilot(post(path, {}))).status, 401);
    assert.equal((await cronAutopilot(post(path, bearer(AGENT)))).status, 403);
    assert.equal((await cronAutopilot(post(path, await as(owner)))).status, 403);
  });

  test("sin IA configurada no crea nada", async () => {
    const before = await drafts("brand-ndg");
    const res = await cronAutopilot(post("/api/cron/autopilot?brand_id=brand-ndg", bearer(CRON)));
    assert.equal(res.status, 200);
    const body = (await res.json()) as { skipped?: boolean };
    assert.equal(body.skipped, true);
    assert.equal(await drafts("brand-ndg"), before);
  });

  test("con IA configurada deja borradores sin aprobar, y se frena si ya hay muchos", async () => {
    process.env.GEMINI_API_KEY = "llave-de-prueba";
    // La red falla: la cadena cae a plantillas y la corrida igual termina.
    globalThis.fetch = (async () => {
      throw new Error("sin red en pruebas");
    }) as typeof fetch;
    const res = await cronAutopilot(post("/api/cron/autopilot?brand_id=brand-finple", bearer(CRON)));
    assert.equal(res.status, 201);
    const rows = await sql`SELECT status, approved FROM posts WHERE brand_id = 'brand-finple'`;
    assert.ok(rows.length > 0);
    assert.ok(rows.every((r) => r.status === "draft" && r.approved === false));

    const when = new Date(Date.now() + 5 * 86_400_000).toISOString();
    for (let i = 0; i < 10; i++) {
      await sql`INSERT INTO posts (id, brand_id, kind, text, status, approved, ai_generated, scheduled_at)
        VALUES (${`p-espera-${i}`}, 'brand-propmatch', 'post', 'x', 'draft', false, true, ${when})`;
    }
    const n = await drafts("brand-propmatch");
    const frenado = await cronAutopilot(post("/api/cron/autopilot?brand_id=brand-propmatch", bearer(CRON)));
    assert.equal(((await frenado.json()) as { skipped?: boolean }).skipped, true);
    assert.equal(await drafts("brand-propmatch"), n);
  });
});

describe("enlace de entrada creado por un owner", () => {
  test("solo owner; el enlace sirve una vez y entra como esa persona", async () => {
    const body = { email: "nueva@dominio.com" };
    assert.equal((await loginLink(post("/api/users/login-link", bearer(AGENT), body))).status, 403);
    assert.equal((await loginLink(post("/api/users/login-link", await as(editora), body))).status, 403);
    const res = await loginLink(post("/api/users/login-link", await as(owner), body));
    assert.equal(res.status, 200);
    const out = (await res.json()) as { url: string; minutes: number };
    assert.ok(out.url.startsWith(`${BASE}/login/correo#token=`));
    assert.equal(out.minutes, 15);
    const token = decodeURIComponent(out.url.split("#token=")[1]);
    const user = await consumeMagicLink(token, { sql });
    assert.equal(user?.email, "nueva@dominio.com");
    assert.notEqual(user?.role, "owner");
    assert.equal(await consumeMagicLink(token, { sql }), null, "no se puede usar dos veces");
  });

  test("no crea enlaces para correos fuera de la lista", async () => {
    const res = await loginLink(post("/api/users/login-link", await as(owner), { email: "extraño@otro.com" }));
    assert.equal(res.status, 400);
  });
});
