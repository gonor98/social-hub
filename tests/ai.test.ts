// Cadena de proveedores gratis (lib/ai/providers.ts) con fetch simulado,
// armado de prompts y lectura de respuestas (lib/ai/prompts.ts) y plantillas
// sin llave (lib/ai/templates.ts). Ninguna prueba sale a internet.
// Correr con: npm test

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  aiStatus,
  configuredProviders,
  DEFAULT_MODELS,
  generateText,
  generateTextWithAttempts,
  redact,
  type AiAttempt,
} from "../lib/ai/providers";
import {
  buildPlanPrompt,
  buildTriagePrompt,
  extractJson,
  parsePlanResponse,
  parseRecycleResponse,
  parseReportResponse,
  parseTriageResponse,
} from "../lib/ai/prompts";
import { stableHash, templateRecycle, templateTriage, templateVariant } from "../lib/ai/templates";
import { defaultProfile, normalizeProfile } from "../lib/brand-profile";
import { checkGuardrails } from "../lib/guardrails";

const KEYS = { GEMINI_API_KEY: "gem-secreta-123456", GROQ_API_KEY: "groq-secreta-123456", OPENROUTER_API_KEY: "or-secreta-123456" };
const PROMPT = { system: "Eres útil.", user: "Escribe hola.", maxTokens: 200 };

type Call = { url: string; headers: Record<string, string>; body: Record<string, unknown> };

function fakeFetch(responses: ((call: Call) => Response | Promise<Response>)[]) {
  const calls: Call[] = [];
  const impl = (async (url: string, init: RequestInit) => {
    const call = { url: String(url), headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) };
    calls.push(call);
    const next = responses[calls.length - 1];
    if (!next) throw new Error("llamada inesperada");
    return next(call);
  }) as unknown as typeof fetch;
  return { impl, calls };
}

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
const geminiOk = (text: string) => json({ candidates: [{ content: { parts: [{ text }] } }] });
const openAiOk = (text: string) => json({ choices: [{ message: { content: text } }] });

const profile = normalizeProfile(
  { voice: "Cercana", pillars: ["SEO local"], banned_words: ["gratis"], required_data: ["33 1801 3015"] },
  defaultProfile("b")
);

