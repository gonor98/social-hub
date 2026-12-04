// Mejores horas (lib/best-times.ts), zona horaria (lib/tz.ts) y fechas
// especiales de México (lib/fechas-mx.ts). Correr con: npm test

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  bestHourFor,
  computeBestTimes,
  dayScore,
  DEFAULT_BEST_TIMES,
  observationsFromHistory,
  postPerformance,
  type Observation,
} from "../lib/best-times";
import { specialDatesBetween } from "../lib/fechas-mx";
import { addDays, localParts, weekdayOf, zonedToUtcIso } from "../lib/tz";

const TZ = "America/Mexico_City";

describe("tz", () => {
  test("hora local de México y vuelta a UTC (UTC-6, sin horario de verano)", () => {
    assert.equal(zonedToUtcIso("2026-12-09", 11, 0, TZ), "2026-12-09T17:00:00.000Z");
    const p = localParts("2026-12-09T17:00:00.000Z", TZ);
    assert.equal(p.ymd, "2026-12-09");
    assert.equal(p.hour, 11);
    assert.equal(p.weekday, 3);
    assert.equal(weekdayOf("2026-12-09"), 3);
    assert.equal(addDays("2026-12-30", 3), "2027-01-02");
  });
});

describe("computeBestTimes", () => {
  test("sin datos: horarios por defecto documentados", () => {
    const r = computeBestTimes([], "instagram", { tz: TZ });
    assert.equal(r.source, "por_defecto");
    assert.equal(r.sample, 0);
    const [d, h] = DEFAULT_BEST_TIMES.instagram[0];
    assert.deepEqual([r.slots[0].weekday, r.slots[0].hour], [d, h]);
    assert.equal(r.days.length, 7);
    assert.match(r.note, /por defecto/);
  });

  test("con muchos datos propios manda lo propio", () => {
    // 25 posts el sábado a las 20 h (local) con desempeño 3× la mediana.
    const obs: Observation[] = Array.from({ length: 25 }, (_, i) => ({
      platform: "instagram",
      at: zonedToUtcIso(addDays("2026-06-06", i * 7), 20, 0, TZ),
      score: 3,
    }));
    const r = computeBestTimes(obs, "instagram", { tz: TZ });
    assert.equal(r.source, "propio");
    assert.deepEqual([r.slots[0].weekday, r.slots[0].hour, r.slots[0].samples], [6, 20, 25]);
    assert.equal(bestHourFor(r, 6), 20);
  });

  test("pocos datos: se mezclan con el valor por defecto (no gana un solo post)", () => {
    const obs: Observation[] = [{ platform: "instagram", at: zonedToUtcIso("2026-06-06", 20, 0, TZ), score: 1.5 }];
    const r = computeBestTimes(obs, "instagram", { tz: TZ });
    assert.equal(r.source, "mezcla");
    const sat20 = r.slots.find((s) => s.weekday === 6 && s.hour === 20);
    assert.ok(!sat20 || sat20.score < 1.35, "1 post con 1.5 no supera al mejor por defecto");
  });

  test("respeta las ventanas de publicación de la marca", () => {
    const r = computeBestTimes([], "facebook", {
      tz: TZ,
      windows: [{ days: [1, 2, 3, 4, 5], start: "14:00", end: "18:00" }],
    });
    assert.ok(r.slots.every((s) => s.hour >= 14 && s.hour < 18 && s.weekday >= 1 && s.weekday <= 5));
    assert.equal(dayScore(r, 0), 0, "domingo fuera de ventana");
  });
});

describe("postPerformance", () => {
  test("usa la foto del día (o del siguiente) entre la mediana de la red", () => {
    const perf = postPerformance(
      [
        { id: "a", platforms: ["instagram"], published_at: "2026-10-01T17:00:00.000Z" },
        { id: "b", platforms: ["instagram"], published_at: "2026-10-03T23:00:00.000Z" },
        { id: "c", platforms: ["facebook"], published_at: "2026-10-01T17:00:00.000Z" },
      ],
      [
        { platform: "instagram", date: "2026-10-01", reach: 300, impressions: null },
        { platform: "instagram", date: "2026-10-02", reach: 100, impressions: null },
        { platform: "instagram", date: "2026-10-04", reach: 100, impressions: null },
      ]
    );
    assert.deepEqual(perf.map((p) => [p.post_id, p.relative]), [["a", 3], ["b", 1]]);
    assert.equal(observationsFromHistory([], []).length, 0);
  });
});

describe("fechas especiales de México", () => {
  test("Buen Fin 2026 y Día de Muertos", () => {
    const nov = specialDatesBetween("2026-11-01", "2026-11-30").map((d) => [d.date, d.name]);
    assert.ok(nov.some(([d, n]) => d === "2026-11-02" && /Muertos/.test(n)));
    assert.ok(nov.some(([d, n]) => d === "2026-11-13" && /Buen Fin/.test(n)), JSON.stringify(nov));
    assert.ok(nov.some(([d, n]) => d === "2026-11-16" && /Revoluci/.test(n)));
  });

  test("diciembre trae Guadalupe y Navidad", () => {
    const dic = specialDatesBetween("2026-12-01", "2026-12-31").map((d) => d.date);
    assert.ok(dic.includes("2026-12-12"));
    assert.ok(dic.includes("2026-12-24") || dic.includes("2026-12-25"));
  });
});
