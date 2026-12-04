// Pruebas del asistente de configuración: GET /api/setup/status solo responde
// a la sesión del dueño y solo devuelve booleanos y URLs públicas (nunca
// valores de variables). Correr con: npm test

import { beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { SESSION_COOKIE, createSessionToken } from "../lib/auth";
import { resetSqlForTests } from "../lib/db";
import { getSetupStatus } from "../lib/setup-status";
import { GET as statusRoute } from "../app/api/setup/status/route";

const SECRETS = {
  OWNER_PASSWORD: "una-frase-larga-de-prueba-secreta",
  SESSION_SECRET: "sesion-secreta-de-prueba-0123456789abcdef",
  MCP_TOKEN: "token-de-agente-de-prueba-0123456789abcdef",
  CRON_SECRET: "token-de-cron-de-prueba-0123456789abcdef",
  ENCRYPTION_KEY: "8f3a1c2b4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f8",
  META_APP_ID: "meta-app-id-secreto-123",
  META_APP_SECRET: "meta-app-secret-secreto-456",
  TIKTOK_CLIENT_KEY: "tiktok-key-secreto-789",
};

beforeEach(() => {
  Object.assign(process.env, SECRETS);
  process.env.NEXT_PUBLIC_APP_URL = "https://hub.ejemplo.test/";
  delete process.env.TIKTOK_CLIENT_SECRET;
  delete process.env.X_PAID_API_OK;
  delete process.env.DATABASE_URL;
  resetSqlForTests();
});

/** Recorre el JSON y devuelve cada valor hoja. */
function leaves(value: unknown, out: unknown[] = []): unknown[] {
  if (value && typeof value === "object") for (const v of Object.values(value)) leaves(v, out);
  else out.push(value);
  return out;
}

describe("getSetupStatus", () => {
  test("solo booleanos, null y URLs públicas; ningún secreto", async () => {
    const status = await getSetupStatus("https://hub.ejemplo.test");
    const json = JSON.stringify(status);
    for (const secret of Object.values(SECRETS)) {
      assert.ok(!json.includes(secret), "se filtró un valor secreto");
    }
    for (const leaf of leaves(status)) {
      const ok =
        typeof leaf === "boolean" || leaf === null || (typeof leaf === "string" && /^https?:\/\//.test(leaf));
      assert.ok(ok, `valor no permitido en el estado: ${String(leaf)}`);
    }
  });

  test("callbacks exactos con NEXT_PUBLIC_APP_URL y MCP remoto", async () => {
    const status = await getSetupStatus("https://hub.ejemplo.test");
    assert.equal(status.urls.app, "https://hub.ejemplo.test");
    assert.equal(status.urls.mcp, "https://hub.ejemplo.test/api/mcp");
    assert.equal(status.networks.instagram.callbackUrl, "https://hub.ejemplo.test/api/oauth/instagram/callback");
    assert.equal(status.networks.facebook.callbackUrl, "https://hub.ejemplo.test/api/oauth/facebook/callback");
    assert.equal(status.networks.tiktok.callbackUrl, "https://hub.ejemplo.test/api/oauth/tiktok/callback");
  });

  test("estado de redes, secretos, base y login", async () => {
    const status = await getSetupStatus("https://hub.ejemplo.test");
    assert.equal(status.networks.instagram.ready, true);
    assert.equal(status.networks.tiktok.configured, false); // falta el secreto
    assert.equal(status.networks.x.ready, false); // apagada por costo
    assert.equal(status.secrets.encryptionKey, true);
    assert.equal(status.secrets.cronDistinct, true);
    assert.equal(status.database.configured, false);
    assert.equal(status.login.password, true);
    assert.equal(status.login.google, null); // sin variables: la fila no aparece
  });

  test("clave de cifrado de ejemplo y cron igual al token se marcan", async () => {
    process.env.ENCRYPTION_KEY = "0".repeat(64);
    process.env.CRON_SECRET = SECRETS.MCP_TOKEN;
    const status = await getSetupStatus();
    assert.equal(status.secrets.encryptionKey, false);
    assert.equal(status.secrets.cronDistinct, false);
  });

  test("con base pglite aplica el chequeo del esquema", async () => {
    process.env.DATABASE_URL = "pglite:";
    resetSqlForTests();
    const status = await getSetupStatus();
    assert.equal(status.database.configured, true);
    assert.equal(status.database.reachable, true);
    assert.equal(status.database.schemaApplied, false); // base vacía
  });
});

describe("GET /api/setup/status", () => {
  test("sin sesión: 401", async () => {
    const res = await statusRoute(new Request("https://hub.ejemplo.test/api/setup/status"));
    assert.equal(res.status, 401);
  });

  test("con token de agente: 403", async () => {
    const res = await statusRoute(
      new Request("https://hub.ejemplo.test/api/setup/status", {
        headers: { Authorization: `Bearer ${SECRETS.MCP_TOKEN}` },
      })
    );
    assert.equal(res.status, 403);
  });

  test("con la sesión del dueño: 200 y sin secretos", async () => {
    const cookie = `${SESSION_COOKIE}=${await createSessionToken()}`;
    const res = await statusRoute(
      new Request("https://hub.ejemplo.test/api/setup/status?parte=redes", { headers: { cookie } })
    );
    assert.equal(res.status, 200);
    const text = await res.text();
    for (const secret of Object.values(SECRETS)) assert.ok(!text.includes(secret));
    const json = JSON.parse(text) as { networks: Record<string, { ready: boolean }> };
    assert.equal(json.networks.facebook.ready, true);
  });
});
