// Pruebas del login con Google/Apple (OIDC hecho a mano): PKCE, state,
// nonce, cookie del flujo, verificación del id_token con una JWKS local (sin
// red) y el flujo completo de /api/auth/google con la base en pglite.
// Correr con: npm test

import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import {
  SignJWT,
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  importSPKI,
  jwtVerify,
  type JWK,
  type KeyLike,
} from "jose";
import { NextRequest } from "next/server";
import {
  APPLE,
  GOOGLE,
  OIDC_COOKIE,
  OidcError,
  appleClientSecret,
  appleNameFromUserField,
  buildAppleAuthUrl,
  buildGoogleAuthUrl,
  checkCallback,
  createFlow,
  decodeFlow,
  encodeFlow,
  exchangeGoogleCode,
  pkceChallenge,
  setJwksForTests,
  verifyIdToken,
} from "../lib/oidc";
import { SESSION_COOKIE, readSessionToken } from "../lib/session";
import { getSql, resetSqlForTests } from "../lib/db";
import { migrate } from "../scripts/migrate";
import { GET as googleStart } from "../app/api/auth/google/route";
import { GET as googleCallback } from "../app/api/auth/google/callback/route";

const BASE = "https://hub.example.com";
const CLIENT_ID = "cliente-de-prueba.apps.googleusercontent.com";

let privateKey: KeyLike;
let jwks: ReturnType<typeof createLocalJWKSet>;
let otherKey: KeyLike;

function setEnv() {
  process.env.SESSION_SECRET = "sesion-secreta-de-prueba-0123456789abcdef";
  process.env.NEXT_PUBLIC_APP_URL = BASE;
  process.env.GOOGLE_CLIENT_ID = CLIENT_ID;
  process.env.GOOGLE_CLIENT_SECRET = "secreto-google-de-prueba";
  process.env.ALLOWED_EMAILS = "editora@dominio.com, Otra@Dominio.com";
  process.env.OWNER_EMAILS = "ejemplo@dominio.com";
  delete process.env.OWNER_PASSWORD;
}

before(async () => {
  const pair = await generateKeyPair("RS256");
  privateKey = pair.privateKey;
  const jwk: JWK = { ...(await exportJWK(pair.publicKey)), kid: "k1", alg: "RS256", use: "sig" };
  jwks = createLocalJWKSet({ keys: [jwk] });
  otherKey = (await generateKeyPair("RS256")).privateKey;
  setJwksForTests("google", jwks);
  setJwksForTests("apple", jwks);
});

after(() => {
  setJwksForTests("google", null);
  setJwksForTests("apple", null);
});

beforeEach(setEnv);

async function idToken(
  claims: Record<string, unknown>,
  opts: { key?: KeyLike; iss?: string; aud?: string; exp?: number } = {}
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ email_verified: true, ...claims })
    .setProtectedHeader({ alg: "RS256", kid: "k1" })
    .setIssuer(opts.iss ?? "https://accounts.google.com")
    .setAudience(opts.aud ?? CLIENT_ID)
    .setSubject("sub-123")
    .setIssuedAt(now - 10)
    .setExpirationTime(opts.exp ?? now + 600)
    .sign(opts.key ?? privateKey);
}

