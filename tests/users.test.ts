// Pruebas de usuarios, roles y marcas: lista blanca, /equipo, filtros por
// marca en las rutas existentes y qué aprobaciones publica la cola.
// Base en pglite (en proceso). Correr con: npm test

import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { getSql, resetSqlForTests, type Sql } from "../lib/db";
import type { SessionUser } from "../lib/roles";
import { SESSION_COOKIE, createSessionToken, createUserSessionToken } from "../lib/session";
import {
  approverCanPublish,
  getSessionUser,
  resolvePasswordLogin,
  updateTeamMember,
  upsertUserOnLogin,
} from "../lib/users";
import { publishPost, runDuePosts } from "../lib/publish";
import { migrate } from "../scripts/migrate";
import { GET as postsGet, POST as postsPost } from "../app/api/posts/route";
import { DELETE as postDelete, GET as postGet, PATCH as postPatch } from "../app/api/posts/[id]/route";
import { GET as brandsGet, POST as brandsPost } from "../app/api/brands/route";
import { GET as accountsGet } from "../app/api/accounts/route";
import { GET as queueGet } from "../app/api/queue/route";
import { POST as queueRun } from "../app/api/queue/run/route";
import { GET as usersGet } from "../app/api/users/route";
import { PATCH as userPatch } from "../app/api/users/[id]/route";
import { GET as meGet } from "../app/api/auth/me/route";

const BASE = "https://hub.example.com";
const MCP_TOKEN = "token-de-agente-de-prueba-0123456789abcdef";
let sql: Sql;
let owner: SessionUser;
let aprobadora: SessionUser;
let editora: SessionUser;
let lectora: SessionUser;

function setEnv() {
  process.env.SESSION_SECRET = "sesion-secreta-de-prueba-0123456789abcdef";
  process.env.OWNER_PASSWORD = "una-frase-larga-de-prueba";
  process.env.MCP_TOKEN = MCP_TOKEN;
  process.env.OWNER_EMAILS = "ejemplo@dominio.com";
  process.env.ALLOWED_EMAILS =
    "aprobadora@dominio.com, editora@dominio.com, lectora@dominio.com, nueva@dominio.com";
}

async function cookieFor(user: Pick<SessionUser, "id" | "role">): Promise<Record<string, string>> {
  return { cookie: `${SESSION_COOKIE}=${await createUserSessionToken(user)}` };
}

