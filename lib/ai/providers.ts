// Cadena de proveedores de IA GRATIS, solo del lado del servidor.
//
// Orden: Gemini (GEMINI_API_KEY) → Groq (GROQ_API_KEY) → OpenRouter
// (OPENROUTER_API_KEY, solo modelos ":free"). Si uno responde 429, 5xx, se
// tarda más de AI_TIMEOUT_MS o devuelve algo vacío, pasa al siguiente. Si no
// hay ninguna llave o todos fallan, devuelve null y quien llama usa las
// plantillas deterministas (lib/ai/templates.ts): siempre hay borrador útil.
//
// Reglas: $0 (solo planes gratis), llamadas con fetch y timeout, y las llaves
// nunca se imprimen ni se devuelven: los errores se limpian con redact().
// La IA solo REDACTA: quien llama guarda todo como borrador (approved=false).

export type ProviderId = "gemini" | "groq" | "openrouter";

export interface AiPrompt {
  system: string;
  user: string;
  /** Pide JSON al modelo (el texto se parsea igual con tolerancia). */
  json?: boolean;
  maxTokens?: number;
  temperature?: number;
}

export interface AiAttempt {
  provider: ProviderId;
  model: string;
  ok: boolean;
  status?: number;
  reason?: string;
  ms: number;
}

export interface AiResult {
  text: string;
  provider: ProviderId;
  model: string;
  attempts: AiAttempt[];
}

export interface AiOptions {
  fetchImpl?: typeof fetch;
  env?: Record<string, string | undefined>;
  timeoutMs?: number;
}

interface ProviderConfig {
  id: ProviderId;
  model: string;
  key: string;
  /** Por qué se salta sin llamarlo (p. ej. modelo de pago). */
  skip?: string;
}

export const DEFAULT_MODELS: Record<ProviderId, string> = {
  // 2.5 quedó limitado a proyectos que ya lo usaban; 3.1 Flash-Lite es gratis.
  gemini: "gemini-3.1-flash-lite",
  groq: "llama-3.3-70b-versatile",
  openrouter: "meta-llama/llama-3.3-70b-instruct:free",
};

/** Groq gratis da ~8K tokens por minuto: no mandamos más de esto por llamada. */
export const GROQ_TOKEN_BUDGET = 6000;

function envOf(opts?: AiOptions): Record<string, string | undefined> {
  return opts?.env ?? process.env;
}

function clean(v: string | undefined): string {
  return (v ?? "").trim();
}

/** Proveedores configurados, en orden. Nunca expone las llaves. */
export function configuredProviders(opts?: AiOptions): ProviderConfig[] {
  const env = envOf(opts);
  const out: ProviderConfig[] = [];
  const gemini = clean(env.GEMINI_API_KEY);
  if (gemini) out.push({ id: "gemini", key: gemini, model: clean(env.GEMINI_MODEL) || DEFAULT_MODELS.gemini });
  const groq = clean(env.GROQ_API_KEY);
  if (groq) out.push({ id: "groq", key: groq, model: clean(env.GROQ_MODEL) || DEFAULT_MODELS.groq });
  const openrouter = clean(env.OPENROUTER_API_KEY);
  if (openrouter) {
    const model = clean(env.OPENROUTER_MODEL) || DEFAULT_MODELS.openrouter;
    out.push({
      id: "openrouter",
      key: openrouter,
      model,
      skip: model.endsWith(":free") ? undefined : `OPENROUTER_MODEL "${model}" no es ":free"; la regla es $0.`,
    });
  }
  return out;
}

/** Resumen sin secretos para mostrar en la UI. */
export function aiStatus(opts?: AiOptions): { providers: { id: ProviderId; model: string; usable: boolean; note?: string }[]; fallback: "plantillas" } {
  return {
    providers: configuredProviders(opts).map((p) => ({ id: p.id, model: p.model, usable: !p.skip, note: p.skip })),
    fallback: "plantillas",
  };
}

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3.5);
}

/** Quita de un texto cualquier llave configurada. */
export function redact(text: string, opts?: AiOptions): string {
  let out = text;
  for (const p of configuredProviders(opts)) {
    if (p.key.length >= 6) out = out.split(p.key).join("[llave oculta]");
  }
  return out.replace(/(key|token|bearer)[=:\s]+[A-Za-z0-9_\-.]{12,}/gi, "$1=[oculto]").slice(0, 300);
}

class ProviderError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

