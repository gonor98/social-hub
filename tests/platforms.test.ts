// Pruebas de reglas por plataforma (sin red: fetch se reemplaza por un doble).
// - X: apagado por costo salvo X_PAID_API_OK=true.
// - YouTube: se sube en privado por defecto.
// - TikTok: sube como borrador al inbox (UPLOAD), no Direct Post.

import { afterEach, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { xProvider } from "../lib/connectors/x";
import { youtubePrivacyStatus } from "../lib/connectors/youtube";
import { tiktokProvider } from "../lib/connectors/tiktok";

const realFetch = globalThis.fetch;
const realSetTimeout = globalThis.setTimeout;

beforeEach(() => {
  delete process.env.X_PAID_API_OK;
  delete process.env.YOUTUBE_PRIVACY_STATUS;
  process.env.X_CLIENT_ID = "x-client";
  process.env.X_CLIENT_SECRET = "x-secret";
});

afterEach(() => {
  globalThis.fetch = realFetch;
  globalThis.setTimeout = realSetTimeout;
});

describe("X (API de pago)", () => {
  test("sin X_PAID_API_OK no se conecta ni publica, y no llama a la API", async () => {
    let called = false;
    globalThis.fetch = (async () => {
      called = true;
      return new Response("{}");
    }) as typeof fetch;
    assert.throws(() => xProvider.authorizeUrl("state", "https://hub/cb"), /X está apagado/);
    await assert.rejects(
      xProvider.publish({ text: "hola", kind: "post", media: [], accessToken: "t", accountExternalId: "1" }),
      /X está apagado/
    );
    assert.equal(called, false);
  });

  test("con X_PAID_API_OK=true se puede generar la URL (decisión del dueño)", () => {
    process.env.X_PAID_API_OK = "true";
    const { url, codeVerifier } = xProvider.authorizeUrl("state", "https://hub/cb");
    assert.match(url, /code_challenge_method=S256/);
    assert.ok(codeVerifier && codeVerifier.length >= 43);
  });
});

describe("YouTube", () => {
  test("privado por defecto; solo valores válidos", () => {
    assert.equal(youtubePrivacyStatus(), "private");
    process.env.YOUTUBE_PRIVACY_STATUS = "unlisted";
    assert.equal(youtubePrivacyStatus(), "unlisted");
    process.env.YOUTUBE_PRIVACY_STATUS = "cualquiercosa";
    assert.equal(youtubePrivacyStatus(), "private");
  });
});

describe("TikTok", () => {
  test("usa el endpoint de inbox (UPLOAD) y devuelve pasos manuales", async () => {
    const urls: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      urls.push(url);
      if (url.includes("/inbox/video/init/")) {
        return Response.json({ data: { publish_id: "pub-123" } });
      }
      return Response.json({ data: { status: "SEND_TO_USER_INBOX" } });
    }) as typeof fetch;
    // Sin esperas reales en la prueba.
    globalThis.setTimeout = ((fn: () => void) => {
      fn();
      return 0 as unknown as ReturnType<typeof setTimeout>;
    }) as unknown as typeof setTimeout;

    const result = await tiktokProvider.publish({
      text: "Mi video",
      kind: "short",
      media: [{ url: "https://cdn.example.com/v.mp4", type: "video" }],
      accessToken: "tok",
      accountExternalId: "open-id",
    });
    assert.equal(result.manual, true);
    assert.match(result.manualSteps?.join(" ") ?? "", /pub-123/);
    assert.ok(urls[0].endsWith("/v2/post/publish/inbox/video/init/"));
    assert.ok(!urls.some((u) => u.endsWith("/post/publish/video/init/")));
  });
});
