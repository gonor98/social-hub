// Pruebas del enlace por correo: solo se guarda el hash, vence en 15 min,
// sirve una vez, y la respuesta es la misma esté o no el correo en la lista.
// Base en pglite (en proceso). Correr con: npm test

import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { NextRequest } from "next/server";
import { getSql, resetSqlForTests, type Sql } from "../lib/db";
import {
  MAGIC_LINK_SENT_MESSAGE,
  MAGIC_LINK_TTL_MS,
  consumeMagicLink,
  hashLoginToken,
  magicLinkUrl,
  newLoginToken,
  requestMagicLink,
} from "../lib/magic-link";
import { createRateLimiter } from "../lib/rate-limit";
import { SESSION_COOKIE, readSessionToken } from "../lib/session";
import { migrate } from "../scripts/migrate";
import { POST as verifyRoute } from "../app/api/auth/email/verify/route";

const BASE = "https://hub.example.com";
let sql: Sql;

function limits() {
  return {
    byAddress: createRateLimiter({ limit: 5, windowMs: 60_000 }),
    byIp: createRateLimiter({ limit: 20, windowMs: 60_000 }),
  };
}

/** Pide un enlace y regresa la respuesta y los enlaces "enviados". */
async function ask(email: string, opts: { now?: Date; lim?: ReturnType<typeof limits> } = {}) {
  const sent: { to: string; link: string }[] = [];
  const res = await requestMagicLink(
    { email, ip: "203.0.113.7" },
    {
      sql,
      baseUrl: BASE,
      send: async (to, link) => {
        sent.push({ to, link });
      },
      now: opts.now,
      limits: opts.lim ?? limits(),
      minDurationMs: 0,
    }
  );
  return { res, sent };
}