describe("PKCE y state", () => {
  test("challenge S256 del ejemplo del RFC 7636", async () => {
    assert.equal(
      await pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
      "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
    );
  });

  test("el flujo de Google lleva PKCE; state y nonce son aleatorios y largos", async () => {
    const a = await createFlow("google", "/cola");
    const b = await createFlow("google", "/cola");
    assert.ok(a.flow.verifier && a.flow.verifier.length >= 43);
    assert.equal(a.challenge, await pkceChallenge(a.flow.verifier!));
    assert.ok(a.flow.state.length >= 43 && a.flow.nonce.length >= 43);
    assert.notEqual(a.flow.state, b.flow.state);
    assert.notEqual(a.flow.nonce, b.flow.nonce);
    assert.equal(a.flow.next, "/cola");
  });

  test("next externo o raro se cambia por /", async () => {
    for (const bad of ["https://malo.example", "//malo.example", "/\\malo", "javascript:alert(1)", "/login"]) {
      assert.equal((await createFlow("google", bad)).flow.next, "/", bad);
    }
  });

  test("la cookie del flujo va firmada: alterada o vencida no sirve", async () => {
    const { flow } = await createFlow("google", "/");
    const cookie = await encodeFlow(flow);
    assert.deepEqual(await decodeFlow(cookie), flow);
    const [payload, sig] = cookie.split(".");
    assert.equal(await decodeFlow(`${payload}x.${sig}`), null);
    assert.equal(await decodeFlow(`${payload}.${sig.slice(0, -2)}aa`), null);
    assert.equal(await decodeFlow(cookie, flow.exp + 1), null);
    assert.equal(await decodeFlow(undefined), null);
  });

  test("checkCallback: state distinto, error del proveedor o sin code", async () => {
    const { flow } = await createFlow("google", "/");
    const code = (p: Parameters<typeof checkCallback>[2], f = flow) =>
      checkCallback("google", f, p).then(
        (c) => c,
        (e: OidcError) => e.code
      );
    assert.equal(await code({ state: flow.state, code: "abc" }), "abc");
    assert.equal(await code({ state: "otro", code: "abc" }), "estado_invalido");
    assert.equal(await code({ state: null, code: "abc" }), "estado_invalido");
    assert.equal(await code({ state: flow.state, error: "access_denied" }), "cancelado");
    assert.equal(await code({ state: flow.state }), "sin_codigo");
    assert.equal(await code({ state: flow.state, code: "abc" }, null as never), "estado_invalido");
    const apple = (await createFlow("apple", "/")).flow;
    assert.equal(await code({ state: apple.state, code: "abc" }, apple), "estado_invalido");
  });

  test("URL de Google: code + PKCE S256 + state + nonce", () => {
    const url = new URL(
      buildGoogleAuthUrl({
        clientId: CLIENT_ID,
        redirectUri: `${BASE}/api/auth/google/callback`,
        state: "s",
        nonce: "n",
        codeChallenge: "c",
      })
    );
    assert.equal(url.origin + url.pathname, GOOGLE.authorizeUrl);
    const p = url.searchParams;
    assert.equal(p.get("response_type"), "code");
    assert.equal(p.get("code_challenge_method"), "S256");
    assert.equal(p.get("code_challenge"), "c");
    assert.equal(p.get("state"), "s");
    assert.equal(p.get("nonce"), "n");
    assert.match(p.get("scope") ?? "", /openid/);
    assert.match(p.get("scope") ?? "", /email/);
  });

  test("URL de Apple: form_post con state y nonce", () => {
    const url = new URL(
      buildAppleAuthUrl({ clientId: "com.ejemplo.web", redirectUri: `${BASE}/api/auth/apple/callback`, state: "s", nonce: "n" })
    );
    assert.equal(url.origin + url.pathname, APPLE.authorizeUrl);
    assert.equal(url.searchParams.get("response_mode"), "form_post");
    assert.equal(url.searchParams.get("state"), "s");
    assert.equal(url.searchParams.get("nonce"), "n");
  });
});

