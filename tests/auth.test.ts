// Pruebas de autenticación: sesión firmada, bearer de agentes/cron y el
// middleware que cierra la app pública. Correr con: npm test

import { beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import {
  SESSION_COOKIE,
  checkOwnerPassword,
  createSessionToken,
  getPrincipal,
  isAgentAllowed,
  isCronAllowed,
  secretsEqual,
  verifySessionToken,
} from "../lib/auth";
import { middleware } from "../middleware";

const OWNER_PASSWORD = "una-frase-larga-de-prueba";
const SESSION_SECRET = "sesion-secreta-de-prueba-0123456789abcdef";
const MCP_TOKEN = "token-de-agente-de-prueba-0123456789abcdef";
const CRON_SECRET = "token-de-cron-de-prueba-0123456789abcdef";
const BASE = "https://hub.example.com";

function setEnv() {
  process.env.OWNER_PASSWORD = OWNER_PASSWORD;
  process.env.SESSION_SECRET = SESSION_SECRET;
  process.env.MCP_TOKEN = MCP_TOKEN;
  process.env.CRON_SECRET = CRON_SECRET;
}

async function ownerCookie(): Promise<string> {
  return `${SESSION_COOKIE}=${await createSessionToken()}`;
}

function req(path: string, init: { method?: string; headers?: Record<string, string> } = {}) {
  return new NextRequest(`${BASE}${path}`, {
    method: init.method ?? "GET",
    headers: init.headers ?? {},
  });
}

beforeEach(setEnv);

describe("secretos y sesión", () => {
  test("secretsEqual compara en tiempo constante y distingue longitudes", async () => {
    assert.equal(await secretsEqual("abc", "abc"), true);
    assert.equal(await secretsEqual("abc", "abd"), false);
    assert.equal(await secretsEqual("abc", "abcd"), false);
  });

  test("la cookie de sesión válida se acepta", async () => {
    assert.equal(await verifySessionToken(await createSessionToken()), true);
  });

  test("firma alterada, token vencido o mal formado se rechazan", async () => {
    const now = Math.floor(Date.now() / 1000);
    const token = await createSessionToken(now, 60);
    const [v, exp, sig] = token.split(".");
    assert.equal(await verifySessionToken(`${v}.${Number(exp) + 9999}.${sig}`), false);
    assert.equal(await verifySessionToken(`${v}.${exp}.${sig.slice(0, -2)}xx`), false);
    assert.equal(await verifySessionToken(token, now + 61), false);
    assert.equal(await verifySessionToken("basura"), false);
    assert.equal(await verifySessionToken(""), false);
  });

  test("un token firmado con otro SESSION_SECRET no sirve", async () => {
    const token = await createSessionToken();
    process.env.SESSION_SECRET = "otro-secreto-distinto-0123456789abcdefgh";
    assert.equal(await verifySessionToken(token), false);
  });

  test("contraseña del dueño", async () => {
    assert.equal(await checkOwnerPassword(OWNER_PASSWORD), true);
    assert.equal(await checkOwnerPassword("otra"), false);
    assert.equal(await checkOwnerPassword(undefined), false);
    process.env.OWNER_PASSWORD = "corta"; // menos de 12: login desactivado
    assert.equal(await checkOwnerPassword("corta"), false);
  });
});

describe("getPrincipal", () => {
  test("cookie firmada = owner", async () => {
    const h = new Headers({ cookie: `otra=1; ${await ownerCookie()}` });
    assert.equal(await getPrincipal(h), "owner");
  });

  test("bearer MCP_TOKEN = agent, CRON_SECRET = cron", async () => {
    assert.equal(await getPrincipal(new Headers({ authorization: `Bearer ${MCP_TOKEN}` })), "agent");
    assert.equal(await getPrincipal(new Headers({ authorization: `Bearer ${CRON_SECRET}` })), "cron");
  });

  test("bearer equivocado, header falso o nada = null", async () => {
    assert.equal(await getPrincipal(new Headers({ authorization: "Bearer nope" })), null);
    assert.equal(await getPrincipal(new Headers({ "x-sh-principal": "owner" })), null);
    assert.equal(await getPrincipal(new Headers()), null);
  });

  test("MCP_TOKEN corto (menos de 32) no se acepta", async () => {
    process.env.MCP_TOKEN = "corto";
    assert.equal(await getPrincipal(new Headers({ authorization: "Bearer corto" })), null);
  });
});

describe("permisos de agentes y cron", () => {
  test("los agentes leen y crean/editan borradores", () => {
    assert.equal(isAgentAllowed("GET", "/api/posts"), true);
    assert.equal(isAgentAllowed("POST", "/api/posts"), true);
    assert.equal(isAgentAllowed("PATCH", "/api/posts/post-1"), true);
    assert.equal(isAgentAllowed("PATCH", "/api/inbox/t-1"), true);
  });

  test("los agentes NO publican, responden, borran ni tocan cuentas", () => {
    assert.equal(isAgentAllowed("POST", "/api/publish"), false);
    assert.equal(isAgentAllowed("POST", "/api/queue/run"), false);
    assert.equal(isAgentAllowed("POST", "/api/inbox/t-1/reply"), false);
    assert.equal(isAgentAllowed("DELETE", "/api/posts/post-1"), false);
    assert.equal(isAgentAllowed("GET", "/api/oauth/instagram"), false);
    assert.equal(isAgentAllowed("PATCH", "/api/accounts/a-1"), false);
    assert.equal(isAgentAllowed("DELETE", "/api/accounts"), false);
    assert.equal(isAgentAllowed("POST", "/api/analytics/sync"), false);
  });

  test("el cron solo corre la cola", () => {
    assert.equal(isCronAllowed("GET", "/api/queue/run"), true);
    assert.equal(isCronAllowed("POST", "/api/publish"), false);
    assert.equal(isCronAllowed("GET", "/api/inbox"), false);
  });
});

describe("middleware", () => {
  test("sin credenciales: la API responde 401", async () => {
    const res = await middleware(req("/api/posts"));
    assert.equal(res.status, 401);
  });

  test("sin credenciales: una página redirige a /login", async () => {
    const res = await middleware(req("/cola"));
    assert.equal(res.status, 307);
    assert.match(res.headers.get("location") ?? "", /\/login\?next=%2Fcola$/);
  });

  test("sin OWNER_PASSWORD/SESSION_SECRET la API falla cerrada (503)", async () => {
    delete process.env.OWNER_PASSWORD;
    delete process.env.SESSION_SECRET;
    const res = await middleware(req("/api/inbox?brand_id=x"));
    assert.equal(res.status, 503);
  });

  test("/login y /api/auth/login son públicos", async () => {
    for (const path of ["/login", "/api/auth/login"]) {
      const res = await middleware(req(path, { method: path.startsWith("/api") ? "POST" : "GET" }));
      assert.equal(res.headers.get("x-middleware-next"), "1", path);
    }
  });

  test("agente: puede crear borradores pero no publicar ni responder", async () => {
    const auth = { authorization: `Bearer ${MCP_TOKEN}` };
    const ok = await middleware(req("/api/posts", { method: "POST", headers: auth }));
    assert.equal(ok.headers.get("x-middleware-next"), "1");
    assert.equal(ok.headers.get("x-middleware-request-x-sh-principal"), "agent");
    for (const [method, path] of [
      ["POST", "/api/publish"],
      ["POST", "/api/inbox/t-1/reply"],
      ["POST", "/api/queue/run"],
      ["GET", "/api/oauth/x"],
      ["GET", "/cola"],
    ] as const) {
      const res = await middleware(req(path, { method, headers: auth }));
      assert.equal(res.status, 403, `${method} ${path}`);
    }
  });

  test("dueño: pasa, pero un POST desde otro origen se bloquea (CSRF)", async () => {
    const cookie = await ownerCookie();
    const ok = await middleware(
      req("/api/publish", { method: "POST", headers: { cookie, origin: BASE } })
    );
    assert.equal(ok.headers.get("x-middleware-request-x-sh-principal"), "owner");
    const csrf = await middleware(
      req("/api/publish", { method: "POST", headers: { cookie, origin: "https://malo.example" } })
    );
    assert.equal(csrf.status, 403);
  });

  test("un cliente no puede inyectar x-sh-principal", async () => {
    const res = await middleware(req("/api/posts", { headers: { "x-sh-principal": "owner" } }));
    assert.equal(res.status, 401);
  });
});