function call(path: string, headers: Record<string, string>, method = "GET", body?: unknown) {
  return new NextRequest(`${BASE}${path}`, {
    method,
    headers: body === undefined ? headers : { ...headers, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function insertPost(id: string, brand: string, extra: { approved_by?: string | null; status?: string } = {}) {
  const approved = extra.approved_by != null;
  await sql`
    INSERT INTO posts (id, brand_id, kind, text, status, scheduled_at, approved, approved_at, approved_by)
    VALUES (${id}, ${brand}, ${"post"}, ${"Hola"}, ${extra.status ?? (approved ? "scheduled" : "draft")},
      ${approved ? new Date(Date.now() - 60_000).toISOString() : null}, ${approved},
      ${approved ? new Date().toISOString() : null}, ${extra.approved_by ?? null})`;
}

before(async () => {
  setEnv();
  process.env.DATABASE_URL = "pglite:";
  resetSqlForTests();
  await migrate();
  sql = getSql()!;
  owner = (await upsertUserOnLogin(sql, { email: "ejemplo@dominio.com", name: "Dueño" }))!;
  aprobadora = (await upsertUserOnLogin(sql, { email: "aprobadora@dominio.com", name: "Apro" }))!;
  editora = (await upsertUserOnLogin(sql, { email: "editora@dominio.com", name: "Edi" }))!;
  lectora = (await upsertUserOnLogin(sql, { email: "lectora@dominio.com", name: "Lec" }))!;
  for (const [u, change] of [
    [aprobadora, { role: "aprobador", brand_ids: ["brand-ndg"] }],
    [editora, { role: "editor", brand_ids: ["brand-ndg"] }],
    [lectora, { role: "lector" }],
  ] as const) {
    const r = await updateTeamMember(sql, owner, u.id, change);
    assert.ok(r.ok, JSON.stringify(r));
  }
  aprobadora = { ...aprobadora, role: "aprobador", brandIds: ["brand-ndg"] };
  editora = { ...editora, role: "editor", brandIds: ["brand-ndg"] };
  lectora = { ...lectora, role: "lector" };
  await sql`INSERT INTO social_accounts (id, brand_id, platform, display_name, handle, external_id, status)
    VALUES ('acc-ndg', 'brand-ndg', 'instagram', 'ndg', '@ndg', 'x1', 'connected'),
           ('acc-fin', 'brand-finple', 'instagram', 'finple', '@finple', 'x2', 'connected')`;
  await insertPost("post-ndg", "brand-ndg");
  await insertPost("post-fin", "brand-finple");
});

after(() => {
  delete process.env.DATABASE_URL;
  resetSqlForTests();
});

beforeEach(setEnv);

describe("lista blanca y roles", () => {
  test("OWNER_EMAILS entra como owner; ALLOWED_EMAILS entra como lector (solo mira); nadie más entra", async () => {
    assert.equal(owner.role, "owner");
    const nueva = await upsertUserOnLogin(sql, { email: "Nueva@Dominio.com" });
    assert.equal(nueva?.role, "lector");
    assert.equal(nueva?.email, "nueva@dominio.com");
    assert.equal(await upsertUserOnLogin(sql, { email: "intrusa@dominio.com" }), null);
  });

  test("getSessionUser lee el rol vigente de la base, no el de la cookie", async () => {
    const headers = new Headers(await cookieFor({ id: editora.id, role: "owner" }));
    const user = await getSessionUser(headers);
    assert.equal(user?.role, "editor");
    assert.deepEqual(user?.brandIds, ["brand-ndg"]);
  });

  test("si sacan a alguien de la lista o le quitan el acceso, su sesión deja de valer", async () => {
    const headers = new Headers(await cookieFor(lectora));
    process.env.ALLOWED_EMAILS = "editora@dominio.com";
    assert.equal(await getSessionUser(headers), null);
    setEnv();
    assert.ok(await getSessionUser(headers));
    await sql`UPDATE users SET disabled_at = now() WHERE id = ${lectora.id}`;
    assert.equal(await getSessionUser(headers), null);
    await sql`UPDATE users SET disabled_at = NULL WHERE id = ${lectora.id}`;
  });

  test("la contraseña de respaldo entra como el primer correo de OWNER_EMAILS", async () => {
    assert.equal((await resolvePasswordLogin(sql)).id, owner.id);
    assert.equal((await resolvePasswordLogin(null)).id, "owner");
  });
});

describe("/equipo (updateTeamMember)", () => {
  test("validaciones: rol inválido, marca que no existe, cambiarse a sí mismo", async () => {
    assert.equal((await updateTeamMember(sql, owner, editora.id, { role: "jefe" })).ok, false);
    const r = await updateTeamMember(sql, owner, editora.id, { brand_ids: ["brand-no-existe"] });
    assert.equal(!r.ok && r.status, 400);
    const self = await updateTeamMember(sql, aprobadora, aprobadora.id, { role: "owner" });
    assert.equal(!self.ok && self.status, 403);
  });

  test("los correos de OWNER_EMAILS no se degradan desde /equipo", async () => {
    const r = await updateTeamMember(sql, aprobadora, owner.id, { role: "lector" });
    assert.equal(!r.ok && r.status, 403);
  });

  test("siempre queda al menos un owner activo", async () => {
    const otra = (await upsertUserOnLogin(sql, { email: "nueva@dominio.com" }))!;
    assert.ok((await updateTeamMember(sql, owner, otra.id, { role: "owner", brand_ids: ["brand-ndg"] })).ok);
    const [row] = await sql`SELECT brand_ids FROM users WHERE id = ${otra.id}`;
    assert.deepEqual(row.brand_ids, []); // un owner ve todas las marcas
    process.env.OWNER_EMAILS = ""; // ya nadie está protegido; "otra" es el único owner de la lista
    const r = await updateTeamMember(sql, { ...owner, id: "owner" }, otra.id, { role: "editor" });
    assert.equal(!r.ok && r.status, 409);
    setEnv();
    assert.ok((await updateTeamMember(sql, owner, otra.id, { role: "editor" })).ok);
  });

  test("quitar el acceso anula sus enlaces de correo pendientes", async () => {
    const nueva = (await upsertUserOnLogin(sql, { email: "nueva@dominio.com" }))!;
    await sql`INSERT INTO login_tokens (token_hash, email, expires_at)
      VALUES (${"h-1"}, ${"nueva@dominio.com"}, ${new Date(Date.now() + 600_000).toISOString()})`;
    assert.ok((await updateTeamMember(sql, owner, nueva.id, { active: false })).ok);
    const [tok] = await sql`SELECT used_at FROM login_tokens WHERE token_hash = ${"h-1"}`;
    assert.ok(tok.used_at);
    assert.equal(await upsertUserOnLogin(sql, { email: "nueva@dominio.com" }), null);
    assert.ok((await updateTeamMember(sql, owner, nueva.id, { active: true })).ok);
  });

  test("rutas: solo owners ven y cambian el equipo; los agentes nunca", async () => {
    assert.equal((await usersGet(call("/api/users", await cookieFor(aprobadora)))).status, 403);
    assert.equal((await usersGet(call("/api/users", { authorization: `Bearer ${MCP_TOKEN}` }))).status, 403);
    const res = await usersGet(call("/api/users", await cookieFor(owner)));
    assert.equal(res.status, 200);
    const data = (await res.json()) as { members: { email: string }[]; brands: unknown[] };
    assert.ok(data.members.some((m) => m.email === "editora@dominio.com"));
    assert.ok(data.brands.length >= 4);
    const patch = await userPatch(call(`/api/users/${lectora.id}`, await cookieFor(owner), "PATCH", { brand_ids: ["brand-finple"] }), {
      params: { id: lectora.id },
    });
    assert.equal(patch.status, 200);
    const denied = await userPatch(call(`/api/users/${lectora.id}`, await cookieFor(editora), "PATCH", { role: "owner" }), {
      params: { id: lectora.id },
    });
    assert.equal(denied.status, 403);
  });

  test("/api/auth/me renueva la cookie si cambió el rol y la borra si ya no hay acceso", async () => {
    const stale = await cookieFor({ id: lectora.id, role: "editor" });
    const res = await meGet(call("/api/auth/me", stale));
    assert.equal(res.status, 200);
    const body = (await res.json()) as { user: { role: string; roleLabel: string } };
    assert.equal(body.user.role, "lector");
    assert.equal(body.user.roleLabel, "Lector");
    assert.ok(res.cookies.get(SESSION_COOKIE)?.value);
    const ghost = await meGet(call("/api/auth/me", await cookieFor({ id: "user-no-existe", role: "owner" })));
    assert.equal(ghost.status, 401);
    assert.equal(ghost.cookies.get(SESSION_COOKIE)?.value, "");
  });
});

describe("marcas: una persona limitada solo ve y toca las suyas", () => {
  test("GET /api/posts filtra; pedir otra marca da 403", async () => {
    const res = await postsGet(call("/api/posts", await cookieFor(editora)));
    const { posts } = (await res.json()) as { posts: { brand_id: string }[] };
    assert.ok(posts.length > 0);
    assert.ok(posts.every((p) => p.brand_id === "brand-ndg"));
    assert.equal((await postsGet(call("/api/posts?brand_id=brand-finple", await cookieFor(editora)))).status, 403);
    const all = (await (await postsGet(call("/api/posts", await cookieFor(owner)))).json()) as { posts: unknown[] };
    assert.ok(all.posts.length > posts.length);
  });

  test("GET /api/posts/[id] de otra marca: 404", async () => {
    const h = await cookieFor(editora);
    assert.equal((await postGet(call("/api/posts/post-fin", h), { params: { id: "post-fin" } })).status, 404);
    assert.equal((await postGet(call("/api/posts/post-ndg", h), { params: { id: "post-ndg" } })).status, 200);
  });

  test("marcas, cuentas y cola también se filtran", async () => {
    const h = await cookieFor(editora);
    const brands = (await (await brandsGet(call("/api/brands", h))).json()) as { brands: { id: string }[] };
    assert.deepEqual(brands.brands.map((b) => b.id), ["brand-ndg"]);
    const accounts = (await (await accountsGet(call("/api/accounts", h))).json()) as { accounts: { id: string }[] };
    assert.deepEqual(accounts.accounts.map((a) => a.id), ["acc-ndg"]);
    assert.equal((await accountsGet(call("/api/accounts?brand_id=brand-finple", h))).status, 403);
    assert.equal((await queueGet(call("/api/queue?brand_id=brand-finple", h))).status, 403);
    assert.equal((await queueGet(call("/api/queue?brand_id=brand-ndg", h))).status, 200);
  });

  test("crear marcas: solo owner o aprobador sin límite de marcas", async () => {
    assert.equal((await brandsPost(call("/api/brands", await cookieFor(editora), "POST", { name: "X" }))).status, 403);
    assert.equal((await brandsPost(call("/api/brands", await cookieFor(aprobadora), "POST", { name: "X" }))).status, 403);
  });
});

describe("roles en borradores y aprobaciones", () => {
  test("editor crea borradores de su marca; no de otra; no aprueba", async () => {
    const h = await cookieFor(editora);
    const ok = await postsPost(call("/api/posts", h, "POST", { brand_id: "brand-ndg", text: "Borrador" }));
    assert.equal(ok.status, 201);
    const created = ((await ok.json()) as { post: { status: string; approved: boolean } }).post;
    assert.equal(created.status, "draft");
    assert.equal(created.approved, false);
    assert.equal((await postsPost(call("/api/posts", h, "POST", { brand_id: "brand-finple", text: "x" }))).status, 403);
    assert.equal((await postsPost(call("/api/posts", h, "POST", { brand_id: "brand-ndg", approved: true }))).status, 403);
    const patch = await postPatch(call("/api/posts/post-ndg", h, "PATCH", { approved: true }), { params: { id: "post-ndg" } });
    assert.equal(patch.status, 403);
  });

  test("el lector ve, pero no crea ni edita (ni en su marca)", async () => {
    // (En /equipo se le dejó solo brand-finple.)
    const h = await cookieFor(lectora);
    assert.equal((await postGet(call("/api/posts/post-fin", h), { params: { id: "post-fin" } })).status, 200);
    const create = await postsPost(call("/api/posts", h, "POST", { brand_id: "brand-finple" }));
    assert.equal(create.status, 403);
    assert.match(((await create.json()) as { error: string }).error, /lector/);
    const patch = await postPatch(call("/api/posts/post-fin", h, "PATCH", { text: "x" }), { params: { id: "post-fin" } });
    assert.equal(patch.status, 403);
  });

  test("la aprobadora aprueba su marca (approved_by = su id), no otra", async () => {
    const h = await cookieFor(aprobadora);
    const res = await postPatch(call("/api/posts/post-ndg", h, "PATCH", { approved: true }), { params: { id: "post-ndg" } });
    assert.equal(res.status, 200);
    const post = ((await res.json()) as { post: { approved: boolean; approved_by: string } }).post;
    assert.equal(post.approved, true);
    assert.equal(post.approved_by, aprobadora.id);
    const other = await postPatch(call("/api/posts/post-fin", h, "PATCH", { approved: true }), { params: { id: "post-fin" } });
    assert.equal(other.status, 404);
  });

  test("borrar un post: owner o aprobador de esa marca", async () => {
    await insertPost("post-borrar", "brand-ndg");
    assert.equal((await postDelete(call("/api/posts/post-borrar", await cookieFor(editora), "DELETE"), { params: { id: "post-borrar" } })).status, 403);
    assert.equal((await postDelete(call("/api/posts/post-fin", await cookieFor(aprobadora), "DELETE"), { params: { id: "post-fin" } })).status, 404);
    assert.equal((await postDelete(call("/api/posts/post-borrar", await cookieFor(aprobadora), "DELETE"), { params: { id: "post-borrar" } })).status, 200);
  });
});

describe("la cola solo publica aprobaciones humanas vigentes", () => {
  test("approverCanPublish", async () => {
    assert.equal(await approverCanPublish(sql, "owner", "brand-finple"), true); // valor viejo
    assert.equal(await approverCanPublish(sql, owner.id, "brand-finple"), true);
    assert.equal(await approverCanPublish(sql, aprobadora.id, "brand-ndg"), true);
    assert.equal(await approverCanPublish(sql, aprobadora.id, "brand-finple"), false);
    assert.equal(await approverCanPublish(sql, editora.id, "brand-ndg"), false);
    assert.equal(await approverCanPublish(sql, null, "brand-ndg"), false);
    assert.equal(await approverCanPublish(sql, "user-inventado", "brand-ndg"), false);
  });

  test("runDuePosts toma solo lo aprobado por owner/aprobador con acceso a la marca", async () => {
    await sql`UPDATE posts SET status = 'draft', approved = false, approved_by = NULL`;
    const gone = (await upsertUserOnLogin(sql, { email: "nueva@dominio.com" }))!;
    await updateTeamMember(sql, owner, gone.id, { role: "aprobador" });
    await updateTeamMember(sql, owner, gone.id, { active: false });
    await insertPost("q-apro", "brand-ndg", { approved_by: aprobadora.id });
    await insertPost("q-legacy", "brand-finple", { approved_by: "owner" });
    await insertPost("q-owner", "brand-finple", { approved_by: owner.id });
    await insertPost("q-editora", "brand-ndg", { approved_by: editora.id });
    await insertPost("q-otra-marca", "brand-finple", { approved_by: aprobadora.id });
    await insertPost("q-sin-acceso", "brand-ndg", { approved_by: gone.id });

    const summary = await runDuePosts();
    const ids = summary.results.map((r) => r.postId).sort();
    assert.deepEqual(ids, ["q-apro", "q-legacy", "q-owner"]);
    // Sin cuentas asignadas fallan (pero las intentó: la aprobación valía).
    assert.ok(summary.results.every((r) => r.outcome === "failed"));

    const skipped = await publishPost("q-editora");
    assert.equal(skipped.outcome, "skipped");
    assert.equal((await publishPost("q-otra-marca")).outcome, "skipped");
  });

  test("/api/queue/run: editor no; aprobadora solo corre sus marcas", async () => {
    await sql`UPDATE posts SET status = 'scheduled', approved = true, error = NULL WHERE id IN ('q-apro', 'q-legacy')`;
    assert.equal((await queueRun(call("/api/queue/run", await cookieFor(editora), "POST", {}))).status, 403);
    const res = await queueRun(call("/api/queue/run", await cookieFor(aprobadora), "POST", {}));
    assert.equal(res.status, 200);
    const body = (await res.json()) as { results: { postId: string }[] };
    assert.deepEqual(body.results.map((r) => r.postId), ["q-apro"]);
    const other = await queueRun(call("/api/queue/run", await cookieFor(aprobadora), "POST", { brandId: "brand-finple" }));
    assert.equal(other.status, 403);
  });

  test("una cuenta de otra marca no se usa al publicar", async () => {
    await insertPost("q-cuenta-ajena", "brand-ndg", { approved_by: owner.id });
    await sql`UPDATE posts SET account_ids = ${JSON.stringify(["acc-fin"])}::jsonb WHERE id = 'q-cuenta-ajena'`;
    const r = await publishPost("q-cuenta-ajena");
    assert.equal(r.outcome, "failed");
    assert.match(r.error ?? "", /otra marca/);
  });

  test("la sesión de respaldo (contraseña) sigue siendo owner", async () => {
    const h = { cookie: `${SESSION_COOKIE}=${await createSessionToken()}` };
    const res = await postsGet(call("/api/posts?brand_id=brand-finple", h));
    assert.equal(res.status, 200);
  });
});
