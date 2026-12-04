// Candados por marca (lib/guardrails.ts) y ajuste final del texto (lib/copy.ts).
// Correr con: npm test

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { checkGuardrails, containsWord, extractHashtags, guardrailSummary, hasRequiredData } from "../lib/guardrails";
import { defaultProfile, normalizeProfile } from "../lib/brand-profile";
import { finalizeVariant, hashtagFrom } from "../lib/copy";
import type { BrandProfile } from "../lib/types";

const PHONE = "33 1801 3015";

function profile(over: Record<string, unknown> = {}): BrandProfile {
  return normalizeProfile(
    { banned_words: ["gratis", "precio de planta"], required_data: [PHONE], ...over },
    defaultProfile("brand-x")
  );
}

const codes = (r: { issues: { code: string }[] }) => r.issues.map((i) => i.code);

describe("checkGuardrails", () => {
  test("texto limpio: 10/10 y no bloquea", () => {
    const r = checkGuardrails(profile(), { text: `Cotiza tu block hoy. WhatsApp ${PHONE}`, platforms: ["facebook"] });
    assert.equal(r.score, 10);
    assert.equal(r.blocking, false);
    assert.equal(guardrailSummary(r), "10/10 · sin problemas");
  });

  test("palabra prohibida (sin importar acentos ni mayúsculas) es grave", () => {
    const r = checkGuardrails(profile(), { text: `ENVÍO GRATÍS. ${PHONE}` });
    assert.ok(codes(r).includes("palabra_prohibida"));
    assert.equal(r.blocking, true);
    const frase = checkGuardrails(profile(), { text: `Precio de Planta ${PHONE}` });
    assert.ok(codes(frase).includes("palabra_prohibida"));
  });

  test("respeta límites de palabra: 'gratisimo' no es 'gratis'... pero 'gratis.' sí", () => {
    assert.equal(containsWord("Es gratuito", "gratis"), false);
    assert.equal(containsWord("¡Todo gratis.", "gratis"), true);
  });

  test("falta el dato obligatorio o trae otro teléfono", () => {
    assert.ok(codes(checkGuardrails(profile(), { text: "Hola" })).includes("falta_dato_obligatorio"));
    const otro = checkGuardrails(profile(), { text: `Llama al 33 1234 5678 o al ${PHONE}` });
    assert.ok(codes(otro).includes("telefono_distinto"));
    assert.equal(hasRequiredData("Tel. 3318013015", PHONE), true, "compara teléfonos por dígitos");
  });

  test("largo por red: X 280 es grave; Facebook no", () => {
    const text = `${"a".repeat(300)} ${PHONE}`;
    const r = checkGuardrails(profile(), { text, platforms: ["x", "facebook"] });
    const largo = r.issues.filter((i) => i.code === "largo_excedido");
    assert.equal(largo.length, 1);
    assert.equal(largo[0].platform, "x");
  });

  test("hashtags: aviso sobre lo recomendado, grave sobre el máximo de la red", () => {
    const seis = `Hola ${PHONE} #a #b #c #d #e #f`;
    const aviso = checkGuardrails(profile(), { text: seis, platforms: ["instagram"] });
    assert.deepEqual(aviso.issues.map((i) => [i.code, i.severity]), [["demasiados_hashtags", "aviso"]]);
    const treintaYUno = `Hola ${PHONE} ${Array.from({ length: 31 }, (_, i) => `#t${i}`).join(" ")}`;
    const grave = checkGuardrails(profile(), { text: treintaYUno, platforms: ["instagram"] });
    assert.equal(grave.blocking, true);
    assert.equal(extractHashtags("#Uno #dos_2 #Ñandú").length, 3);
  });

  test("link en Instagram: aviso (no clicable)", () => {
    const r = checkGuardrails(profile(), { text: `Visita https://ndg.mx ${PHONE}`, platforms: ["instagram"] });
    assert.deepEqual(codes(r), ["enlace_no_clicable"]);
    assert.equal(r.blocking, false);
    assert.equal(r.score, 9);
  });

  test("aviso de IA: grave solo si la marca lo exige y el texto es de IA", () => {
    const p = profile({ ai_disclosure_required: true, ai_disclosure_text: "Hecho con apoyo de IA." });
    const ia = checkGuardrails(p, { text: `Hola ${PHONE}`, ai_generated: true });
    assert.ok(codes(ia).includes("falta_aviso_ia"));
    const humano = checkGuardrails(p, { text: `Hola ${PHONE}`, ai_generated: false });
    assert.ok(!codes(humano).includes("falta_aviso_ia"));
    const conAviso = checkGuardrails(p, { text: `Hola ${PHONE}\nHecho con apoyo de IA.`, ai_generated: true });
    assert.equal(conAviso.blocking, false);
  });

  test("marcadores de plantilla y emojis no permitidos", () => {
    const r = checkGuardrails(profile({ emojis: false }), { text: `🔥 [Agrega aquí el dato] ${PHONE}` });
    assert.ok(codes(r).includes("marcador_pendiente"));
    assert.ok(codes(r).includes("emojis_no_permitidos"));
    assert.equal(r.score, 10 - 4 - 1);
  });

  test("el puntaje nunca baja de 0", () => {
    const r = checkGuardrails(profile(), { text: "gratis precio de planta [agrega] 33 9999 8888" });
    assert.equal(r.score, 0);
  });
});

