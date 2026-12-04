// Planeación del autopiloto, huecos del calendario, reportes y reciclaje
// (funciones puras). Correr con: npm test

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { planSlots, suggestGaps, targetCount } from "../lib/autopilot";
import { computeBestTimes } from "../lib/best-times";
import { defaultProfile, normalizeProfile } from "../lib/brand-profile";
import { specialDatesBetween } from "../lib/fechas-mx";
import { findRecycleCandidates } from "../lib/recycle";
import { buildReport, periodRange, reportToMarkdown } from "../lib/reports";
import { localParts } from "../lib/tz";
import type { Platform } from "../lib/types";

const TZ = "America/Mexico_City";
const NOW = "2026-12-04T18:00:00.000Z"; // viernes 4 dic, 12:00 en CDMX
const profile = normalizeProfile(
  { pillars: ["SEO local", "Casos", "Detrás de cámaras"], frequency: { instagram: 3, facebook: 2, x: 0 } },
  defaultProfile("b")
);
const best = (platforms: Platform[]) =>
  Object.fromEntries(platforms.map((p) => [p, computeBestTimes([], p, { tz: TZ })]));

describe("planSlots", () => {
  test("cantidad por red según la frecuencia; X con 0 no lleva nada", () => {
    const plan = planSlots({
      startDate: "2026-12-07", days: 7, platforms: ["instagram", "facebook", "x"], profile,
      bestTimes: best(["instagram", "facebook", "x"]), specialDates: [], occupied: [], nowIso: NOW,
    });
    const by = (p: Platform) => plan.filter((s) => s.platform === p).length;
    assert.deepEqual([by("instagram"), by("facebook"), by("x")], [3, 2, 0]);
    assert.equal(targetCount(3, 3), 1);
    assert.equal(targetCount(0, 7), 0);
  });

  test("horas buenas, días separados, pilares en rotación y orden cronológico", () => {
    const plan = planSlots({
      startDate: "2026-12-07", days: 7, platforms: ["instagram"], profile,
      bestTimes: best(["instagram"]), specialDates: [], occupied: [], nowIso: NOW,
    });
    const days = plan.map((s) => s.date);
    for (let i = 1; i < days.length; i++) {
      assert.ok(Date.parse(days[i]) - Date.parse(days[i - 1]) > 86_400_000, `días pegados: ${days}`);
    }
    for (const s of plan) {
      const local = localParts(s.at, TZ);
      assert.equal(local.ymd, s.date);
      assert.equal(local.hour, s.hour);
      assert.ok(s.hour >= 7 && s.hour <= 22);
    }
    assert.equal(new Set(plan.map((s) => s.pillar)).size, 3, "no repite pilar seguido");
    assert.deepEqual(plan.map((s) => s.slot), [1, 2, 3]);
    assert.ok(plan.every((s, i) => i === 0 || plan[i - 1].at <= s.at));
  });

  test("salta días ocupados y horarios pasados", () => {
    const plan = planSlots({
      startDate: "2026-12-04", days: 2, platforms: ["instagram"], profile,
      bestTimes: best(["instagram"]), specialDates: [], occupied: ["instagram|2026-12-05"], nowIso: "2026-12-05T05:00:00.000Z",
      counts: { instagram: 2 },
    });
    assert.equal(plan.length, 0, "el 4 ya pasó y el 5 está ocupado");
  });

  test("las fechas especiales suben de prioridad y quedan en el slot", () => {
    const special = specialDatesBetween("2026-12-07", "2026-12-13");
    const plan = planSlots({
      startDate: "2026-12-07", days: 7, platforms: ["facebook"], profile,
      bestTimes: best(["facebook"]), specialDates: special, occupied: [], nowIso: NOW, counts: { facebook: 1 },
    });
    assert.equal(plan[0].date, "2026-12-12");
    assert.match(plan[0].special?.name ?? "", /Guadalupe/);
  });
});

