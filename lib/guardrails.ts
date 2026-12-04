// Candados por marca: revisan un borrador contra el perfil de la marca y las
// reglas de cada red. Función PURA (sin red ni base de datos): la usa el
// compositor en vivo, la API al crear/editar y la ruta de aprobar, que no deja
// aprobar un borrador con un problema "grave" (ver lib/guardrails-db.ts).
//
// Puntaje: 10 − 4 por cada problema grave − 1 por cada aviso (mínimo 0).
// Graves: palabra prohibida, falta un dato obligatorio, otro teléfono distinto
//   al único permitido, texto más largo de lo que acepta la red, más hashtags
//   de los que acepta la red, falta el aviso de IA cuando la marca lo exige,
//   quedan marcadores de plantilla sin llenar ("[Agrega aquí…]").
// Avisos: texto vacío, más hashtags de los recomendados, enlace en Instagram
//   o TikTok (no es clicable), emojis en una marca que no los usa.

import { PLATFORM_SPECS } from "./platform-specs";
import type {
  BrandProfile,
  GuardrailIssue,
  GuardrailResult,
  Platform,
  PostKind,
} from "./types";

export interface GuardrailInput {
  text: string;
  /** Redes destino (de las cuentas del post o su red objetivo). */
  platforms?: Platform[];
  ai_generated?: boolean;
  kind?: PostKind;
}

