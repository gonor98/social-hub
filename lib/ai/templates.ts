// Plantillas deterministas: lo que se usa cuando no hay ninguna llave de IA
// o todos los proveedores fallaron. Dan borradores útiles y honestos: donde
// hace falta un dato real dejan un marcador "[Agrega …]" que los candados
// marcan como grave, para que nadie apruebe una plantilla sin completarla.
// Mismo resultado para la misma entrada (sin azar): se puede probar.

import { PLATFORM_SPECS } from "../platform-specs";
import { containsWord, isPhoneLike, normalizeForMatch } from "../guardrails";
import { hashtagFrom } from "../copy";
import type { BrandProfile, InboxCategory, InboxPriority, InboxSentiment, Platform } from "../types";
import type { ParsedTriage, ParsedVariant } from "./prompts";

/** Hash simple y estable de un texto (para rotar plantillas sin azar). */
export function stableHash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const HOOKS = [
  (p: string) => `${p}: lo que casi nadie explica (y conviene saber).`,
  (p: string) => `3 ideas rápidas sobre ${p.toLowerCase()} para esta semana.`,
  (p: string) => `El error más común con ${p.toLowerCase()} y cómo evitarlo.`,
  (p: string) => `Si hoy solo haces una cosa sobre ${p.toLowerCase()}, que sea esta.`,
  (p: string) => `Pregunta honesta: ¿cómo vas con ${p.toLowerCase()}?`,
  (p: string) => `Lo que aprendimos esta semana sobre ${p.toLowerCase()}.`,
];

export interface TemplateSlot {
  slot: number;
  platform: Platform;
  date: string;
  pillar: string | null;
  special?: { name: string; idea: string } | null;
  cta: string;
}

/** Borrador por plantilla para una pieza del plan. */
export function templateVariant(brandName: string, profile: BrandProfile, s: TemplateSlot): ParsedVariant {
  const spec = PLATFORM_SPECS[s.platform];
  const pillar = s.pillar ?? brandName;
  const seed = stableHash(`${s.date}|${s.platform}|${pillar}`);
  const hook = HOOKS[seed % HOOKS.length](pillar);
  const short = spec.targetLength <= 250;
  const lines: string[] = [];
  if (s.special) lines.push(`${s.special.name}. ${s.special.idea}`);
  lines.push(hook);
  if (short) {
    lines.push(`[Agrega aquí la idea principal en una frase, en la voz de ${brandName}]`);
  } else {
    lines.push(`[Agrega aquí un ejemplo real o un dato propio de ${brandName} sobre ${pillar.toLowerCase()}]`);
    lines.push(`Por qué importa: [escribe en 1-2 frases qué gana ${profile.audience ? "tu público" : "quien lo lee"}]`);
  }
  const visual =
    s.platform === "tiktok" || s.platform === "youtube"
      ? `Video vertical de 20-45 s: gancho en los primeros 3 s ("${hook}"), una sola idea y cierre con la CTA.`
      : `Imagen o carrusel con el gancho en grande y el ejemplo real en la segunda lámina.`;
  return {
    text: lines.join(short ? " " : "\n\n"),
    hashtags: [hashtagFrom(pillar)].filter(Boolean),
    cta: s.cta,
    visual,
  };
}