function tokenFrom(link: string): string {
  return decodeURIComponent(new URL(link).hash.replace(/^#token=/, ""));
}

before(async () => {
  process.env.SESSION_SECRET = "sesion-secreta-de-prueba-0123456789abcdef";
  process.env.DATABASE_URL = "pglite:";
  resetSqlForTests();
  await migrate();
  sql = getSql()!;
});

after(() => {
  delete process.env.DATABASE_URL;
  resetSqlForTests();
});

beforeEach(async () => {
  process.env.ALLOWED_EMAILS = "editora@dominio.com";
  process.env.OWNER_EMAILS = "ejemplo@dominio.com";
  await sql`DELETE FROM login_tokens`;
});

describe("enlace mágico", () => {
  test("token de 32 bytes; en la base solo queda su hash SHA-256", async () => {
    const t = newLoginToken();
    assert.match(t, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(hashLoginToken(t), createHash("sha256").update(t).digest("hex"));
    assert.equal(magicLinkUrl(`${BASE}/`, t), `${BASE}/login/correo#token=${t}`);

    const { res, sent } = await ask("Editora@Dominio.com");
    assert.equal(res.status, 200);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, "editora@dominio.com");
    const token = tokenFrom(sent[0].link);
    const rows = await sql`SELECT token_hash, email, expires_at, used_at FROM login_tokens`;
    assert.equal(rows.length, 1);
    assert.equal(rows[0].token_hash, hashLoginToken(token));
    assert.notEqual(rows[0].token_hash, token);
    assert.equal(rows[0].used_at, null);
    // Ninguna columna guarda el token en claro.
    assert.ok(!JSON.stringify(rows).includes(token));
  });

  test("misma respuesta para correos fuera de la lista (y no se manda nada)", async () => {
    const inList = await ask("editora@dominio.com");
    const outside = await ask("intrusa@dominio.com");
    assert.equal(outside.res.status, inList.res.status);
    assert.deepEqual(outside.res.body, inList.res.body);
    assert.equal(outside.res.body.message, MAGIC_LINK_SENT_MESSAGE);
    assert.equal(outside.sent.length, 0);
    const rows = await sql`SELECT token_hash FROM login_tokens WHERE email = ${"intrusa@dominio.com"}`;
    assert.equal(rows.length, 0);
  });

  test("correo mal escrito: 400", async () => {
    const { res, sent } = await ask("no-es-correo");
    assert.equal(res.status, 400);
    assert.equal(sent.length, 0);
  });

  test("sirve una sola vez y deja entrar como el rol que corresponde", async () => {
    const { sent } = await ask("editora@dominio.com");
    const token = tokenFrom(sent[0].link);
    const user = await consumeMagicLink(token, { sql });
    assert.equal(user?.email, "editora@dominio.com");
    assert.equal(user?.role, "editor");
    assert.equal(await consumeMagicLink(token, { sql }), null);
  });

  test("vence a los 15 minutos", async () => {
    const t0 = new Date("2026-12-04T10:00:00Z");
    const { sent } = await ask("editora@dominio.com", { now: t0 });
    const token = tokenFrom(sent[0].link);
    const late = new Date(t0.getTime() + MAGIC_LINK_TTL_MS + 1000);
    assert.equal(await consumeMagicLink(token, { sql, now: late }), null);
  });

  test("usar un enlace anula los demás pendientes de ese correo", async () => {
    const a = tokenFrom((await ask("editora@dominio.com")).sent[0].link);
    const b = tokenFrom((await ask("editora@dominio.com")).sent[0].link);
    assert.ok(await consumeMagicLink(b, { sql }));
    assert.equal(await consumeMagicLink(a, { sql }), null);
  });

  test("tokens raros o inventados no entran", async () => {
    for (const bad of ["", "abc", "x".repeat(43), null, 123, "../../etc"]) {
      assert.equal(await consumeMagicLink(bad, { sql }), null, String(bad));
    }
  });

  test("si sacan el correo de la lista, su enlace pendiente ya no sirve", async () => {
    const { sent } = await ask("editora@dominio.com");
    process.env.ALLOWED_EMAILS = "";
    assert.equal(await consumeMagicLink(tokenFrom(sent[0].link), { sql }), null);
  });

  test("a quien le quitaron el acceso no le llega enlace", async () => {
    await consumeMagicLink(tokenFrom((await ask("editora@dominio.com")).sent[0].link), { sql });
    await sql`UPDATE users SET disabled_at = now() WHERE email = ${"editora@dominio.com"}`;
    const { res, sent } = await ask("editora@dominio.com");
    assert.equal(res.body.message, MAGIC_LINK_SENT_MESSAGE);
    assert.equal(sent.length, 0);
    await sql`UPDATE users SET disabled_at = NULL WHERE email = ${"editora@dominio.com"}`;
  });

  test("límite de intentos por correo (cuenta también los de fuera de la lista)", async () => {
    const lim = limits();
    for (let i = 0; i < 5; i++) assert.equal((await ask("intrusa@dominio.com", { lim })).res.status, 200);
    assert.equal((await ask("intrusa@dominio.com", { lim })).res.status, 429);
  });

  test("POST /api/auth/email/verify deja la cookie de sesión (httpOnly) y respeta next interno", async () => {
    const { sent } = await ask("ejemplo@dominio.com");
    const token = tokenFrom(sent[0].link);
    const call = (body: unknown) =>
      verifyRoute(
        new NextRequest(`${BASE}/api/auth/email/verify`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.9" },
          body: JSON.stringify(body),
        })
      );
    const res = await call({ token, next: "https://malo.example" });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true, next: "/" });
    const cookie = res.cookies.get(SESSION_COOKIE)!;
    assert.equal(cookie.httpOnly, true);
    assert.equal(cookie.sameSite, "lax");
    assert.equal((await readSessionToken(cookie.value))?.role, "owner");
    const again = await call({ token });
    assert.equal(again.status, 400);
    assert.equal(again.cookies.get(SESSION_COOKIE), undefined);
  });
});