/** Minúsculas y sin acentos, para comparar sin importar mayúsculas ni tildes. */
export function normalizeForMatch(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** true si la palabra o frase aparece completa (no como parte de otra). */
export function containsWord(text: string, word: string): boolean {
  const w = normalizeForMatch(word).trim();
  if (!w) return false;
  const re = new RegExp(`(^|[^a-z0-9])${escapeRegex(w)}($|[^a-z0-9])`);
  return re.test(normalizeForMatch(text));
}

// RegExp con el flag "u" por constructor: el tsconfig de Next no fija target ES6.
const HASHTAG_RE = new RegExp("#[\\p{L}\\p{N}_]+", "gu");

export function extractHashtags(text: string): string[] {
  return text.match(HASHTAG_RE) ?? [];
}

const URL_RE = /\b(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(?:com|mx|net|org|io|app|co|link|ly)(?:\/\S*)?/i;

export function hasUrl(text: string): boolean {
  return URL_RE.test(text);
}

const EMOJI_RE = new RegExp("\\p{Extended_Pictographic}", "u");
const EMOJI_ALL_RE = new RegExp("[\\p{Extended_Pictographic}\\u{FE0F}\\u{200D}]", "gu");

export function hasEmoji(text: string): boolean {
  return EMOJI_RE.test(text);
}

export function stripEmojis(text: string): string {
  return text.replace(EMOJI_ALL_RE, "").replace(/[ \t]{2,}/g, " ").replace(/^ +| +$/gm, "");
}

/** Marcadores que dejan las plantillas para que una persona los llene. */
export const PLACEHOLDER_RE = /\[(?:agrega|escribe|completa|pon|cambia|responde|detalle|dato)[^\]]{0,160}\]/i;

function digits(s: string): string {
  return s.replace(/\D/g, "");
}

/** Un dato obligatorio con 8+ dígitos se trata como teléfono. */
export function isPhoneLike(s: string): boolean {
  return digits(s).length >= 8 && /^[\d\s()+.-]+$/.test(s.trim());
}

/** Teléfonos (secuencias de 10+ dígitos con espacios/guiones) en el texto. */
export function extractPhones(text: string): string[] {
  const found = text.match(/\+?\d[\d\s().-]{6,}\d/g) ?? [];
  return found.map(digits).filter((d) => d.length >= 10);
}

/** ¿El texto trae el dato? Los teléfonos se comparan solo por dígitos. */
export function hasRequiredData(text: string, item: string): boolean {
  if (isPhoneLike(item)) {
    const want = digits(item);
    return extractPhones(text).some((d) => d.endsWith(want) || want.endsWith(d)) || digits(text).includes(want);
  }
  return normalizeForMatch(text).includes(normalizeForMatch(item).trim());
}

function scoreOf(issues: GuardrailIssue[]): number {
  const graves = issues.filter((i) => i.severity === "grave").length;
  const avisos = issues.length - graves;
  return Math.max(0, Math.min(10, 10 - 4 * graves - avisos));
}

/**
 * Revisa un borrador contra el perfil de la marca. Devuelve puntaje 0-10,
 * la lista de problemas y si bloquea la aprobación (algún problema grave).
 */
export function checkGuardrails(profile: BrandProfile, post: GuardrailInput): GuardrailResult {
  const text = post.text ?? "";
  const platforms = Array.from(new Set(post.platforms ?? []));
  const issues: GuardrailIssue[] = [];

  if (!text.trim()) {
    issues.push({ code: "texto_vacio", severity: "aviso", message: "El borrador no tiene texto." });
  }

  for (const word of profile.banned_words) {
    if (containsWord(text, word)) {
      issues.push({
        code: "palabra_prohibida",
        severity: "grave",
        message: `Usa "${word}", que está prohibida para esta marca.`,
      });
    }
  }

  const requiredPhones = profile.required_data.filter(isPhoneLike).map(digits);
  for (const item of profile.required_data) {
    if (text.trim() && !hasRequiredData(text, item)) {
      issues.push({
        code: "falta_dato_obligatorio",
        severity: "grave",
        message: `Falta el dato obligatorio: ${item}.`,
      });
    }
  }
  if (requiredPhones.length > 0) {
    const others = extractPhones(text).filter(
      (d) => !requiredPhones.some((want) => d.endsWith(want) || want.endsWith(d))
    );
    if (others.length > 0) {
      issues.push({
        code: "telefono_distinto",
        severity: "grave",
        message: `Trae un teléfono distinto al único permitido (${profile.required_data.filter(isPhoneLike).join(", ")}).`,
      });
    }
  }

  const tags = extractHashtags(text).length;
  for (const platform of platforms) {
    const spec = PLATFORM_SPECS[platform];
    if (text.length > spec.maxLength) {
      issues.push({
        code: "largo_excedido",
        severity: "grave",
        platform,
        message: `${spec.label} acepta hasta ${spec.maxLength} caracteres; este texto tiene ${text.length}.`,
      });
    }
    const recommended = profile.max_hashtags ?? spec.recommendedHashtags;
    if (spec.hardMaxHashtags !== null && tags > spec.hardMaxHashtags) {
      issues.push({
        code: "demasiados_hashtags",
        severity: "grave",
        platform,
        message: `${spec.label} no acepta más de ${spec.hardMaxHashtags} hashtags; este texto tiene ${tags}.`,
      });
    } else if (tags > recommended) {
      issues.push({
        code: "demasiados_hashtags",
        severity: "aviso",
        platform,
        message: `${tags} hashtags en ${spec.label}; lo recomendado para esta marca es ${recommended} o menos.`,
      });
    }
    if (!spec.linksClickable && hasUrl(text)) {
      issues.push({
        code: "enlace_no_clicable",
        severity: "aviso",
        platform,
        message: `En ${spec.label} los enlaces del texto no son clicables: usa "link en la bio" o el DM.`,
      });
    }
  }
  if (platforms.length === 0 && profile.max_hashtags !== null && tags > profile.max_hashtags) {
    issues.push({
      code: "demasiados_hashtags",
      severity: "aviso",
      message: `${tags} hashtags; esta marca usa ${profile.max_hashtags} o menos.`,
    });
  }

  if (
    post.ai_generated &&
    profile.ai_disclosure_required &&
    profile.ai_disclosure_text.trim() &&
    !normalizeForMatch(text).includes(normalizeForMatch(profile.ai_disclosure_text).trim())
  ) {
    issues.push({
      code: "falta_aviso_ia",
      severity: "grave",
      message: `Hecho con IA: esta marca exige el aviso "${profile.ai_disclosure_text}".`,
    });
  }

  if (PLACEHOLDER_RE.test(text)) {
    issues.push({
      code: "marcador_pendiente",
      severity: "grave",
      message: "Tiene marcadores de plantilla por completar (texto entre corchetes).",
    });
  }

  if (!profile.emojis && hasEmoji(text)) {
    issues.push({ code: "emojis_no_permitidos", severity: "aviso", message: "Esta marca no usa emojis." });
  }

  return { score: scoreOf(issues), issues, blocking: issues.some((i) => i.severity === "grave") };
}

/** Resumen corto para mostrar en una línea. */
export function guardrailSummary(result: GuardrailResult): string {
  if (result.issues.length === 0) return `${result.score}/10 · sin problemas`;
  const graves = result.issues.filter((i) => i.severity === "grave").length;
  const avisos = result.issues.length - graves;
  return `${result.score}/10 · ${graves} grave${graves === 1 ? "" : "s"}, ${avisos} aviso${avisos === 1 ? "" : "s"}`;
}