describe("cadena de proveedores", () => {
  test("sin llaves: no hay proveedores y generateText da null (se usan plantillas)", async () => {
    assert.deepEqual(configuredProviders({ env: {} }), []);
    assert.equal(await generateText(PROMPT, { env: {} }), null);
    assert.deepEqual(aiStatus({ env: {} }), { providers: [], fallback: "plantillas" });
  });

  test("orden Gemini → Groq → OpenRouter con modelos gratis por defecto", () => {
    const ps = configuredProviders({ env: KEYS });
    assert.deepEqual(ps.map((p) => [p.id, p.model]), [
      ["gemini", DEFAULT_MODELS.gemini],
      ["groq", DEFAULT_MODELS.groq],
      ["openrouter", DEFAULT_MODELS.openrouter],
    ]);
    assert.ok(DEFAULT_MODELS.openrouter.endsWith(":free"));
    assert.match(DEFAULT_MODELS.gemini, /flash-lite/);
    assert.ok(!JSON.stringify(aiStatus({ env: KEYS })).includes("secreta"), "el estado no trae llaves");
  });

  test("429 en Gemini → pasa a Groq; la llave de Gemini va en header, no en la URL", async () => {
    const { impl, calls } = fakeFetch([() => json({ error: "quota" }, 429), () => openAiOk("hola desde groq")]);
    const attempts: AiAttempt[] = [];
    const r = await generateTextWithAttempts(PROMPT, attempts, { env: KEYS, fetchImpl: impl });
    assert.equal(r?.provider, "groq");
    assert.equal(r?.text, "hola desde groq");
    assert.deepEqual(attempts.map((a) => [a.provider, a.ok, a.status]), [["gemini", false, 429], ["groq", true, undefined]]);
    assert.ok(!calls[0].url.includes(KEYS.GEMINI_API_KEY));
    assert.equal(calls[0].headers["x-goog-api-key"], KEYS.GEMINI_API_KEY);
    assert.equal(calls[1].headers.Authorization, `Bearer ${KEYS.GROQ_API_KEY}`);
    assert.equal(calls[1].body.model, DEFAULT_MODELS.groq);
  });

  test("5xx y respuesta vacía también saltan; si todos fallan, null con los intentos", async () => {
    const { impl } = fakeFetch([() => json({}, 503), () => openAiOk(""), () => json({ error: "x" }, 500)]);
    const attempts: AiAttempt[] = [];
    const r = await generateTextWithAttempts(PROMPT, attempts, { env: KEYS, fetchImpl: impl });
    assert.equal(r, null);
    assert.deepEqual(attempts.map((a) => a.provider), ["gemini", "groq", "openrouter"]);
    assert.ok(attempts.every((a) => !a.ok));
  });

  test("timeout: aborta y pasa al siguiente", async () => {
    const hang = (call: Call) =>
      new Promise<Response>((_, reject) => {
        void call;
        setTimeout(() => reject(Object.assign(new Error("abort"), { name: "AbortError" })), 50);
      });
    const { impl } = fakeFetch([hang, () => openAiOk("ok")]);
    const attempts: AiAttempt[] = [];
    const r = await generateTextWithAttempts(PROMPT, attempts, { env: KEYS, fetchImpl: impl, timeoutMs: 10 });
    assert.equal(r?.provider, "groq");
    assert.match(attempts[0].reason ?? "", /sin respuesta|abort/i);
  });

  test("OpenRouter solo con modelos :free; Groq se salta si el pedido no cabe en ~8K tokens", async () => {
    const env = { OPENROUTER_API_KEY: "or-123456789", OPENROUTER_MODEL: "openai/gpt-5" };
    const attempts: AiAttempt[] = [];
    const { impl, calls } = fakeFetch([]);
    assert.equal(await generateTextWithAttempts(PROMPT, attempts, { env, fetchImpl: impl }), null);
    assert.equal(calls.length, 0, "no se llama a un modelo de pago");
    assert.match(attempts[0].reason ?? "", /:free/);

    const big = { system: "x", user: "palabra ".repeat(20000), maxTokens: 1000 };
    const g = fakeFetch([]);
    const att2: AiAttempt[] = [];
    assert.equal(await generateTextWithAttempts(big, att2, { env: { GROQ_API_KEY: "groq-123456" }, fetchImpl: g.impl }), null);
    assert.equal(g.calls.length, 0);
    assert.match(att2[0].reason ?? "", /8K/);
  });

  test("los errores nunca llevan la llave", async () => {
    const { impl } = fakeFetch([() => new Response(`bad key ${KEYS.GEMINI_API_KEY}`, { status: 401 }), () => json({}, 500), () => json({}, 500)]);
    const attempts: AiAttempt[] = [];
    await generateTextWithAttempts(PROMPT, attempts, { env: KEYS, fetchImpl: impl });
    assert.ok(!JSON.stringify(attempts).includes(KEYS.GEMINI_API_KEY));
    assert.equal(redact(`x ${KEYS.GROQ_API_KEY} y`, { env: KEYS }), "x [llave oculta] y");
  });
});

