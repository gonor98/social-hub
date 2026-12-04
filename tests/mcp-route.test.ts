// Pruebas del MCP remoto (app/api/mcp/route.ts): autenticación con
// MCP_TOKEN, initialize, tools/list y una herramienta de lectura contra la
// API de la app (fetch simulado). Correr con: npm test

import { afterEach, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { POST, GET } from "../app/api/mcp/route";
import { TOOL_REGISTRARS } from "../mcp/src/register";

const MCP_TOKEN = "token-de-agente-de-prueba-0123456789abcdef";
const URL_MCP = "https://hub.ejemplo.test/api/mcp";
const realFetch = globalThis.fetch;

interface FetchCall {
  url: string;
  method: string;
  authorization: string | null;
}
let calls: FetchCall[] = [];

beforeEach(() => {
  process.env.MCP_TOKEN = MCP_TOKEN;
  calls = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const headers = new Headers(init?.headers);
    calls.push({ url, method: init?.method ?? "GET", authorization: headers.get("authorization") });
    if (url === "https://hub.ejemplo.test/api/brands") {
      return new Response(JSON.stringify({ brands: [{ id: "brand-ndg", name: "NDG" }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ error: "no simulado" }), { status: 404 });
  }) as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

function rpc(body: unknown, authorization?: string): Request {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
  };
  if (authorization !== undefined) headers.Authorization = authorization;
  return new Request(URL_MCP, { method: "POST", headers, body: JSON.stringify(body) });
}

const INIT = {
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "prueba", version: "1.0.0" },
  },
};

describe("/api/mcp: autenticación", () => {
  test("sin token: 401 con WWW-Authenticate y sin llamar a la API", async () => {
    const res = await POST(rpc(INIT));
    assert.equal(res.status, 401);
    assert.match(res.headers.get("www-authenticate") ?? "", /^Bearer/);
    assert.equal(calls.length, 0);
  });

  test("token equivocado: 401", async () => {
    const res = await POST(rpc(INIT, "Bearer token-equivocado-0123456789abcdef0123"));
    assert.equal(res.status, 401);
  });

  test("token sin esquema Bearer: 401", async () => {
    const res = await POST(rpc(INIT, MCP_TOKEN));
    assert.equal(res.status, 401);
  });

  test("MCP_TOKEN sin configurar en la app: 503", async () => {
    delete process.env.MCP_TOKEN;
    const res = await POST(rpc(INIT, `Bearer ${MCP_TOKEN}`));
    assert.equal(res.status, 503);
  });

  test("GET con token: 405 (servidor sin sesión, solo POST)", async () => {
    const res = await GET(
      new Request(URL_MCP, {
        method: "GET",
        headers: { Authorization: `Bearer ${MCP_TOKEN}`, Accept: "text/event-stream" },
      })
    );
    assert.equal(res.status, 405);
  });
});

describe("/api/mcp: protocolo", () => {
  test("initialize responde con el nombre del servidor", async () => {
    const res = await POST(rpc(INIT, `Bearer ${MCP_TOKEN}`));
    assert.equal(res.status, 200);
    const json = (await res.json()) as { result: { serverInfo: { name: string }; instructions?: string } };
    assert.equal(json.result.serverInfo.name, "social-hub-mcp");
    assert.match(json.result.instructions ?? "", /BORRADOR/);
  });

  test("tools/list expone las herramientas de borrador y ninguna de publicar", async () => {
    const res = await POST(rpc({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }, `Bearer ${MCP_TOKEN}`));
    assert.equal(res.status, 200);
    const json = (await res.json()) as { result: { tools: { name: string }[] } };
    const names = json.result.tools.map((t) => t.name);
    for (const expected of ["list_brands", "list_accounts", "create_post", "list_posts", "update_post", "list_inbox", "draft_inbox_reply"]) {
      assert.ok(names.includes(expected), `falta ${expected}`);
    }
    for (const name of names) {
      assert.doesNotMatch(name, /publish|approve|send|connect|reply_inbox|schedule/i, `herramienta prohibida: ${name}`);
    }
    assert.ok(TOOL_REGISTRARS.length >= 7);
  });

  test("tools/call list_brands llama a la API de la app con el mismo token", async () => {
    const res = await POST(
      rpc(
        { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "list_brands", arguments: {} } },
        `Bearer ${MCP_TOKEN}`
      )
    );
    assert.equal(res.status, 200);
    const json = (await res.json()) as { result: { content: { type: string; text: string }[]; isError?: boolean } };
    assert.notEqual(json.result.isError, true);
    assert.match(json.result.content[0].text, /brand-ndg/);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "https://hub.ejemplo.test/api/brands");
    assert.equal(calls[0].method, "GET");
    assert.equal(calls[0].authorization, `Bearer ${MCP_TOKEN}`);
  });
});
