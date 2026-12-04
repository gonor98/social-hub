// Reglas de formato por red (largo, hashtags, enlaces, tono y CTA).
// Las usan los candados (lib/guardrails.ts), el autopiloto y las plantillas.
// Límites "duros" = lo que la plataforma rechaza o ignora; "recomendado" = lo
// que conviene. Fuentes: documentación oficial de cada API (dic-2026).

import type { Platform, PostKind } from "./types";

export interface PlatformSpec {
  label: string;
  /** Caracteres máximos del texto que acepta la API. */
  maxLength: number;
  /** Largo que buscamos al redactar (variante por red). */
  targetLength: number;
  /** Más de esto la plataforma rechaza el post o ignora los hashtags. */
  hardMaxHashtags: number | null;
  recommendedHashtags: number;
  /** Los enlaces en el texto no son clicables (Instagram, TikTok). */
  linksClickable: boolean;
  tone: string;
  cta: string[];
  defaultKind: PostKind;
}

export const PLATFORM_SPECS: Record<Platform, PlatformSpec> = {
  instagram: {
    label: "Instagram",
    maxLength: 2200,
    targetLength: 600,
    hardMaxHashtags: 30,
    recommendedHashtags: 5,
    linksClickable: false,
    tone: "cercano y visual; gancho en la primera línea; párrafos cortos",
    cta: ["Guárdalo para después", "Escríbenos por DM", "Link en la bio"],
    defaultKind: "post",
  },
  facebook: {
    label: "Facebook",
    maxLength: 63206,
    targetLength: 500,
    hardMaxHashtags: null,
    recommendedHashtags: 3,
    linksClickable: true,
    tone: "conversacional y comunitario; invita a comentar",
    cta: ["Cuéntanos en los comentarios", "Compártelo con quien lo necesite", "Mándanos mensaje"],
    defaultKind: "post",
  },
  tiktok: {
    label: "TikTok",
    maxLength: 2200,
    targetLength: 150,
    hardMaxHashtags: null,
    recommendedHashtags: 4,
    linksClickable: false,
    tone: "directo, informal y rápido; texto corto que acompaña al video",
    cta: ["Síguenos para la parte 2", "Comenta tu duda", "Guárdalo"],
    defaultKind: "short",
  },
  youtube: {
    label: "YouTube",
    maxLength: 5000,
    targetLength: 400,
    hardMaxHashtags: 60,
    recommendedHashtags: 3,
    linksClickable: true,
    tone: "útil y claro; primera línea con la promesa del video",
    cta: ["Suscríbete para más", "Déjanos tu pregunta en los comentarios", "Mira el video completo"],
    defaultKind: "short",
  },
  x: {
    label: "X",
    maxLength: 280,
    targetLength: 220,
    hardMaxHashtags: null,
    recommendedHashtags: 1,
    linksClickable: true,
    tone: "una sola idea, concreta y con opinión",
    cta: ["¿Tú qué opinas?", "Responde con tu caso"],
    defaultKind: "post",
  },
  linkedin: {
    label: "LinkedIn",
    maxLength: 3000,
    targetLength: 900,
    hardMaxHashtags: null,
    recommendedHashtags: 3,
    linksClickable: true,
    tone: "profesional, con aprendizaje concreto o dato; sin exagerar",
    cta: ["¿Te ha pasado?", "Escríbeme si quieres platicarlo", "Comparte tu experiencia"],
    defaultKind: "post",
  },
};

/** Frecuencia semanal por defecto cuando la marca no la definió. */
export const DEFAULT_FREQUENCY: Record<Platform, number> = {
  instagram: 3,
  facebook: 2,
  tiktok: 3,
  youtube: 1,
  linkedin: 2,
  // X es de pago por uso (ver lib/connectors/x.ts): 0 salvo que la marca lo pida.
  x: 0,
};

export function isPlatform(value: unknown): value is Platform {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(PLATFORM_SPECS, value)
  );
}
