// Avisos push para aprobar desde el celular: solo personas con sesión se
// suscriben; el aviso sale solo a owner/aprobador con acceso a la marca, una
// vez por marca cada 30 min; lo caducado (410) se borra; sin llaves VAPID no
// pasa nada y crear el borrador sigue funcionando. El envío real se simula:
// ninguna prueba toca la red.

import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import webpush from "web-push";
import { getSql, resetSqlForTests, type Sql } from "../lib/db";
import {
  MAX_SUBSCRIPTIONS_PER_USER,
  PUSH_COOLDOWN_MINUTES,
  notifyNewDrafts,
  pushConfig,
  saveSubscription,
  setPushSenderForTests,
  type PushSender,
} from "../lib/push";
import type { SessionUser } from "../lib/roles";
import { SESSION_COOKIE, createUserSessionToken, isAgentAllowed, isCronAllowed } from "../lib/session";
import { getSetupStatus } from "../lib/setup-status";
import { updateTeamMember, upsertUserOnLogin } from "../lib/users";
import { migrate } from "../scripts/migrate";
import { DELETE as unsubscribe, GET as pushInfo, POST as subscribe } from "../app/api/push/subscription/route";
import { POST as createPost } from "../app/api/posts/route";
import { POST as cronAutopilot } from "../app/api/cron/autopilot/route";

const BASE = "https://hub.example.com";
const AGENT = "token-de-agente-de-prueba-0123456789abcdef";
const CRON = "llave-del-cron-de-prueba-0123456789abcdef";
const vapid = webpush.generateVAPIDKeys();
const realFetch = globalThis.fetch;

let sql: Sql;
let owner: SessionUser;
let aprobNdg: SessionUser;
let aprobFin: SessionUser;
let editora: SessionUser;
let lectora: SessionUser;

/** Suscripción con claves del tamaño real (p256dh 65 bytes, auth 16 bytes). */
function fakeSub(tag: string) {
  return {
    endpoint: `https://fcm.googleapis.com/fcm/send/${tag}`,
    keys: {
      p256dh: Buffer.alloc(65, 7).toString("base64url"),
      auth: Buffer.alloc(16, 3).toString("base64url"),
    },
  };
}

function setEnv(withKeys = true) {
  process.env.SESSION_SECRET = "sesion-secreta-de-prueba-0123456789abcdef";
  process.env.MCP_TOKEN = AGENT;
  process.env.CRON_SECRET = CRON;
  process.env.OWNER_EMAILS = "ejemplo@dominio.com";
  process.env.ALLOWED_EMAILS = "aprob.ndg@dominio.com, aprob.fin@dominio.com, editora@dominio.com, lectora@dominio.com";
  delete process.env.GEMINI_API_KEY;
  delete process.env.GROQ_API_KEY;
  delete process.env.OPENROUTER_API_KEY;
  globalThis.fetch = realFetch;
  if (withKeys) {
    process.env.VAPID_PUBLIC_KEY = vapid.publicKey;
    process.env.VAPID_PRIVATE_KEY = vapid.privateKey;
    process.env.VAPID_SUBJECT = "mailto:avisos@dominio.com";
  } else {
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    delete process.env.VAPID_SUBJECT;
  }
}