/** Versión nueva de un post que funcionó, sin modelo: gancho nuevo + núcleo. */
export function templateRecycle(profile: BrandProfile, platform: Platform, original: string): ParsedVariant {
  const spec = PLATFORM_SPECS[platform];
  const core = original
    .split("\n")
    .filter((l) => !/^(#\S+\s*)+$/.test(l.trim()))
    .join("\n")
    .trim();
  const firstLine = core.split("\n")[0] ?? "";
  const rest = core.slice(firstLine.length).trim();
  const hook = `Lo volvemos a contar porque les sirvió: ${firstLine.replace(/[.!?¡¿]+$/g, "")}.`;
  const body = [hook, rest || "[Agrega aquí qué cambió o qué aprendimos desde la primera vez]"].join("\n\n");
  return {
    text: body.slice(0, spec.maxLength),
    hashtags: [],
    cta: spec.cta[stableHash(original) % spec.cta.length],
    visual: "Reusa el visual original con un cambio claro (portada nueva, otro color o un dato actualizado).",
  };
}

// ---------------------------------------------------------------------------
// Bandeja: clasificación por palabras clave y respuestas por categoría.
// ---------------------------------------------------------------------------

const KEYWORDS: Record<Exclude<InboxCategory, "otro">, string[]> = {
  spam: ["gana dinero", "seguidores gratis", "followers", "criptomoneda", "crypto", "bitcoin", "inversion garantizada", "haz clic", "click aqui", "promociona tu cuenta", "colaboracion pagada"],
  queja: ["pesimo", "queja", "molesto", "molesta", "fraude", "estafa", "reembolso", "devolucion", "nunca llego", "mal servicio", "terrible", "decepcion", "denuncia", "profeco"],
  soporte: ["no funciona", "no puedo", "ayuda", "problema", "error", "falla", "como hago", "no me deja", "contrasena", "acceso", "factura"],
  venta: ["precio", "cuanto cuesta", "cuanto sale", "costo", "cotizacion", "cotizar", "comprar", "me interesa", "disponible", "informes", "info", "paquete", "planes", "mayoreo", "envio"],
};

const NEGATIVE = ["pesimo", "molesto", "molesta", "mal", "terrible", "fraude", "estafa", "decepcion", "enojado", "nunca", "horrible"];
const POSITIVE = ["gracias", "excelente", "me encanta", "genial", "increible", "super", "buenisimo", "felicidades", "recomiendo"];

function hasAny(text: string, words: string[]): boolean {
  return words.some((w) => containsWord(text, w));
}

export function templateTriage(
  brandName: string,
  profile: BrandProfile,
  thread: { contact: string; messages: { incoming: boolean; body: string }[] }
): ParsedTriage {
  const incoming = thread.messages.filter((m) => m.incoming).map((m) => m.body);
  const text = normalizeForMatch((incoming.length ? incoming : thread.messages.map((m) => m.body)).join(" \n "));
  let category: InboxCategory = "otro";
  for (const c of ["spam", "queja", "soporte", "venta"] as const) {
    if (hasAny(text, KEYWORDS[c])) {
      category = c;
      break;
    }
  }
  const sentiment: InboxSentiment = hasAny(text, NEGATIVE) || category === "queja"
    ? "negativo"
    : hasAny(text, POSITIVE)
      ? "positivo"
      : "neutral";
  const priority: InboxPriority =
    category === "queja" || category === "venta" ? "alta" : category === "soporte" ? "media" : "baja";
  const name = thread.contact.split(/\s+/)[0] || "";
  const hi = `Hola${name ? ` ${name}` : ""}, gracias por escribir a ${brandName}.`;
  const phoneItem = profile.required_data.find(isPhoneLike);
  const phone = phoneItem ? ` También puedes escribirnos al ${phoneItem}.` : "";
  const hours = profile.business_hours ? ` Nuestro horario es ${profile.business_hours}.` : "";
  const replies: Record<InboxCategory, string> = {
    venta: `${hi} Con gusto te damos la información. ¿Nos compartes [detalle que falta: producto, cantidad o zona] para responderte con precisión?${phone}`,
    soporte: `${hi} Lamentamos el inconveniente. ¿Nos cuentas un poco más de lo que pasó (y, si aplica, tu número de pedido) para ayudarte?${hours}`,
    queja: `${hi} Lamentamos mucho tu experiencia y queremos resolverlo. ¿Podemos seguir por mensaje privado para darle seguimiento?${phone}`,
    spam: "",
    otro: `${hi} [Responde aquí su pregunta en 1-2 frases]${hours}`,
  };
  return { category, priority, sentiment, reply: replies[category] };
}

// ---------------------------------------------------------------------------
// Reportes
// ---------------------------------------------------------------------------

export function templateReportSummary(facts: string[], actions: string[]): { summary: string; actions: string[] } {
  const summary = facts.length
    ? `${facts.slice(0, 4).join(". ")}.`.replace(/\.\./g, ".")
    : "No hay datos suficientes en este periodo: conecta las cuentas y sincroniza la analítica.";
  return { summary, actions };
}
