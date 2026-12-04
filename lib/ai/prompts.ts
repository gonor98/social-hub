// Armado de prompts y lectura tolerante de las respuestas del modelo.
// Funciones PURAS (se prueban sin red). El modelo solo redacta: el plan
// (qué red, qué día, qué hora, qué pilar) lo decide el código, y todo lo que
// sale de aquí termina como BORRADOR para revisión humana.

import { PLATFORM_SPECS } from "../platform-specs";
import type { BrandProfile, InboxCategory, InboxPriority, InboxSentiment, Platform } from "../types";
import type { AiPrompt } from "./providers";

const RULES_ES = [
  "Escribes en español de México, natural y sin sonar a robot.",
  "Solo redactas BORRADORES: una persona los revisa y aprueba antes de publicar o enviar.",
  "Nunca inventes precios, descuentos, fechas de entrega, testimonios, cifras ni datos que no estén en el contexto.",
  "Nunca prometas nada en nombre de la marca que no esté en el contexto.",
  "Responde SOLO con JSON válido, sin texto antes ni después.",
];

function list(items: string[], empty = "(no definido)"): string {
  return items.length > 0 ? items.join("; ") : empty;
}

function brandBlock(brandName: string, profile: BrandProfile): string {
  return [
    `Marca: ${brandName}`,
    `Voz y tono: ${profile.voice || "(no definido: claro, cercano y profesional)"}`,
    `Público: ${profile.audience || "(no definido)"}`,
    `Pilares de contenido: ${list(profile.pillars)}`,
    `Palabras PROHIBIDAS (nunca las uses): ${list(profile.banned_words, "(ninguna)")}`,
    `Datos obligatorios (deben aparecer tal cual en cada texto): ${list(profile.required_data, "(ninguno)")}`,
    `Hashtags base: ${list(profile.base_hashtags, "(ninguno)")}`,
    `Emojis: ${profile.emojis ? "sí, con moderación" : "NO usar emojis"}`,
    profile.business_hours ? `Horario de atención: ${profile.business_hours}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export interface PlanSlotForPrompt {
  slot: number;
  platform: Platform;
  when: string; // "jueves 10 dic, 12:00"
  pillar: string | null;
  special?: { name: string; idea: string } | null;
  cta: string;
}

export interface PlanPromptContext {
  brandName: string;
  profile: BrandProfile;
  learnings: { title: string; body: string }[];
  topPosts: { text: string; platform: Platform; relative: number }[];
  slots: PlanSlotForPrompt[];
}

/** Prompt para redactar las variantes por red de un plan ya decidido. */
export function buildPlanPrompt(ctx: PlanPromptContext): AiPrompt {
  const learnings = ctx.learnings.slice(0, 5).map((l) => `- ${l.title}: ${l.body.slice(0, 200)}`);
  const top = ctx.topPosts
    .slice(0, 3)
    .map((p) => `- (${PLATFORM_SPECS[p.platform].label}, ${p.relative}x lo normal) ${p.text.slice(0, 220)}`);
  const pieces = ctx.slots.map((s) => {
    const spec = PLATFORM_SPECS[s.platform];
    return JSON.stringify({
      slot: s.slot,
      red: spec.label,
      cuando: s.when,
      pilar: s.pillar ?? "libre (dentro de la marca)",
      fecha_especial: s.special ? `${s.special.name}: ${s.special.idea}` : undefined,
      largo_objetivo: spec.targetLength,
      max_caracteres: spec.maxLength,
      hashtags: Math.min(spec.recommendedHashtags, ctx.profile.max_hashtags ?? 99),
      tono: spec.tone,
      cta_sugerida: s.cta,
    });
  });
  return {
    system: [`Eres el redactor de redes sociales de la marca ${ctx.brandName}.`, ...RULES_ES].join("\n"),
    user: [
      brandBlock(ctx.brandName, ctx.profile),
      "",
      "Aprendizajes guardados (respétalos):",
      learnings.length ? learnings.join("\n") : "- (sin aprendizajes guardados)",
      "",
      "Lo que mejor funcionó (inspírate en el estilo, no copies):",
      top.length ? top.join("\n") : "- (sin datos de desempeño todavía)",
      "",
      "Redacta una pieza por cada elemento (variante por red: largo, tono, hashtags y CTA de esa red):",
      ...pieces,
      "",
      'Formato: {"items":[{"slot":1,"texto":"texto completo sin hashtags","hashtags":["#Uno"],"cta":"llamada a la acción","idea_visual":"qué imagen o video acompaña"}]}',
    ].join("\n"),
    json: true,
    maxTokens: Math.min(4000, 350 * ctx.slots.length + 200),
    temperature: 0.8,
  };
}

/** Saca el primer objeto/arreglo JSON de un texto (con o sin ```json). */
export function extractJson(text: string): unknown {
  const fenced = text.replace(/```(?:json)?/gi, "").trim();
  try {
    return JSON.parse(fenced);
  } catch {
    // sigue
  }
  for (const [open, close] of [["{", "}"], ["[", "]"]] as const) {
    const a = fenced.indexOf(open);
    const b = fenced.lastIndexOf(close);
    if (a !== -1 && b > a) {
      try {
        return JSON.parse(fenced.slice(a, b + 1));
      } catch {
        // sigue
      }
    }
  }
  return null;
}

function itemsOf(data: unknown): Record<string, unknown>[] {
  const arr = Array.isArray(data)
    ? data
    : data && typeof data === "object" && Array.isArray((data as { items?: unknown }).items)
      ? (data as { items: unknown[] }).items
      : [];
  return arr.filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === "object");
}

function str(v: unknown, max = 5000): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

// Constructor (no literal con /u): el tsconfig de Next no fija target ES6.
const HASHTAG_ONLY = new RegExp("^#?[\\p{L}\\p{N}_]+$", "u");

export interface ParsedVariant {
  text: string;
  hashtags: string[];
  cta: string;
  visual: string;
}

/** Lee las piezas del modelo por número de slot. Lo inválido se descarta. */
export function parsePlanResponse(text: string, slotCount: number): Map<number, ParsedVariant> {
  const out = new Map<number, ParsedVariant>();
  for (const item of itemsOf(extractJson(text))) {
    const slot = Number(item.slot);
    const body = str(item.texto ?? item.text);
    if (!Number.isInteger(slot) || slot < 1 || slot > slotCount || !body || out.has(slot)) continue;
    const hashtags = Array.isArray(item.hashtags)
      ? item.hashtags.map((h) => str(h, 60)).filter((h) => HASHTAG_ONLY.test(h)).map((h) => (h.startsWith("#") ? h : `#${h}`))
      : [];
    out.set(slot, { text: body, hashtags, cta: str(item.cta, 200), visual: str(item.idea_visual ?? item.visual, 500) });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Bandeja
// ---------------------------------------------------------------------------

export interface TriageThreadForPrompt {
  id: string;
  platform: Platform;
  contact: string;
  messages: { incoming: boolean; body: string }[];
}

export function buildTriagePrompt(brandName: string, profile: BrandProfile, threads: TriageThreadForPrompt[]): AiPrompt {
  const items = threads.map((t) =>
    JSON.stringify({
      id: t.id,
      red: PLATFORM_SPECS[t.platform]?.label ?? t.platform,
      contacto: t.contact,
      mensajes: t.messages.slice(-5).map((m) => `${m.incoming ? "cliente" : "marca"}: ${m.body.slice(0, 400)}`),
    })
  );
  return {
    system: [
      `Clasificas mensajes que recibe la marca ${brandName} y redactas un BORRADOR de respuesta en su voz.`,
      "Nadie envía nada sin revisión humana. Si es spam, no redactes respuesta.",
      ...RULES_ES,
    ].join("\n"),
    user: [
      brandBlock(brandName, profile),
      "",
      "Conversaciones:",
      ...items,
      "",
      "categoria: venta | soporte | queja | spam | otro. prioridad: alta | media | baja. sentimiento: positivo | neutral | negativo.",
      'Formato: {"items":[{"id":"...","categoria":"venta","prioridad":"alta","sentimiento":"neutral","respuesta":"borrador corto o vacío si es spam"}]}',
    ].join("\n"),
    json: true,
    maxTokens: Math.min(3000, 220 * threads.length + 200),
    temperature: 0.4,
  };
}

export interface ParsedTriage {
  category: InboxCategory;
  priority: InboxPriority;
  sentiment: InboxSentiment;
  reply: string;
}

const CATEGORIES: InboxCategory[] = ["venta", "soporte", "queja", "spam", "otro"];
const PRIORITIES: InboxPriority[] = ["alta", "media", "baja"];
const SENTIMENTS: InboxSentiment[] = ["positivo", "neutral", "negativo"];

function oneOf<T extends string>(v: unknown, allowed: T[]): T | null {
  const s = typeof v === "string" ? v.trim().toLowerCase() : "";
  return (allowed as string[]).includes(s) ? (s as T) : null;
}

export function parseTriageResponse(text: string, ids: string[]): Map<string, ParsedTriage> {
  const out = new Map<string, ParsedTriage>();
  for (const item of itemsOf(extractJson(text))) {
    const id = str(item.id, 200);
    if (!ids.includes(id) || out.has(id)) continue;
    const category = oneOf(item.categoria ?? item.category, CATEGORIES);
    const priority = oneOf(item.prioridad ?? item.priority, PRIORITIES);
    const sentiment = oneOf(item.sentimiento ?? item.sentiment, SENTIMENTS);
    if (!category || !priority || !sentiment) continue;
    out.set(id, {
      category,
      priority,
      sentiment,
      reply: category === "spam" ? "" : str(item.respuesta ?? item.reply, 2000),
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Reportes y reciclaje
// ---------------------------------------------------------------------------

export function buildReportPrompt(brandName: string, profile: BrandProfile, facts: string[]): AiPrompt {
  return {
    system: [
      `Eres analista de redes sociales de la marca ${brandName}. Explicas números sin adornos y propones acciones concretas.`,
      "Usa SOLO los datos dados; si faltan datos, dilo.",
      ...RULES_ES,
    ].join("\n"),
    user: [
      brandBlock(brandName, profile),
      "",
      "Datos del periodo:",
      ...facts.map((f) => `- ${f}`),
      "",
      'Formato: {"resumen":"3 a 5 frases","siguiente_semana":["acción concreta 1","acción 2","acción 3"]}',
    ].join("\n"),
    json: true,
    maxTokens: 700,
    temperature: 0.4,
  };
}

export function parseReportResponse(text: string): { summary: string; actions: string[] } | null {
  const data = extractJson(text);
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const d = data as Record<string, unknown>;
  const summary = str(d.resumen ?? d.summary, 1500);
  const rawActions = d.siguiente_semana ?? d.actions;
  const actions = Array.isArray(rawActions) ? rawActions.map((a) => str(a, 300)).filter(Boolean).slice(0, 6) : [];
  return summary ? { summary, actions } : null;
}

export function buildRecyclePrompt(brandName: string, profile: BrandProfile, platform: Platform, original: string): AiPrompt {
  const spec = PLATFORM_SPECS[platform];
  return {
    system: [`Eres el redactor de redes sociales de la marca ${brandName}.`, ...RULES_ES].join("\n"),
    user: [
      brandBlock(brandName, profile),
      "",
      `Este post de ${spec.label} funcionó arriba del promedio hace más de 60 días:`,
      original.slice(0, 1500),
      "",
      `Escribe una VERSIÓN NUEVA (otro gancho, otro orden, mismo valor; sin copiar frases) para ${spec.label}, de unos ${spec.targetLength} caracteres, tono: ${spec.tone}.`,
      'Formato: {"texto":"texto sin hashtags","hashtags":["#Uno"],"cta":"llamada a la acción"}',
    ].join("\n"),
    json: true,
    maxTokens: 900,
    temperature: 0.8,
  };
}

export function parseRecycleResponse(text: string): ParsedVariant | null {
  const data = extractJson(text);
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const parsed = parsePlanResponse(JSON.stringify({ items: [{ ...(data as object), slot: 1 }] }), 1).get(1);
  return parsed ?? null;
}
