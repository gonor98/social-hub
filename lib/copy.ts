// Ajuste final de un texto para una red y una marca (pasa igual si lo redactó
// un modelo o una plantilla): CTA, emojis sí/no, datos obligatorios, aviso de
// IA, hashtags (base de la marca + los de la pieza, hasta el límite) y largo
// máximo de la red. Función PURA. Las palabras prohibidas NO se borran solas:
// los candados las marcan como graves para que una persona decida.

import { PLATFORM_SPECS } from "./platform-specs";
import { extractHashtags, hasRequiredData, isPhoneLike, normalizeForMatch, stripEmojis } from "./guardrails";
import type { BrandProfile, Platform } from "./types";

export interface VariantInput {
  text: string;
  hashtags?: string[];
  cta?: string;
}

/** "Educación financiera" → "#EducacionFinanciera". */
export function hashtagFrom(phrase: string): string {
  const words = normalizeForMatch(phrase)
    .replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 4);
  return words.length ? `#${words.map((w) => w[0].toUpperCase() + w.slice(1)).join("")}` : "";
}

/** Quita el bloque de hashtags del final del texto (los de en medio se quedan). */
function stripTrailingHashtags(text: string): string {
  const lines = text.trimEnd().split("\n");
  while (lines.length > 0) {
    const last = lines[lines.length - 1].trim();
    if (last === "" || /^(#\S+\s*)+$/.test(last)) lines.pop();
    else break;
  }
  return lines.join("\n").trimEnd();
}

export function finalizeVariant(profile: BrandProfile, platform: Platform, input: VariantInput, aiGenerated = true): string {
  const spec = PLATFORM_SPECS[platform];
  let body = stripTrailingHashtags(input.text.trim());
  const cta = (input.cta ?? "").trim();
  if (cta && !normalizeForMatch(body).includes(normalizeForMatch(cta))) body += `\n\n${cta}`;
  if (!profile.emojis) body = stripEmojis(body);

  const tail: string[] = [];
  for (const item of profile.required_data) {
    if (!hasRequiredData(body, item)) {
      tail.push(isPhoneLike(item) ? `${profile.emojis ? "📞" : "Tel."} ${item}` : item);
    }
  }
  if (aiGenerated && profile.ai_disclosure_required && profile.ai_disclosure_text.trim()) {
    if (!normalizeForMatch(body).includes(normalizeForMatch(profile.ai_disclosure_text))) {
      tail.push(profile.ai_disclosure_text.trim());
    }
  }

  const limit = Math.min(profile.max_hashtags ?? spec.recommendedHashtags, spec.hardMaxHashtags ?? 99);
  const inBody = extractHashtags(body).map((h) => h.toLowerCase());
  const tags: string[] = [];
  for (const raw of [...profile.base_hashtags, ...(input.hashtags ?? [])]) {
    const tag = raw.startsWith("#") ? raw : `#${raw}`;
    const key = tag.toLowerCase();
    if (inBody.includes(key) || tags.some((t) => t.toLowerCase() === key)) continue;
    if (inBody.length + tags.length >= limit) break;
    tags.push(tag);
  }

  const suffix = [tail.join("\n"), tags.join(" ")].filter(Boolean).join("\n\n");
  const room = spec.maxLength - (suffix ? suffix.length + 2 : 0);
  if (body.length > room) {
    body = room > 1 ? `${body.slice(0, room - 1).trimEnd()}…` : "";
  }
  return [body, suffix].filter(Boolean).join("\n\n");
}
