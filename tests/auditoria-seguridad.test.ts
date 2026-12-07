// Arreglos de la auditoría de seguridad (hallazgos 1 a 11). Cada prueba falla
// sin su arreglo. Base en pglite; sin red. Correr con: npm test

import { after, before, beforeEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { google } from "googleapis";
import { getSql, resetSqlForTests, type Sql } from "../lib/db";
import { createLoginLinkFor, requestMagicLink, MAGIC_LINK_MAX_PER_HOUR } from "../lib/magic-link";
import { createRateLimiter } from "../lib/rate-limit";
import { publishPost } from "../lib/publish";
import type { SessionUser } from "../lib/roles";
import { SESSION_COOKIE, createUserSessionToken, safeNextPath } from "../lib/session";
import { updateTeamMember, upsertUserOnLogin } from "../lib/users";
import { migrate } from "../scripts/migrate";
import { PUT as putProfile } from "../app/api/brands/[id]/profile/route";
import { PATCH as patchProposal } from "../app/api/brands/[id]/profile/proposals/[pid]/route";
import { POST as postMedia } from "../app/api/media/route";
import { POST as createPost } from "../app/api/posts/route";
import { PATCH as patchPost } from "../app/api/posts/[id]/route";
import { GET as getUsers } from "../app/api/users/route";
import { POST as loginLink } from "../app/api/users/login-link/route";
import { GET as queueGet, POST as queuePost } from "../app/api/queue/run/route";
import { GET as getAutopilot } from "../app/api/autopilot/route";
import { POST as analyze } from "../app/api/youtube-lab/analyze/route";
import { POST as repurpose } from "../app/api/repurposing/route";

const BASE = "https://hub.example.com";
const CRON = "llave-del-cron-de-prueba-0123456789abcdef";
let sql: Sql;
let owner: SessionUser;
let aprobadora: SessionUser; // aprobadora limitada a brand-ndg
let nueva: SessionUser;
const realFetch = globalThis.fetch;

function setEnv() {
  process.env.SESSION_SECRET = "sesion-secreta-de-prueba-0123456789abcdef";
  process.env.CRON_SECRET = CRON;
  process.env.NEXT_PUBLIC_APP_URL = BASE;
  process.env.OWNER_EMAILS = "owner@dominio.com, otro-owner@dominio.com";
  process.env.ALLOWED_EMAILS = "apro@dominio.com, nueva@dominio.com";
  delete process.env.MCP_TOKEN;
  delete process.env.GEMINI_API_KEY;
  globalThis.fetch = realFetch;
}
const cookieDe = async (u: SessionUser) => ({ cookie: `${SESSION_COOKIE}=${await createUserSessionToken(u)}` });
function req(method: string, path: string, headers: Record<string, string>, body?: unknown) {
  return new NextRequest(`${BASE}${path}`, {
    method,
    headers: body === undefined ? headers : { ...headers, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
const ctx = (id: string, pid = "") => ({ params: { id, pid } });

before(async () => {
  setEnv();
  process.env.DATABASE_URL = "pglite:";
  resetSqlForTests();
  await migrate();
  sql = getSql()!;
  owner = (await upsertUserOnLogin(sql, { email: "owner@dominio.com", name: "Dueño" }))!;
  aprobadora = (await upsertUserOnLogin(sql, { email: "apro@dominio.com", name: "Apro" }))!;
  nueva = (await upsertUserOnLogin(sql, { email: "nueva@dominio.com", name: "Nueva" }))!;
  const r = await updateTeamMember(sql, owner, aprobadora.id, { role: "aprobador", brand_ids: ["brand-ndg"] });
  assert.ok(r.ok);
  aprobadora = { id: aprobadora.id, role: "aprobador" } as SessionUser;
});

after(() => {
  globalThis.fetch = realFetch;
  mock.restoreAll();
  delete process.env.DATABASE_URL;
  resetSqlForTests();
});

beforeEach(setEnv);

describe("1. aprobador limitado a una marca no toca el perfil de otra", () => {
  async function propuesta(brand: string, id: string) {
    await sql`INSERT INTO brand_profile_proposals (id, brand_id, proposed, note, status)
      VALUES (${id}, ${brand}, ${JSON.stringify({ required_data: ["Dato de la propuesta"] })}, 'x', 'pending')`;
  }
  const perfil = async (brand: string) => (await sql`SELECT * FROM brand_profiles WHERE brand_id = ${brand}`)[0] ?? null;

  test("PUT del perfil de otra marca: 403 y el perfil no cambia", async () => {
    const antes = JSON.stringify(await perfil("brand-finple"));
    const res = await putProfile(
      req("PUT", "/api/brands/brand-finple/profile", await cookieDe(aprobadora), { required_data: ["Llama al 55 0000 0000"], banned_words: [] }),
      ctx("brand-finple")
    );
    assert.equal(res.status, 403);
    assert.equal(JSON.stringify(await perfil("brand-finple")), antes);
  });

  test("PUT del perfil de su propia marca sí pasa", async () => {
    const res = await putProfile(
      req("PUT", "/api/brands/brand-ndg/profile", await cookieDe(aprobadora), { required_data: ["Dato propio"], banned_words: [] }),
      ctx("brand-ndg")
    );
    assert.equal(res.status, 200);
  });

  test("PATCH de una propuesta de otra marca: 403 y la propuesta sigue pendiente", async () => {
    await propuesta("brand-finple", "prop-ajena");
    const res = await patchProposal(
      req("PATCH", "/api/brands/brand-finple/profile/proposals/prop-ajena", await cookieDe(aprobadora), { action: "apply" }),
      ctx("brand-finple", "prop-ajena")
    );
    assert.equal(res.status, 403);
    assert.equal((await sql`SELECT status FROM brand_profile_proposals WHERE id = 'prop-ajena'`)[0].status, "pending");
  });

  test("PATCH con su marca en la URL pero la propuesta de otra marca: 404 y no se toca", async () => {
    await propuesta("brand-finple", "prop-colada");
    const antes = JSON.stringify(await perfil("brand-ndg"));
    const res = await patchProposal(
      req("PATCH", "/api/brands/brand-ndg/profile/proposals/prop-colada", await cookieDe(aprobadora), { action: "apply" }),
      ctx("brand-ndg", "prop-colada")
    );
    assert.equal(res.status, 404);
    assert.equal((await sql`SELECT status FROM brand_profile_proposals WHERE id = 'prop-colada'`)[0].status, "pending");
    assert.equal(JSON.stringify(await perfil("brand-ndg")), antes);
  });

  test("PATCH de una propuesta de su marca sí aplica", async () => {
    await propuesta("brand-ndg", "prop-propia");
    const res = await patchProposal(
      req("PATCH", "/api/brands/brand-ndg/profile/proposals/prop-propia", await cookieDe(aprobadora), { action: "discard" }),
      ctx("brand-ndg", "prop-propia")
    );
    assert.equal(res.status, 200);
  });
});

describe("2. registrar un medio no acepta URLs inseguras", () => {
  for (const url of ["http://cdn.ejemplo.com/a.png", "https://127.0.0.1/a.png", "https://localhost/a.png", "https://169.254.169.254/x", "file:///etc/passwd"]) {
    test(`rechaza ${url}`, async () => {
      const res = await postMedia(req("POST", "/api/media", await cookieDe(owner), { brand_id: "brand-ndg", url, type: "image" }));
      assert.equal(res.status, 400);
    });
  }
  test("acepta https público", async () => {
    const res = await postMedia(req("POST", "/api/media", await cookieDe(owner), { brand_id: "brand-ndg", url: "https://cdn.ejemplo.com/a.png", type: "image" }));
    assert.equal(res.status, 201);
  });
});

describe("3. enlace de entrada del owner", () => {
  test("no se puede crear para uno mismo", async () => {
    const res = await loginLink(req("POST", "/api/users/login-link", await cookieDe(owner), { email: "owner@dominio.com" }));
    assert.equal(res.status, 403);
    assert.equal((await sql`SELECT COUNT(*)::int AS n FROM login_tokens WHERE email = 'owner@dominio.com'`)[0].n, 0);
  });

  test("para otro owner sí, y queda quién lo creó", async () => {
    const res = await loginLink(req("POST", "/api/users/login-link", await cookieDe(owner), { email: "otro-owner@dominio.com" }));
    assert.equal(res.status, 200);
    const fila = (await sql`SELECT created_by FROM login_tokens WHERE email = 'otro-owner@dominio.com'`)[0];
    assert.equal(fila.created_by, owner.id);
  });

  test("el registro (log) lleva ids y nunca correos ni el token", async () => {
    const lineas: string[] = [];
    const info = mock.method(console, "info", (...a: unknown[]) => void lineas.push(a.map(String).join(" ")));
    const res = await loginLink(req("POST", "/api/users/login-link", await cookieDe(owner), { email: "nueva@dominio.com" }));
    info.mock.restore();
    assert.equal(res.status, 200);
    const url = ((await res.json()) as { url: string }).url;
    const token = new URL(url).searchParams.get("token") ?? url.split("token=")[1] ?? "";
    const todo = lineas.join("\n");
    assert.match(todo, new RegExp(owner.id));
    assert.ok(!todo.includes("@"), "el log no debe traer correos");
    assert.ok(token.length > 10 && !todo.includes(token), "el log no debe traer el token");
  });

  test("GET /api/users muestra cuándo y quién creó el último enlace", async () => {
    const res = await getUsers(req("GET", "/api/users", await cookieDe(owner)));
    const data = (await res.json()) as {
      members: { email: string; lastLoginLink: { at: string; byId: string; byName: string } | null }[];
    };
    const nuevaFila = data.members.find((m) => m.email === "nueva@dominio.com")!;
    assert.equal(nuevaFila.lastLoginLink?.byId, owner.id);
    assert.equal(nuevaFila.lastLoginLink?.byName, "Dueño");
    assert.ok(nuevaFila.lastLoginLink?.at);
  });

  test("createLoginLinkFor rechaza al propio actor", async () => {
    const r = await createLoginLinkFor("OWNER@dominio.com", { sql, baseUrl: BASE, actor: { id: owner.id, email: "owner@dominio.com" } });
    assert.deepEqual(r, { ok: false, reason: "self" });
  });
});

describe("4. usuario nuevo que no es owner entra como lector", () => {
  test("rol inicial lector; el owner de la lista sigue siendo owner", async () => {
    const fila = (await sql`SELECT role FROM users WHERE email = 'nueva@dominio.com'`)[0];
    assert.equal(fila.role, "lector");
    assert.equal(owner.role, "owner");
  });
  test("el esquema ya no usa editor como valor por defecto", () => {
    const schema = readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8");
    assert.ok(!/role[^\n]*DEFAULT 'editor'/.test(schema));
  });
});

describe("5. cola y redirección tras el login", () => {
  test("GET /api/queue/run: una persona recibe 403, el cron pasa", async () => {
    const persona = await queueGet(new NextRequest(`${BASE}/api/queue/run`, { headers: await cookieDe(owner) }));
    assert.equal(persona.status, 403);
    const cron = await queueGet(new NextRequest(`${BASE}/api/queue/run`, { headers: { authorization: `Bearer ${CRON}` } }));
    assert.equal(cron.status, 200);
  });
  test("POST /api/queue/run sigue sirviendo a la persona", async () => {
    const res = await queuePost(req("POST", "/api/queue/run", await cookieDe(owner), { brandId: "brand-ndg" }));
    assert.equal(res.status, 200);
  });
  test("safeNextPath rechaza /api/ y sus disfraces", () => {
    for (const v of ["/api/queue/run", "/api", "/API/queue/run", "/x/../api/queue/run", "/%61pi/queue/run", "/\\api/x", "/x/%2e%2e/api/x"]) {
      assert.equal(safeNextPath(v), "/", v);
    }
    assert.equal(safeNextPath("/calendario?x=1"), "/calendario?x=1");
  });
});

describe("6. GET /api/autopilot sin brand_id solo muestra marcas permitidas", () => {
  test("la aprobadora limitada no ve corridas de otras marcas", async () => {
    await sql`INSERT INTO autopilot_runs (id, brand_id, start_date, days) VALUES ('run-ndg', 'brand-ndg', '2026-12-07', 3), ('run-fin', 'brand-finple', '2026-12-07', 3)`;
    const res = await getAutopilot(req("GET", "/api/autopilot", await cookieDe(aprobadora)));
    assert.equal(res.status, 200);
    const texto = JSON.stringify(await res.json());
    assert.ok(texto.includes("run-ndg"));
    assert.ok(!texto.includes("run-fin"));
  });
  test("pedir otra marca por brand_id es 403", async () => {
    const res = await getAutopilot(req("GET", "/api/autopilot?brand_id=brand-finple", await cookieDe(aprobadora)));
    assert.equal(res.status, 403);
  });
});

describe("7. análisis de YouTube de otra marca", () => {
  function simulaYoutube() {
    mock.method(google as unknown as { youtube: (...a: unknown[]) => unknown }, "youtube", () => ({
      videos: {
        list: async () => ({
          data: {
            items: [{ snippet: { title: "Título nuevo", channelTitle: "Canal", channelId: "c1" }, statistics: { viewCount: "10", likeCount: "1", commentCount: "1" }, contentDetails: { duration: "PT1M" } }],
          },
        }),
      },
    }));
    process.env.YOUTUBE_API_KEY = "llave-falsa";
  }
  async function sembrar() {
    await sql`DELETE FROM youtube_analyses WHERE video_id = 'vid-ajeno'`;
    await sql`INSERT INTO youtube_analyses (id, video_id, title, channel, brand_id, annotations, script_adapted)
      VALUES ('an-original', 'vid-ajeno', 'Título original', 'Canal', 'brand-finple', 'notas privadas', 'guion privado')`;
  }

  test("analyze: si el video es de otra marca, 409 y la fila queda intacta (mismo id)", async () => {
    await sembrar();
    simulaYoutube();
    const res = await analyze(req("POST", "/api/youtube-lab/analyze", await cookieDe(owner), { videoId: "vid-ajeno", brand_id: "brand-ndg" }));
    mock.restoreAll();
    assert.equal(res.status, 409);
    const fila = (await sql`SELECT id, title, brand_id, script_adapted FROM youtube_analyses WHERE video_id = 'vid-ajeno'`)[0];
    assert.deepEqual({ ...fila }, { id: "an-original", title: "Título original", brand_id: "brand-finple", script_adapted: "guion privado" });
  });

  test("analyze: un candidato sin marca lo adopta la marca que lo analiza, sin cambiar su id", async () => {
    await sql`DELETE FROM youtube_analyses WHERE video_id = 'vid-libre'`;
    await sql`INSERT INTO youtube_analyses (id, video_id, title, channel, brand_id) VALUES ('an-libre', 'vid-libre', 'Candidato', 'Canal', NULL)`;
    simulaYoutube();
    const res = await analyze(req("POST", "/api/youtube-lab/analyze", await cookieDe(owner), { videoId: "vid-libre", brand_id: "brand-ndg" }));
    mock.restoreAll();
    assert.equal(res.status, 200);
    const fila = (await sql`SELECT id, brand_id FROM youtube_analyses WHERE video_id = 'vid-libre'`)[0];
    assert.deepEqual({ ...fila }, { id: "an-libre", brand_id: "brand-ndg" });
  });

  test("repurposing: leer el análisis de otra marca responde 404", async () => {
    await sembrar();
    const res = await repurpose(
      req("POST", "/api/repurposing", await cookieDe(aprobadora), { brand_id: "brand-ndg", source_kind: "video", source_ref: "vid-ajeno" })
    );
    assert.equal(res.status, 404);
  });
});

describe("8. los medios de un post son de la marca del post", () => {
  let medioAjeno: string;
  let medioPropio: string;
  before(async () => {
    medioAjeno = "media-ajeno";
    medioPropio = "media-propio";
    await sql`INSERT INTO media_items (id, brand_id, url, type) VALUES (${medioAjeno}, 'brand-finple', 'https://cdn.ejemplo.com/f.png', 'image'), (${medioPropio}, 'brand-ndg', 'https://cdn.ejemplo.com/n.png', 'image')`;
  });

  test("crear un post con un medio de otra marca: 400 y no se crea", async () => {
    const antes = (await sql`SELECT COUNT(*)::int AS n FROM posts`)[0].n;
    const res = await createPost(req("POST", "/api/posts", await cookieDe(owner), { brand_id: "brand-ndg", kind: "post", text: "hola", media_ids: [medioAjeno] }));
    assert.equal(res.status, 400);
    assert.equal((await sql`SELECT COUNT(*)::int AS n FROM posts`)[0].n, antes);
  });

  test("crear con un medio propio sí pasa; editar para meter uno ajeno: 400 y queda igual", async () => {
    const ok = await createPost(req("POST", "/api/posts", await cookieDe(owner), { brand_id: "brand-ndg", kind: "post", text: "hola", media_ids: [medioPropio] }));
    assert.equal(ok.status, 201);
    const id = ((await ok.json()) as { post: { id: string } }).post.id;
    const res = await patchPost(req("PATCH", `/api/posts/${id}`, await cookieDe(owner), { media_ids: [medioAjeno] }), { params: { id } });
    assert.equal(res.status, 400);
    const guardado = (await sql`SELECT media_ids FROM posts WHERE id = ${id}`)[0].media_ids;
    assert.deepEqual(typeof guardado === "string" ? JSON.parse(guardado) : guardado, [medioPropio]);
  });

  test("publicar un post con medio de otra marca falla antes de reclamarlo", async () => {
    await sql`INSERT INTO posts (id, brand_id, account_ids, kind, text, media_ids, status, approved, approved_by)
      VALUES ('post-medio-ajeno', 'brand-ndg', ${JSON.stringify(["cuenta-x"])}, 'post', 'hola', ${JSON.stringify([medioAjeno])}, 'scheduled', true, ${owner.id})`;
    const r = await publishPost("post-medio-ajeno");
    assert.equal(r.outcome, "failed");
    assert.match(String(r.error), /medios/i);
    const fila = (await sql`SELECT status FROM posts WHERE id = 'post-medio-ajeno'`)[0];
    assert.notEqual(fila.status, "publishing");
  });
});

describe("9. cabeceras de seguridad en todas las rutas", () => {
  test("next.config.mjs las pone en /(.*)", async () => {
    const cfg = (await import("../next.config.mjs")).default as { headers(): Promise<{ source: string; headers: { key: string; value: string }[] }[]> };
    const reglas = await cfg.headers();
    const todas = reglas.find((r) => r.source === "/(.*)");
    assert.ok(todas, "falta la regla para todas las rutas");
    const mapa = Object.fromEntries(todas.headers.map((h) => [h.key, h.value]));
    assert.equal(mapa["Content-Security-Policy"], "frame-ancestors 'none'");
    assert.equal(mapa["X-Frame-Options"], "DENY");
    assert.equal(mapa["X-Content-Type-Options"], "nosniff");
    assert.equal(mapa["Referrer-Policy"], "no-referrer");
    assert.ok(reglas.some((r) => r.source === "/sw.js"), "se conservan las reglas del service worker");
  });
});

describe("10. tope de enlaces por correo y hora, contado en la base", () => {
  test("el 6.º pedido no manda correo ni inserta, y la respuesta es la misma", async () => {
    const enviados: string[] = [];
    const now = new Date("2026-12-07T10:00:00Z");
    const pedir = () =>
      requestMagicLink(
        { email: "apro@dominio.com", ip: "203.0.113.9" },
        {
          sql,
          baseUrl: BASE,
          send: async (to) => void enviados.push(to),
          now,
          // límites en memoria holgados: lo que se prueba es el tope de la base
          limits: { byAddress: createRateLimiter({ limit: 100, windowMs: 60_000 }), byIp: createRateLimiter({ limit: 100, windowMs: 60_000 }) },
          minDurationMs: 0,
        }
      );
    await sql`DELETE FROM login_tokens WHERE email = 'apro@dominio.com'`;
    const respuestas = [];
    for (let i = 0; i < MAGIC_LINK_MAX_PER_HOUR + 1; i++) respuestas.push(await pedir());
    assert.equal(enviados.length, MAGIC_LINK_MAX_PER_HOUR);
    assert.equal((await sql`SELECT COUNT(*)::int AS n FROM login_tokens WHERE email = 'apro@dominio.com'`)[0].n, MAGIC_LINK_MAX_PER_HOUR);
    assert.deepEqual(respuestas[respuestas.length - 1], respuestas[0]);
  });
});

describe("11. sin el id real de Google Ads en archivos versionados", () => {
  test("ningún archivo del repo trae 854-353-3447", async () => {
    const { execFileSync } = await import("node:child_process");
    const archivos = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: new URL("..", import.meta.url) })
      .toString()
      .split("\0")
      .filter((f) => f && !f.startsWith("tests/") && !/\.(png|jpg|ico|woff2?)$/.test(f));
    assert.ok(archivos.length > 50, "git debe listar los archivos del repo");
    const malos = archivos.filter((f) => {
      try {
        return readFileSync(new URL(`../${f}`, import.meta.url), "utf8").includes("854-353-3447");
      } catch {
        return false;
      }
    });
    assert.deepEqual(malos, []);
  });
});