describe("prompts y respuestas", () => {
  test("el prompt del plan lleva voz, prohibidas, dato obligatorio y cada pieza", () => {
    const p = buildPlanPrompt({
      brandName: "ndg studio",
      profile,
      learnings: [{ title: "Carruseles", body: "Los carruseles con casos reales funcionan." }],
      topPosts: [{ text: "Caso: +40% de llamadas", platform: "instagram", relative: 2.1 }],
      slots: [{ slot: 1, platform: "instagram", when: "miércoles 9 dic, 11:00", pillar: "SEO local", special: null, cta: "Escríbenos" }],
    });
    for (const s of ["ndg studio", "Cercana", "gratis", "33 1801 3015", "SEO local", "Carruseles", "+40%", '"slot"']) {
      assert.ok(p.user.includes(s) || p.system.includes(s), `falta ${s}`);
    }
    assert.equal(p.json, true);
  });

  test("lee JSON aunque venga con ``` o texto alrededor; descarta lo inválido", () => {
    const raw = 'Aquí va:\n```json\n{"items":[{"slot":1,"texto":"Hola","hashtags":["#SEO","no válido"],"cta":"Ven"},{"slot":9,"texto":"fuera"},{"slot":2}]}\n```';
    const m = parsePlanResponse(raw, 2);
    assert.equal(m.size, 1);
    assert.deepEqual(m.get(1)?.hashtags, ["#SEO"]);
    assert.equal(m.get(1)?.cta, "Ven");
    assert.equal(extractJson("nada"), null);
    assert.equal(parsePlanResponse("no es json", 3).size, 0);
  });

  test("triage: valida categoría/prioridad/sentimiento y spam sin respuesta", () => {
    const prompt = buildTriagePrompt("ndg", profile, [{ id: "t1", platform: "instagram", contact: "Ana", messages: [{ incoming: true, body: "¿precio?" }] }]);
    assert.ok(prompt.user.includes("t1"));
    const m = parseTriageResponse(
      JSON.stringify({ items: [
        { id: "t1", categoria: "Venta", prioridad: "alta", sentimiento: "neutral", respuesta: "Hola Ana" },
        { id: "t2", categoria: "spam", prioridad: "baja", sentimiento: "neutral", respuesta: "compra seguidores" },
        { id: "t3", categoria: "rara", prioridad: "alta", sentimiento: "neutral" },
        { id: "otro", categoria: "venta", prioridad: "alta", sentimiento: "neutral" },
      ] }),
      ["t1", "t2", "t3"]
    );
    assert.equal(m.get("t1")?.category, "venta");
    assert.equal(m.get("t2")?.reply, "");
    assert.equal(m.has("t3"), false);
    assert.equal(m.has("otro"), false);
  });

  test("reporte y reciclaje", () => {
    assert.deepEqual(parseReportResponse('{"resumen":"Bien.","siguiente_semana":["Publica 3 reels"]}'), { summary: "Bien.", actions: ["Publica 3 reels"] });
    assert.equal(parseReportResponse("[]"), null);
    assert.equal(parseRecycleResponse('{"texto":"Nueva versión","hashtags":["#a"],"cta":"Ven"}')?.text, "Nueva versión");
  });
});

describe("plantillas (sin llave)", () => {
  test("variante estable, con marcador que bloquea la aprobación hasta completarla", () => {
    const s = { slot: 1, platform: "instagram" as const, date: "2026-12-09", pillar: "SEO local", cta: "Escríbenos" };
    const a = templateVariant("ndg studio", profile, s);
    assert.deepEqual(a, templateVariant("ndg studio", profile, s), "misma entrada, mismo resultado");
    assert.ok(a.text.length > 40);
    assert.equal(checkGuardrails(profile, { text: `${a.text} 33 1801 3015` }).blocking, true);
    assert.equal(stableHash("abc"), stableHash("abc"));
  });

  test("triage por palabras clave con el teléfono de la marca", () => {
    const venta = templateTriage("ndg", profile, { contact: "Ana López", messages: [{ incoming: true, body: "¿Cuánto cuesta el paquete?" }] });
    assert.deepEqual([venta.category, venta.priority], ["venta", "alta"]);
    assert.ok(venta.reply.startsWith("Hola Ana"));
    assert.ok(venta.reply.includes("33 1801 3015"));
    const spam = templateTriage("ndg", profile, { contact: "x", messages: [{ incoming: true, body: "Seguidores gratis aquí" }] });
    assert.deepEqual([spam.category, spam.reply], ["spam", ""]);
    const queja = templateTriage("ndg", profile, { contact: "y", messages: [{ incoming: true, body: "Pésimo, es un fraude" }] });
    assert.deepEqual([queja.category, queja.sentiment], ["queja", "negativo"]);
  });

  test("reciclaje sin modelo conserva el núcleo con gancho nuevo", () => {
    const r = templateRecycle(profile, "facebook", "Cómo elegir hosting.\nTres claves.\n#hosting");
    assert.ok(r.text.startsWith("Lo volvemos a contar"));
    assert.ok(r.text.includes("Tres claves"));
    assert.ok(!r.text.includes("#hosting"));
  });
});