describe("suggestGaps", () => {
  test("propone lo que falta para la frecuencia, semana por semana", () => {
    const posts = [
      { brand_id: "b", platforms: ["instagram" as Platform], at: "2026-12-08T17:00:00.000Z" },
      { brand_id: "b", platforms: ["instagram" as Platform], at: "2026-12-10T17:00:00.000Z" },
    ];
    const gaps = suggestGaps({
      brandId: "b", profile, from: "2026-12-07", to: "2026-12-13", posts,
      bestTimes: best(["instagram", "facebook"]), platforms: ["instagram", "facebook"], nowIso: NOW,
    });
    assert.equal(gaps.filter((g) => g.platform === "instagram").length, 1);
    assert.equal(gaps.filter((g) => g.platform === "facebook").length, 2);
    assert.ok(!gaps.some((g) => g.platform === "instagram" && ["2026-12-08", "2026-12-10"].includes(g.date)));
    assert.match(gaps[0].reason, /frecuencia objetivo/);
  });
});

describe("reportes", () => {
  test("periodo, números de la última foto, acciones y markdown", () => {
    const range = periodRange("semana", "2026-12-04");
    assert.deepEqual([range.from, range.to, range.days], ["2026-11-27", "2026-12-03", 7]);
    const snap = (date: string, followers: number, reach: number) => ({
      platform: "instagram", date, followers, reach, impressions: reach * 2, clicks: 10, spend_mxn: null,
    });
    const r = buildReport({
      brand: { id: "b", name: "Finple" },
      profile,
      range,
      platforms: ["instagram"],
      snapshots: [snap("2026-11-20", 1000, 5000), snap("2026-11-30", 1040, 6000), snap("2026-12-03", 1050, 6500)],
      published: [{ id: "p1", platforms: ["instagram"], published_at: "2026-12-01T17:00:00.000Z", text: "Tip de ahorro" }],
      performance: [{ post_id: "p1", platform: "instagram", at: "2026-12-01T17:00:00.000Z", value: 6500, relative: 1.3 }],
      bestTimes: best(["instagram"]),
      draftsWaiting: 4,
      inboxHighPriority: 2,
      recycleCount: 1,
    });
    const ig = r.platforms[0];
    assert.deepEqual([ig.followers, ig.followers_delta, ig.reach, ig.reach_prev, ig.posts_published, ig.posts_target], [1050, 50, 6500, 5000, 1, 3]);
    assert.equal(r.best_posts[0].id, "p1");
    assert.ok(r.actions.some((a) => a.includes("Autopiloto")));
    assert.ok(r.actions.some((a) => a.includes("4 borradores")));
    const md = reportToMarkdown({ ...r, summary: "Creció 50 seguidores.", generated_by: { provider: "plantilla", model: "plantillas-v1" } });
    assert.ok(md.startsWith("# Reporte semanal: Finple"));
    assert.ok(md.includes("| Instagram | 1,050 | +50 |"));
  });
});

describe("reciclaje", () => {
  test("más de 60 días, arriba del promedio y no reciclado antes", () => {
    const posts = ["a", "b", "c", "d", "e"].map((id, i) => ({
      id, platforms: ["instagram" as Platform], published_at: `2026-0${i + 5}-10T17:00:00.000Z`, text: `post ${id}`,
    }));
    const perf = posts.map((p, i) => ({ post_id: p.id, platform: "instagram" as Platform, at: p.published_at, value: [100, 500, 120, 90, 800][i], relative: 1 }));
    const c = findRecycleCandidates(perf, posts, ["e"], NOW);
    // e está reciclado; b (500) arriba del promedio (322); e es reciente de todos modos (sep).
    assert.deepEqual(c.map((x) => x.post_id), ["b"]);
    assert.ok(c[0].age_days > 60);
    assert.ok(c[0].vs_average > 1);
    assert.equal(findRecycleCandidates(perf.slice(0, 2), posts, [], NOW).length, 0, "con menos de 3 medidos no hay promedio");
  });
});