const bearer = (t: string) => ({ authorization: `Bearer ${t}` });
async function as(user: SessionUser): Promise<Record<string, string>> {
  return { cookie: `${SESSION_COOKIE}=${await createUserSessionToken(user)}` };
}
function call(path: string, headers: Record<string, string>, method: string, body?: unknown) {
  return new NextRequest(`${BASE}${path}`, {
    method,
    headers: body === undefined ? headers : { ...headers, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

interface Sent {
  endpoint: string;
  payload: { title: string; body: string; url: string; tag: string };
}
let sent: Sent[] = [];
let respond: (endpoint: string) => void = () => undefined;
const fakeSender: PushSender = async (target, payload) => {
  respond(target.endpoint);
  sent.push({ endpoint: target.endpoint, payload: JSON.parse(payload) as Sent["payload"] });
};

const subsOf = async (userId: string) =>
  Number((await sql`SELECT COUNT(*)::int AS n FROM push_subscriptions WHERE user_id = ${userId}`)[0].n);
const draftsOf = async (brand: string) =>
  Number((await sql`SELECT COUNT(*)::int AS n FROM posts WHERE brand_id = ${brand}`)[0].n);
const agentDraft = (brand: string) =>
  createPost(call("/api/posts", bearer(AGENT), "POST", { brand_id: brand, kind: "post", text: "Borrador de prueba" }));

before(async () => {
  setEnv();
  process.env.DATABASE_URL = "pglite:";
  resetSqlForTests();
  await migrate();
  sql = getSql()!;
  owner = (await upsertUserOnLogin(sql, { email: "ejemplo@dominio.com", name: "Dueño" }))!;
  aprobNdg = (await upsertUserOnLogin(sql, { email: "aprob.ndg@dominio.com", name: "Ana" }))!;
  aprobFin = (await upsertUserOnLogin(sql, { email: "aprob.fin@dominio.com", name: "Beto" }))!;
  editora = (await upsertUserOnLogin(sql, { email: "editora@dominio.com", name: "Edi" }))!;
  lectora = (await upsertUserOnLogin(sql, { email: "lectora@dominio.com", name: "Lec" }))!;
  assert.ok((await updateTeamMember(sql, owner, aprobNdg.id, { role: "aprobador", brand_ids: ["brand-ndg"] })).ok);
  assert.ok((await updateTeamMember(sql, owner, aprobFin.id, { role: "aprobador", brand_ids: ["brand-finple"] })).ok);
  assert.ok((await updateTeamMember(sql, owner, lectora.id, { role: "lector" })).ok);
  aprobNdg = { ...aprobNdg, role: "aprobador", brandIds: ["brand-ndg"] };
  aprobFin = { ...aprobFin, role: "aprobador", brandIds: ["brand-finple"] };
  lectora = { ...lectora, role: "lector" };
});

after(() => {
  setPushSenderForTests(null);
  globalThis.fetch = realFetch;
  delete process.env.DATABASE_URL;
  delete process.env.VAPID_PUBLIC_KEY;
  delete process.env.VAPID_PRIVATE_KEY;
  delete process.env.VAPID_SUBJECT;
  resetSqlForTests();
});

beforeEach(async () => {
  setEnv();
  sent = [];
  respond = () => undefined;
  setPushSenderForTests(fakeSender);
  await sql`DELETE FROM push_subscriptions`;
  await sql`DELETE FROM push_brand_notices`;
});

describe("suscribirse", () => {
  test("agente y cron no tienen el camino abierto (middleware) ni la ruta (403)", async () => {
    assert.ok(!isAgentAllowed("POST", "/api/push/subscription"));
    assert.ok(!isAgentAllowed("DELETE", "/api/push/subscription"));
    assert.ok(!isCronAllowed("POST", "/api/push/subscription"));
    const body = fakeSub("a");
    for (const who of [bearer(AGENT), bearer(CRON)]) {
      assert.equal((await subscribe(call("/api/push/subscription", who, "POST", body))).status, 403);
      assert.equal((await unsubscribe(call("/api/push/subscription", who, "DELETE", { endpoint: body.endpoint }))).status, 403);
      assert.equal((await pushInfo(call("/api/push/subscription", who, "GET"))).status, 403);
    }
    assert.equal((await subscribe(call("/api/push/subscription", {}, "POST", body))).status, 401);
    assert.equal(Number((await sql`SELECT COUNT(*)::int AS n FROM push_subscriptions`)[0].n), 0);
  });

  test("solo quien aprueba: editor y lector reciben 403", async () => {
    const body = fakeSub("b");
    assert.equal((await subscribe(call("/api/push/subscription", await as(editora), "POST", body))).status, 403);
    assert.equal((await subscribe(call("/api/push/subscription", await as(lectora), "POST", body))).status, 403);
  });

  test("una persona aprobadora guarda y borra su propia suscripción", async () => {
    const body = fakeSub("c");
    const res = await subscribe(call("/api/push/subscription", await as(aprobNdg), "POST", body));
    assert.equal(res.status, 201);
    assert.equal(await subsOf(aprobNdg.id), 1);
    // Repetir el mismo dispositivo no duplica.
    await subscribe(call("/api/push/subscription", await as(aprobNdg), "POST", body));
    assert.equal(await subsOf(aprobNdg.id), 1);
    // Otra persona no puede borrar la de ella.
    const ajena = await unsubscribe(call("/api/push/subscription", await as(owner), "DELETE", { endpoint: body.endpoint }));
    assert.equal(((await ajena.json()) as { removed: number }).removed, 0);
    assert.equal(await subsOf(aprobNdg.id), 1);
    const propia = await unsubscribe(call("/api/push/subscription", await as(aprobNdg), "DELETE", { endpoint: body.endpoint }));
    assert.equal(((await propia.json()) as { removed: number }).removed, 1);
    assert.equal(await subsOf(aprobNdg.id), 0);
  });

  test("rechaza endpoints que no son de un servicio de push y claves mal formadas", async () => {
    const who = await as(owner);
    const ok = fakeSub("d");
    for (const endpoint of [
      "http://fcm.googleapis.com/fcm/send/x",
      "https://intranet.local/hook",
      "https://169.254.169.254/latest",
      "https://fcm.googleapis.com.evil.com/x",
      "no-es-url",
    ]) {
      assert.equal((await subscribe(call("/api/push/subscription", who, "POST", { ...ok, endpoint }))).status, 400, endpoint);
    }
    assert.equal(
      (await subscribe(call("/api/push/subscription", who, "POST", { endpoint: ok.endpoint, keys: { p256dh: "corta", auth: "x" } }))).status,
      400
    );
  });

  test("GET dice si está configurado y entrega solo la llave pública", async () => {
    const res = await pushInfo(call("/api/push/subscription", await as(owner), "GET"));
    const json = (await res.json()) as { configured: boolean; publicKey: string };
    assert.equal(json.configured, true);
    assert.equal(json.publicKey, vapid.publicKey);
    assert.ok(!JSON.stringify(json).includes(vapid.privateKey));
    setEnv(false);
    const off = (await (await pushInfo(call("/api/push/subscription", await as(owner), "GET"))).json()) as {
      configured: boolean;
      publicKey: string | null;
    };
    assert.deepEqual(off, { configured: false, publicKey: null });
    assert.equal((await subscribe(call("/api/push/subscription", await as(owner), "POST", fakeSub("e")))).status, 503);
  });

  test("tope de dispositivos por persona", async () => {
    for (let i = 0; i < MAX_SUBSCRIPTIONS_PER_USER + 3; i++) {
      await saveSubscription(sql, owner.id, fakeSub(`tope-${i}`));
    }
    assert.equal(await subsOf(owner.id), MAX_SUBSCRIPTIONS_PER_USER);
  });
});

describe("mandar el aviso", () => {
  async function subscribeAll() {
    await saveSubscription(sql, owner.id, fakeSub("owner"));
    await saveSubscription(sql, aprobNdg.id, fakeSub("aprob-ndg"));
    await saveSubscription(sql, aprobFin.id, fakeSub("aprob-fin"));
    // Un editor y un lector con suscripción (p. ej. de cuando tenían otro rol): no deben recibir.
    await saveSubscription(sql, editora.id, fakeSub("editora"));
    await saveSubscription(sql, lectora.id, fakeSub("lectora"));
  }
  const endpoints = () => sent.map((s) => s.endpoint.split("/").pop()).sort();

  test("un borrador de agente avisa solo a owner/aprobador con acceso a la marca", async () => {
    await subscribeAll();
    const res = await agentDraft("brand-ndg");
    assert.equal(res.status, 201);
    assert.deepEqual(endpoints(), ["aprob-ndg", "owner"]);
    const { payload } = sent[0];
    assert.equal(payload.body, "ndg studio: 1 borrador espera tu visto bueno.");
    assert.equal(payload.url, "/cola?brand_id=brand-ndg&status=draft");
    const all = JSON.stringify(sent);
    assert.ok(!all.includes("@dominio.com"), "sin correos");
    assert.ok(!all.includes("Borrador de prueba"), "sin el texto del borrador");
  });

  test("otra marca avisa a otras personas", async () => {
    await subscribeAll();
    await agentDraft("brand-finple");
    assert.deepEqual(endpoints(), ["aprob-fin", "owner"]);
  });

  test("quien está desactivado o fuera de la lista no recibe", async () => {
    await subscribeAll();
    await sql`UPDATE users SET disabled_at = now() WHERE id = ${aprobNdg.id}`;
    await agentDraft("brand-ndg");
    await sql`UPDATE users SET disabled_at = NULL WHERE id = ${aprobNdg.id}`;
    assert.deepEqual(endpoints(), ["owner"]);
  });

  test("freno: un aviso por marca cada 30 minutos aunque entren muchos borradores", async () => {
    await subscribeAll();
    for (let i = 0; i < 5; i++) assert.equal((await agentDraft("brand-ndg")).status, 201);
    assert.deepEqual(endpoints(), ["aprob-ndg", "owner"], "solo un aviso por destinatario");
    // Otra marca tiene su propio freno.
    await agentDraft("brand-finple");
    assert.equal(sent.length, 4);

    // Pasados los 30 minutos vuelve a avisar, con el conteo al día.
    const antes = sent.length;
    const base = new Date();
    const dentro = await notifyNewDrafts(sql, "brand-ndg", { send: fakeSender, now: () => new Date(base.getTime() + (PUSH_COOLDOWN_MINUTES - 1) * 60_000) });
    assert.equal(dentro.skipped, "frenado");
    const fuera = await notifyNewDrafts(sql, "brand-ndg", { send: fakeSender, now: () => new Date(base.getTime() + (PUSH_COOLDOWN_MINUTES + 1) * 60_000) });
    assert.equal(fuera.sent, 2);
    assert.equal(sent.length, antes + 2);
    assert.match(sent[sent.length - 1].payload.body, /^ndg studio: \d+ borradores esperan tu visto bueno\.$/);
  });

  test("sin destinatarios no gasta el freno", async () => {
    await agentDraft("brand-ndg");
    assert.equal(Number((await sql`SELECT COUNT(*)::int AS n FROM push_brand_notices`)[0].n), 0);
    await saveSubscription(sql, owner.id, fakeSub("owner"));
    await agentDraft("brand-ndg");
    assert.equal(sent.length, 1);
  });

  test("una suscripción caducada (410 o 404) se borra; las demás siguen", async () => {
    await saveSubscription(sql, owner.id, fakeSub("owner"));
    await saveSubscription(sql, owner.id, fakeSub("vieja-410"));
    await saveSubscription(sql, owner.id, fakeSub("vieja-404"));
    respond = (endpoint) => {
      if (endpoint.endsWith("vieja-410")) throw Object.assign(new Error("gone"), { statusCode: 410 });
      if (endpoint.endsWith("vieja-404")) throw Object.assign(new Error("nf"), { statusCode: 404 });
    };
    await sql`INSERT INTO posts (id, brand_id, kind, text, status) VALUES ('p-410', 'brand-ndg', 'post', 'x', 'draft')`;
    const res = await notifyNewDrafts(sql, "brand-ndg", { send: fakeSender });
    assert.equal(res.removed, 2);
    assert.equal(res.sent, 1);
    const left = await sql`SELECT endpoint FROM push_subscriptions`;
    assert.equal(left.length, 1);
    assert.ok(String(left[0].endpoint).endsWith("owner"));
  });

  test("un error 500 del servicio no borra la suscripción ni tumba el borrador", async () => {
    await saveSubscription(sql, owner.id, fakeSub("owner"));
    respond = () => {
      throw Object.assign(new Error("boom"), { statusCode: 500 });
    };
    const warns: string[] = [];
    const realWarn = console.warn;
    console.warn = (...args: unknown[]) => void warns.push(args.join(" "));
    try {
      const antes = await draftsOf("brand-ndg");
      assert.equal((await agentDraft("brand-ndg")).status, 201);
      assert.equal(await draftsOf("brand-ndg"), antes + 1);
    } finally {
      console.warn = realWarn;
    }
    assert.equal(await subsOf(owner.id), 1);
    assert.ok(warns.every((w) => !w.includes("fcm.googleapis.com") && !w.includes("@")), "el log no lleva endpoint ni correos");
  });

  test("si el envío o la base revientan el borrador se crea igual", async () => {
    await saveSubscription(sql, owner.id, fakeSub("owner"));
    setPushSenderForTests(async () => {
      throw new Error("red caída");
    });
    const realWarn = console.warn;
    console.warn = () => undefined;
    try {
      assert.equal((await agentDraft("brand-ndg")).status, 201);
      const roto = await notifyNewDrafts({ ...sql } as unknown as Sql, "brand-ndg", { send: fakeSender });
      assert.equal(roto.skipped, "error", "una base rota no lanza: devuelve error");
    } finally {
      console.warn = realWarn;
    }
  });

  test("un borrador creado por una persona no dispara aviso", async () => {
    await subscribeAll();
    const res = await createPost(
      call("/api/posts", await as(owner), "POST", { brand_id: "brand-ndg", kind: "post", text: "Mío" })
    );
    assert.equal(res.status, 201);
    assert.equal(sent.length, 0);
  });

  test("el autopiloto del cron avisa al dejar borradores", async () => {
    await subscribeAll();
    process.env.GEMINI_API_KEY = "llave-de-prueba";
    globalThis.fetch = (async () => {
      throw new Error("sin red en pruebas");
    }) as typeof fetch;
    const res = await cronAutopilot(call("/api/cron/autopilot?brand_id=brand-finple", bearer(CRON), "POST"));
    assert.equal(res.status, 201);
    assert.deepEqual(endpoints(), ["aprob-fin", "owner"]);
    assert.match(sent[0].payload.body, /^Finple: \d+ borradores? esperan? tu visto bueno\.$/);
  });
});

describe("sin llaves VAPID", () => {
  test("no se manda nada y crear el borrador funciona", async () => {
    await saveSubscription(sql, owner.id, fakeSub("owner"));
    setEnv(false);
    assert.equal(pushConfig(), null);
    const antes = await draftsOf("brand-ndg");
    const res = await agentDraft("brand-ndg");
    assert.equal(res.status, 201);
    assert.equal(await draftsOf("brand-ndg"), antes + 1);
    assert.equal(sent.length, 0);
    assert.equal((await notifyNewDrafts(sql, "brand-ndg", { send: fakeSender })).skipped, "sin_llaves");
  });

  test("llaves con mal formato cuentan como no configuradas", () => {
    process.env.VAPID_PUBLIC_KEY = "corta";
    assert.equal(pushConfig(), null);
    setEnv();
    process.env.VAPID_SUBJECT = "correo-sin-esquema";
    assert.equal(pushConfig(), null);
  });
});

describe("asistente de configuración", () => {
  test("solo un booleano, nunca las llaves", async () => {
    const on = await getSetupStatus("https://hub.example.com", { skipDatabase: true });
    assert.deepEqual(on.push, { configured: true });
    const json = JSON.stringify(on);
    for (const secret of [vapid.publicKey, vapid.privateKey, "avisos@dominio.com"]) assert.ok(!json.includes(secret));
    setEnv(false);
    assert.deepEqual((await getSetupStatus("https://hub.example.com", { skipDatabase: true })).push, { configured: false });
  });
});
