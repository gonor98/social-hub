// Perfil de marca: voz, público, pilares, candados y horarios. Funciones
// puras (sin base de datos) para que las use también el navegador.

import { DEFAULT_TZ, safeTz } from "./tz";
import { isPlatform } from "./platform-specs";
import type { BrandProfile, Platform, PostingWindow } from "./types";

const MAX_LIST = 50;
const MAX_ITEM = 200;
const MAX_TEXT = 2000;

export function defaultProfile(brandId: string): BrandProfile {
  return {
    brand_id: brandId,
    voice: "",
    audience: "",
    pillars: [],
    banned_words: [],
    required_data: [],
    base_hashtags: [],
    max_hashtags: null,
    emojis: true,
    business_hours: "",
    timezone: DEFAULT_TZ,
    posting_windows: {},
    frequency: {},
    ai_disclosure_required: false,
    ai_disclosure_text: "Contenido creado con apoyo de IA.",
    updated_at: null,
  };
}

function parseJson(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

function cleanList(value: unknown, transform: (s: string) => string = (s) => s): string[] | undefined {
  const v = parseJson(value);
  let items: unknown[];
  if (Array.isArray(v)) items = v;
  else if (typeof value === "string") items = value.split(/[\n,]/);
  else return undefined;
  const out: string[] = [];
  for (const item of items) {
    if (typeof item !== "string") continue;
    const s = transform(item.trim()).slice(0, MAX_ITEM);
    if (s && !out.includes(s)) out.push(s);
    if (out.length >= MAX_LIST) break;
  }
  return out;
}

function cleanText(value: unknown): string | undefined {
  return typeof value === "string" ? value.trim().slice(0, MAX_TEXT) : undefined;
}

function normalizeHashtag(s: string): string {
  const tag = s.replace(/^#+/, "").replace(/\s+/g, "");
  return tag ? `#${tag}` : "";
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

function cleanWindows(value: unknown): BrandProfile["posting_windows"] | undefined {
  const v = parseJson(value);
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const out: BrandProfile["posting_windows"] = {};
  for (const [platform, list] of Object.entries(v as Record<string, unknown>)) {
    if (!isPlatform(platform) || !Array.isArray(list)) continue;
    const windows: PostingWindow[] = [];
    for (const w of list.slice(0, 10)) {
      if (!w || typeof w !== "object") continue;
      const { days, start, end } = w as Record<string, unknown>;
      if (typeof start !== "string" || typeof end !== "string") continue;
      if (!HHMM.test(start) || !HHMM.test(end) || start >= end) continue;
      const d = Array.isArray(days)
        ? Array.from(new Set(days.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))).sort()
        : [0, 1, 2, 3, 4, 5, 6];
      if (d.length === 0) continue;
      windows.push({ days: d, start, end });
    }
    if (windows.length > 0) out[platform] = windows;
  }
  return out;
}

function cleanFrequency(value: unknown): BrandProfile["frequency"] | undefined {
  const v = parseJson(value);
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const out: BrandProfile["frequency"] = {};
  for (const [platform, n] of Object.entries(v as Record<string, unknown>)) {
    const num = Number(n);
    if (isPlatform(platform) && Number.isFinite(num) && num >= 0) {
      out[platform] = Math.min(21, Math.round(num));
    }
  }
  return out;
}

/**
 * Mezcla un cambio (de la UI, de un agente o de la base) sobre un perfil
 * base, validando cada campo. Lo inválido se ignora (se queda el valor base).
 */
export function normalizeProfile(input: Record<string, unknown>, base: BrandProfile): BrandProfile {
  const next: BrandProfile = { ...base };
  next.voice = cleanText(input.voice) ?? base.voice;
  next.audience = cleanText(input.audience) ?? base.audience;
  next.business_hours = cleanText(input.business_hours) ?? base.business_hours;
  next.ai_disclosure_text = cleanText(input.ai_disclosure_text) || base.ai_disclosure_text;
  next.pillars = cleanList(input.pillars) ?? base.pillars;
  next.banned_words = cleanList(input.banned_words, (s) => s.toLowerCase()) ?? base.banned_words;
  next.required_data = cleanList(input.required_data) ?? base.required_data;
  next.base_hashtags = (cleanList(input.base_hashtags, normalizeHashtag) ?? base.base_hashtags).filter(Boolean);
  if (input.max_hashtags === null || input.max_hashtags === "") next.max_hashtags = null;
  else if (input.max_hashtags !== undefined) {
    const n = Number(input.max_hashtags);
    if (Number.isInteger(n) && n >= 0 && n <= 30) next.max_hashtags = n;
  }
  if (typeof input.emojis === "boolean") next.emojis = input.emojis;
  if (typeof input.ai_disclosure_required === "boolean") {
    next.ai_disclosure_required = input.ai_disclosure_required;
  }
  if (typeof input.timezone === "string" && input.timezone.trim()) {
    next.timezone = safeTz(input.timezone.trim());
  }
  next.posting_windows = cleanWindows(input.posting_windows) ?? base.posting_windows;
  next.frequency = cleanFrequency(input.frequency) ?? base.frequency;
  return next;
}

/** Convierte una fila de brand_profiles (o nada) en un perfil completo. */
export function rowToProfile(brandId: string, row: Record<string, unknown> | null | undefined): BrandProfile {
  const base = defaultProfile(brandId);
  if (!row) return base;
  const p = normalizeProfile(row, base);
  p.updated_at = row.updated_at ? String(row.updated_at) : null;
  return p;
}

/** Campos que cambian entre dos perfiles (para mostrar una propuesta). */
export function diffProfiles(a: BrandProfile, b: BrandProfile): string[] {
  const keys: (keyof BrandProfile)[] = [
    "voice", "audience", "pillars", "banned_words", "required_data", "base_hashtags",
    "max_hashtags", "emojis", "business_hours", "timezone", "posting_windows",
    "frequency", "ai_disclosure_required", "ai_disclosure_text",
  ];
  return keys.filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
}

/** Plataformas con frecuencia > 0 en el perfil. */
export function profilePlatforms(profile: BrandProfile): Platform[] {
  return (Object.keys(profile.frequency) as Platform[]).filter((p) => (profile.frequency[p] ?? 0) > 0);
}