describe("verificación del id_token (JWKS local, sin red)", () => {
  const opts = { provider: "google" as const, clientId: CLIENT_ID, nonce: "nonce-1" };

  test("un id_token válido da correo en minúsculas, nombre y foto", async () => {
    const token = await idToken({ nonce: "nonce-1", email: "Editora@Dominio.com", name: "Ana", picture: "https://lh3.example/a.png" });
    const id = await verifyIdToken(token, opts);
    assert.equal(id.email, "editora@dominio.com");
    assert.equal(id.name, "Ana");
    assert.equal(id.avatarUrl, "https://lh3.example/a.png");
  });

  test("se rechazan: otro nonce, otra audiencia, otro emisor, vencido u otra llave", async () => {
    const base = { nonce: "nonce-1", email: "editora@dominio.com" };
    const now = Math.floor(Date.now() / 1000);
    for (const [label, token] of [
      ["nonce", await idToken({ ...base, nonce: "otro" })],
      ["sin nonce", await idToken({ email: "editora@dominio.com" })],
      ["aud", await idToken(base, { aud: "otro-cliente" })],
      ["iss", await idToken(base, { iss: "https://malo.example" })],
      ["exp", await idToken(base, { exp: now - 3600 })],
      ["llave", await idToken(base, { key: otherKey })],
    ] as const) {
      await assert.rejects(verifyIdToken(token, opts), (e: OidcError) => e.code === "token_invalido", label);
    }
    await assert.rejects(verifyIdToken("no.es.jwt", opts), (e: OidcError) => e.code === "token_invalido");
  });

  test("exige correo verificado", async () => {
    const t = await idToken({ nonce: "nonce-1", email: "editora@dominio.com", email_verified: false });
    await assert.rejects(verifyIdToken(t, opts), (e: OidcError) => e.code === "correo_no_verificado");
    const sinCorreo = await idToken({ nonce: "nonce-1" });
    await assert.rejects(verifyIdToken(sinCorreo, opts), (e: OidcError) => e.code === "sin_correo");
  });

  test("Apple: emisor de Apple y email_verified como texto \"true\"", async () => {
    const t = await idToken(
      { nonce: "nonce-1", email: "editora@dominio.com", email_verified: "true" },
      { iss: APPLE.issuer, aud: "com.ejemplo.web" }
    );
    const id = await verifyIdToken(t, { provider: "apple", clientId: "com.ejemplo.web", nonce: "nonce-1" });
    assert.equal(id.email, "editora@dominio.com");
    assert.equal(appleNameFromUserField('{"name":{"firstName":"Ana","lastName":"Pérez"}}'), "Ana Pérez");
    assert.equal(appleNameFromUserField("no es json"), "");
  });

  test("client_secret de Apple: JWT ES256 con kid, iss=team y sub=client", async () => {
    const { privateKey: pk, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const pem = pk.export({ type: "pkcs8", format: "pem" }).toString();
    const secret = await appleClientSecret({ clientId: "com.ejemplo.web", teamId: "TEAM123456", keyId: "KEY1234567", privateKey: pem });
    const pub = await importSPKI(publicKey.export({ type: "spki", format: "pem" }).toString(), "ES256");
    const { payload, protectedHeader } = await jwtVerify(secret, pub, { audience: APPLE.issuer });
    assert.equal(protectedHeader.kid, "KEY1234567");
    assert.equal(payload.iss, "TEAM123456");
    assert.equal(payload.sub, "com.ejemplo.web");
  });

  test("el cambio de code manda code_verifier y devuelve solo el id_token", async () => {
    let sent: URLSearchParams | null = null;
    const fakeFetch = (async (_url: string, init: RequestInit) => {
      sent = new URLSearchParams(String(init.body));
      return Response.json({ id_token: "IDT", access_token: "no-se-guarda" });
    }) as unknown as typeof fetch;
    const token = await exchangeGoogleCode("code-1", "verif-1", { clientId: CLIENT_ID, clientSecret: "s" }, `${BASE}/cb`, fakeFetch);
    assert.equal(token, "IDT");
    assert.equal(sent!.get("code_verifier"), "verif-1");
    assert.equal(sent!.get("grant_type"), "authorization_code");
    const bad = (async () => Response.json({ error: "invalid_grant" }, { status: 400 })) as unknown as typeof fetch;
    await assert.rejects(
      exchangeGoogleCode("x", "y", { clientId: CLIENT_ID, clientSecret: "s" }, `${BASE}/cb`, bad),
      (e: OidcError) => e.code === "proveedor"
    );
  });
});

describe("flujo completo /api/auth/google (pglite, fetch falso)", () => {
  const realFetch = globalThis.fetch;

  before(async () => {
    process.env.DATABASE_URL = "pglite:";
    resetSqlForTests();
    await migrate();
  });

  after(() => {
    globalThis.fetch = realFetch;
    delete process.env.DATABASE_URL;
    resetSqlForTests();
  });

  /** Inicia el flujo y regresa del proveedor con un id_token para ese correo. */
  async function login(email: string, extra: Record<string, unknown> = {}) {
    const start = await googleStart(new NextRequest(`${BASE}/api/auth/google?next=/cola`));
    assert.equal(start.status, 307);
    const auth = new URL(start.headers.get("location")!);
    assert.equal(auth.origin + auth.pathname, GOOGLE.authorizeUrl);
    const flowCookie = start.cookies.get(OIDC_COOKIE)!;
    assert.equal(flowCookie.httpOnly, true);
    assert.equal(flowCookie.sameSite, "lax");
    assert.equal(flowCookie.path, "/api/auth");
    const nonce = auth.searchParams.get("nonce")!;
    const state = auth.searchParams.get("state")!;
    const token = await idToken({ nonce, email, name: "Persona", ...extra });
    globalThis.fetch = (async () => Response.json({ id_token: token })) as unknown as typeof fetch;
    return googleCallback(
      new NextRequest(`${BASE}/api/auth/google/callback?state=${state}&code=code-1`, {
        headers: { cookie: `${OIDC_COOKIE}=${flowCookie.value}` },
      })
    );
  }

  test("correo de la lista: entra como editor y vuelve a /cola con sesión", async () => {
    const res = await login("editora@dominio.com");
    assert.equal(res.status, 303);
    assert.equal(new URL(res.headers.get("location")!).pathname, "/cola");
    const session = res.cookies.get(SESSION_COOKIE)!;
    assert.equal(session.httpOnly, true);
    const claims = await readSessionToken(session.value);
    assert.equal(claims?.role, "editor");
    const [row] = await getSql()!`SELECT role, name FROM users WHERE email = ${"editora@dominio.com"}`;
    assert.equal(row.role, "editor");
    assert.equal(row.name, "Persona");
  });

  test("correo de OWNER_EMAILS: entra como owner", async () => {
    const res = await login("ejemplo@dominio.com");
    assert.equal(res.status, 303);
    assert.equal((await readSessionToken(res.cookies.get(SESSION_COOKIE)!.value))?.role, "owner");
  });

  test("correo fuera de la lista: no entra y no se crea usuario", async () => {
    const res = await login("intrusa@dominio.com");
    assert.equal(res.status, 303);
    assert.match(res.headers.get("location") ?? "", /\/login\?error=sin_acceso$/);
    assert.equal(res.cookies.get(SESSION_COOKIE), undefined);
    const rows = await getSql()!`SELECT id FROM users WHERE email = ${"intrusa@dominio.com"}`;
    assert.equal(rows.length, 0);
  });

  test("correo sin verificar: no entra", async () => {
    const res = await login("otra@dominio.com", { email_verified: false });
    assert.match(res.headers.get("location") ?? "", /error=correo_no_verificado/);
    assert.equal(res.cookies.get(SESSION_COOKIE), undefined);
  });

  test("regreso sin la cookie del flujo (o con otro state): no entra", async () => {
    const res = await googleCallback(new NextRequest(`${BASE}/api/auth/google/callback?state=x&code=y`));
    assert.match(res.headers.get("location") ?? "", /error=estado_invalido/);
    assert.equal(res.cookies.get(SESSION_COOKIE), undefined);
  });

  test("sin GOOGLE_CLIENT_ID el botón no arranca el flujo", async () => {
    delete process.env.GOOGLE_CLIENT_ID;
    const res = await googleStart(new NextRequest(`${BASE}/api/auth/google`));
    assert.match(res.headers.get("location") ?? "", /error=google_no_configurado/);
  });
});