describe("normalizeProfile", () => {
  test("limpia listas, hashtags, ventanas y frecuencia", () => {
    const p = normalizeProfile(
      {
        pillars: "SEO local, Sitios que venden\nCasos",
        banned_words: ["Gratis", "gratis", ""],
        base_hashtags: ["ndg", "#SEO"],
        max_hashtags: 99,
        timezone: "Marte/Olimpo",
        posting_windows: { instagram: [{ days: [1, 2, 9], start: "09:00", end: "13:00" }, { days: [1], start: "14:00", end: "10:00" }] },
        frequency: { instagram: 4, tiktok: 50, inventada: 3 },
      },
      defaultProfile("b")
    );
    assert.deepEqual(p.pillars, ["SEO local", "Sitios que venden", "Casos"]);
    assert.deepEqual(p.banned_words, ["gratis"]);
    assert.deepEqual(p.base_hashtags, ["#ndg", "#SEO"]);
    assert.equal(p.max_hashtags, null, "fuera de 0-30 se ignora");
    assert.equal(p.timezone, "America/Mexico_City");
    assert.deepEqual(p.posting_windows.instagram, [{ days: [1, 2], start: "09:00", end: "13:00" }]);
    assert.equal(p.frequency.instagram, 4);
    assert.equal(p.frequency.tiktok, 21, "tope de 21 por semana");
    assert.equal((p.frequency as Record<string, number>).inventada, undefined);
  });
});

describe("finalizeVariant", () => {
  test("agrega CTA, dato obligatorio, aviso de IA y hashtags base hasta el límite", () => {
    const p = profile({ base_hashtags: ["ndg", "seo"], ai_disclosure_required: true });
    const text = finalizeVariant(p, "instagram", { text: "Tu sitio puede vender más.\n#viejo", hashtags: ["#Web", "#Extra1", "#Extra2", "#Extra3"], cta: "Escríbenos" });
    assert.ok(text.includes("Escríbenos"));
    assert.ok(text.includes(PHONE));
    assert.ok(text.includes(p.ai_disclosure_text));
    assert.ok(!text.includes("#viejo"), "quita el bloque de hashtags que traía el modelo");
    assert.equal(extractHashtags(text).length, 5, "IG: 5 recomendados");
    assert.equal(checkGuardrails(p, { text, platforms: ["instagram"], ai_generated: true }).blocking, false);
  });

  test("recorta al largo de X sin perder el dato obligatorio", () => {
    const text = finalizeVariant(profile(), "x", { text: "a".repeat(400), cta: "" });
    assert.ok(text.length <= 280);
    assert.ok(text.includes(PHONE));
  });

  test("sin emojis si la marca no los usa", () => {
    const text = finalizeVariant(profile({ emojis: false }), "facebook", { text: "Hola 🔥 equipo" });
    assert.ok(!text.includes("🔥"));
    assert.ok(text.includes(`Tel. ${PHONE}`));
  });

  test("hashtagFrom quita acentos y junta palabras", () => {
    assert.equal(hashtagFrom("Educación financiera"), "#EducacionFinanciera");
  });
});