async function postJson(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  opts: AiOptions | undefined
): Promise<unknown> {
  const fetchImpl = opts?.fetchImpl ?? fetch;
  const timeoutMs = opts?.timeoutMs ?? (Number(envOf(opts).AI_TIMEOUT_MS) || 20_000);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: controller.signal,
      cache: "no-store",
    });
    const raw = await res.text();
    if (!res.ok) {
      throw new ProviderError(`HTTP ${res.status}: ${raw.slice(0, 200)}`, res.status);
    }
    try {
      return JSON.parse(raw);
    } catch {
      throw new ProviderError("respuesta no es JSON");
    }
  } catch (e) {
    if (e instanceof ProviderError) throw e;
    if ((e as Error)?.name === "AbortError") throw new ProviderError(`sin respuesta en ${timeoutMs} ms`);
    throw new ProviderError(`error de red: ${(e as Error)?.message ?? "desconocido"}`);
  } finally {
    clearTimeout(timer);
  }
}

async function callGemini(p: ProviderConfig, prompt: AiPrompt, opts?: AiOptions): Promise<string> {
  // La llave va en el header (no en la URL) para que no quede en ningún log.
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(p.model)}:generateContent`;
  const data = (await postJson(
    url,
    { "x-goog-api-key": p.key },
    {
      systemInstruction: { parts: [{ text: prompt.system }] },
      contents: [{ role: "user", parts: [{ text: prompt.user }] }],
      generationConfig: {
        temperature: prompt.temperature ?? 0.7,
        maxOutputTokens: prompt.maxTokens ?? 2048,
        ...(prompt.json ? { responseMimeType: "application/json" } : {}),
      },
    },
    opts
  )) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  return (data.candidates?.[0]?.content?.parts ?? []).map((x) => x.text ?? "").join("");
}

async function callOpenAiCompatible(
  url: string,
  p: ProviderConfig,
  prompt: AiPrompt,
  opts?: AiOptions,
  extraHeaders: Record<string, string> = {}
): Promise<string> {
  const data = (await postJson(
    url,
    { Authorization: `Bearer ${p.key}`, ...extraHeaders },
    {
      model: p.model,
      messages: [
        { role: "system", content: prompt.system },
        { role: "user", content: prompt.user },
      ],
      temperature: prompt.temperature ?? 0.7,
      max_tokens: prompt.maxTokens ?? 2048,
      ...(prompt.json ? { response_format: { type: "json_object" } } : {}),
    },
    opts
  )) as { choices?: { message?: { content?: string } }[] };
  return data.choices?.[0]?.message?.content ?? "";
}

async function callProvider(p: ProviderConfig, prompt: AiPrompt, opts?: AiOptions): Promise<string> {
  if (p.id === "gemini") return callGemini(p, prompt, opts);
  if (p.id === "groq") {
    const needed = estimateTokens(prompt.system + prompt.user) + (prompt.maxTokens ?? 2048);
    if (needed > GROQ_TOKEN_BUDGET) {
      throw new ProviderError(`pedido de ~${needed} tokens; Groq gratis permite ~8K por minuto`);
    }
    return callOpenAiCompatible("https://api.groq.com/openai/v1/chat/completions", p, prompt, opts);
  }
  return callOpenAiCompatible("https://openrouter.ai/api/v1/chat/completions", p, prompt, opts, {
    "X-Title": "Social Hub",
  });
}

/**
 * Pide texto a la cadena de proveedores. Devuelve null si no hay llaves o si
 * todos fallaron (quien llama usa plantillas). `attempts` explica cada salto.
 */
export async function generateText(prompt: AiPrompt, opts?: AiOptions): Promise<AiResult | null> {
  const attempts: AiAttempt[] = [];
  const result = await generateTextWithAttempts(prompt, attempts, opts);
  return result;
}

/** Igual que generateText, pero acumula los intentos en `attempts` aunque falle. */
export async function generateTextWithAttempts(
  prompt: AiPrompt,
  attempts: AiAttempt[],
  opts?: AiOptions
): Promise<AiResult | null> {
  for (const p of configuredProviders(opts)) {
    const t0 = Date.now();
    if (p.skip) {
      attempts.push({ provider: p.id, model: p.model, ok: false, reason: p.skip, ms: 0 });
      continue;
    }
    try {
      const text = (await callProvider(p, prompt, opts)).trim();
      if (!text) throw new ProviderError("respuesta vacía");
      attempts.push({ provider: p.id, model: p.model, ok: true, ms: Date.now() - t0 });
      return { text, provider: p.id, model: p.model, attempts };
    } catch (e) {
      const err = e as ProviderError;
      attempts.push({
        provider: p.id,
        model: p.model,
        ok: false,
        status: err.status,
        reason: redact(err.message ?? "error", opts),
        ms: Date.now() - t0,
      });
      // 429 (cupo), 5xx, timeout, red, vacío o cualquier otro error: siguiente.
    }
  }
  return null;
}

export const TEMPLATE_PROVIDER = "plantilla";
export const TEMPLATE_MODEL = "plantillas-v1";
