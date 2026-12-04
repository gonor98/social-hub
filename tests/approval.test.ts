// Pruebas de la puerta de aprobación: un agente nunca aprueba, programa,
// publica ni responde, aunque mande approved=true. Correr con: npm test

import { beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { SESSION_COOKIE, createSessionToken } from "../lib/auth";
import {
  OWNER_ONLY_MESSAGE,
  checkOwnerApproval,
  planPostCreate,
  planPostPatch,
} from "../lib/approval";
import type { SessionUser } from "../lib/roles";
import type { Post } from "../lib/types";
import { POST as publishRoute } from "../app/api/publish/route";
import { POST as replyRoute } from "../app/api/inbox/[id]/reply/route";
import { GET as queueRunGet, POST as queueRunPost } from "../app/api/queue/run/route";

const NOW = "2026-12-03T18:00:00.000Z";
const MCP_TOKEN = "token-de-agente-de-prueba-0123456789abcdef";
/** Una persona con rol owner (las personas siempre llegan como SessionUser). */
const OWNER: SessionUser = {
  id: "user-dueno",
  email: "ejemplo@dominio.com",
  name: "Dueño",
  role: "owner",
  brandIds: [],
};

beforeEach(() => {
  process.env.OWNER_PASSWORD = "una-frase-larga-de-prueba";
  process.env.SESSION_SECRET = "sesion-secreta-de-prueba-0123456789abcdef";
  process.env.MCP_TOKEN = MCP_TOKEN;
  process.env.CRON_SECRET = "token-de-cron-de-prueba-0123456789abcdef";
  delete process.env.DATABASE_URL; // las rutas deben negar ANTES de tocar la base
});

function post(overrides: Partial<Post> = {}): Post {
  return {
    id: "post-1",
    brand_id: "brand-ndg",
    account_ids: ["acc-ig"],
    kind: "post",
    text: "Texto aprobado",
    media_ids: ["media-1"],
    status: "scheduled",
    scheduled_at: "2026-12-05T16:00:00.000Z",
    published_at: null,
    approved: true,
    approved_at: "2026-12-03T10:00:00.000Z",
    approved_by: "owner",
    external_ids: {},
    error: null,
    created_at: NOW,
    updated_at: NOW,
    ...overrides,
  };
}

describe("checkOwnerApproval (publicar / responder)", () => {
  test("sin sesión: 401", () => {
    const r = checkOwnerApproval(null, { approved: true });
    assert.equal(r.ok, false);
    assert.equal(!r.ok && r.status, 401);
  });

  test("agente o cron con approved=true: 403", () => {
    for (const p of ["agent", "cron"] as const) {
      const r = checkOwnerApproval(p, { approved: true });
      assert.equal(!r.ok && r.status, 403, p);
      assert.equal(!r.ok && r.error, OWNER_ONLY_MESSAGE);
    }
  });

  test("dueño sin approved=true: 403; con approved=true: ok", () => {
    assert.equal(checkOwnerApproval(OWNER, {}).ok, false);
    assert.equal(checkOwnerApproval(OWNER, { approved: "true" }).ok, false);
    assert.equal(checkOwnerApproval(OWNER, { approved: true }).ok, true);
  });
});

describe("planPostCreate", () => {
  test("un agente no puede crear un post aprobado", () => {
    const r = planPostCreate("agent", { approved: true, scheduled_at: NOW }, NOW);
    assert.equal(!r.ok && r.status, 403);
  });

  test("la fecha de un agente queda como sugerencia en un borrador", () => {
    const r = planPostCreate("agent", { scheduled_at: "2026-12-10T15:00:00Z" }, NOW);
    assert.ok(r.ok);
    assert.equal(r.plan.status, "draft");
    assert.equal(r.plan.approved, false);
    assert.equal(r.plan.approved_by, null);
    assert.equal(r.plan.scheduled_at, "2026-12-10T15:00:00.000Z");
  });

  test("el dueño puede crear aprobado y programado, y queda registrado", () => {
    const r = planPostCreate(OWNER, { approved: true, scheduled_at: "2026-12-10T15:00:00Z" }, NOW);
    assert.ok(r.ok);
    assert.equal(r.plan.status, "scheduled");
    assert.equal(r.plan.approved_by, OWNER.id);
    assert.equal(r.plan.approved_at, NOW);
  });

  test("kind o fecha inválidos: 400", () => {
    assert.equal(planPostCreate(OWNER, { kind: "reel" }, NOW).ok, false);
    assert.equal(planPostCreate(OWNER, { scheduled_at: "mañana" }, NOW).ok, false);
  });
});

describe("planPostPatch", () => {
  test("un agente no puede aprobar ni programar", () => {
    const draft = post({ status: "draft", approved: false, approved_at: null, approved_by: null });
    const a = planPostPatch(draft, { approved: true }, "agent", NOW);
    assert.equal(!a.ok && a.status, 403);
    const b = planPostPatch(draft, { status: "scheduled", scheduled_at: NOW, approved: true }, "agent", NOW);
    assert.equal(!b.ok && b.status, 403);
    const c = planPostPatch(post(), { status: "scheduled" }, "agent", NOW);
    assert.equal(!c.ok && c.status, 403);
  });

  test("si un agente edita un post aprobado, pierde la aprobación y vuelve a borrador", () => {
    for (const change of [
      { text: "Texto cambiado por el agente" },
      { media_ids: ["media-2"] },
      { account_ids: ["acc-ig", "acc-x"] },
      { kind: "story" },
      { scheduled_at: "2026-12-04T00:00:00Z" },
    ]) {
      const r = planPostPatch(post(), change, "agent", NOW);
      assert.ok(r.ok, JSON.stringify(change));
      assert.equal(r.plan.approved, false, JSON.stringify(change));
      assert.equal(r.plan.approved_by, null);
      assert.equal(r.plan.status, "draft");
    }
  });

  test("editar sin cambiar nada conserva la aprobación", () => {
    const r = planPostPatch(post(), { text: "Texto aprobado", scheduled_at: "2026-12-05T16:00:00Z" }, "agent", NOW);
    assert.ok(r.ok);
    assert.equal(r.plan.approved, true);
    assert.equal(r.plan.status, "scheduled");
  });

  test("el dueño también pierde la aprobación si edita sin volver a aprobar", () => {
    const r = planPostPatch(post(), { text: "Nuevo" }, OWNER, NOW);
    assert.ok(r.ok);
    assert.equal(r.plan.approved, false);
    assert.equal(r.plan.status, "draft");
  });

  test("el dueño aprueba y programa en una sola petición", () => {
    const draft = post({ status: "draft", approved: false, approved_at: null, approved_by: null });
    const r = planPostPatch(draft, { approved: true, status: "scheduled", scheduled_at: "2026-12-06T10:00:00Z", text: "Final" }, OWNER, NOW);
    assert.ok(r.ok);
    assert.equal(r.plan.status, "scheduled");
    assert.equal(r.plan.approved_by, OWNER.id);
    assert.equal(r.plan.approved_at, NOW);
    assert.equal(r.plan.text, "Final");
  });

  test("una aprobación vieja sin approved_by='owner' no cuenta", () => {
    const legacy = post({ approved_by: null });
    const r = planPostPatch(legacy, { status: "scheduled" }, OWNER, NOW);
    assert.equal(!r.ok && r.status, 403);
  });

  test("cualquiera autenticado puede quitar aprobación o desprogramar", () => {
    const a = planPostPatch(post(), { approved: false }, "agent", NOW);
    assert.ok(a.ok);
    assert.equal(a.plan.approved, false);
    assert.equal(a.plan.status, "draft");
    const b = planPostPatch(post(), { status: "draft" }, "agent", NOW);
    assert.ok(b.ok);
    assert.equal(b.plan.status, "draft");
  });

  test("un post publicado no se edita", () => {
    const r = planPostPatch(post({ status: "published" }), { text: "x" }, OWNER, NOW);
    assert.equal(!r.ok && r.status, 409);
  });
});

describe("rutas que envían algo real", () => {
  const agentHeaders = { authorization: `Bearer ${MCP_TOKEN}`, "content-type": "application/json" };

  function jsonReq(path: string, body: unknown, headers: Record<string, string>, method = "POST") {
    return new NextRequest(`https://hub.example.com${path}`, {
      method,
      headers,
      body: method === "GET" ? undefined : JSON.stringify(body),
    });
  }

  test("POST /api/publish: agente con approved=true recibe 403", async () => {
    const res = await publishRoute(jsonReq("/api/publish", { postId: "post-1", approved: true }, agentHeaders));
    assert.equal(res.status, 403);
  });

  test("POST /api/publish: sin credenciales 401; dueño sin approved 403", async () => {
    const anon = await publishRoute(jsonReq("/api/publish", { postId: "p", approved: true }, {}));
    assert.equal(anon.status, 401);
    const cookie = `${SESSION_COOKIE}=${await createSessionToken()}`;
    const owner = await publishRoute(jsonReq("/api/publish", { postId: "p" }, { cookie }));
    assert.equal(owner.status, 403);
  });

  test("POST /api/inbox/[id]/reply: agente con approved=true recibe 403", async () => {
    const res = await replyRoute(
      jsonReq("/api/inbox/t-1/reply", { body: "Hola", approved: true }, agentHeaders),
      { params: { id: "t-1" } }
    );
    assert.equal(res.status, 403);
  });

  test("/api/queue/run: un agente no puede correr la cola", async () => {
    const post = await queueRunPost(jsonReq("/api/queue/run", {}, agentHeaders));
    assert.equal(post.status, 403);
    const get = await queueRunGet(jsonReq("/api/queue/run", undefined, agentHeaders, "GET"));
    assert.equal(get.status, 403);
  });
});
