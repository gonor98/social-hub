// Migración a Graph API v27: versión única y métricas nuevas (views).

import { afterEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { metaGraphBase, metaGraphVersion } from "../lib/meta-graph";
import {
  fetchInstagramInsights,
  fetchMetaPageInsights,
  insightRange,
  sumInsightValues,
} from "../lib/analytics/meta";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  delete process.env.META_GRAPH_VERSION;
});

function mockFetch(responses: Record<string, unknown>, seen: string[]) {
  globalThis.fetch = (async (input: string | URL) => {
    const url = String(input);
    seen.push(url);
    const key = Object.keys(responses).find((k) => url.includes(k));
    return new Response(JSON.stringify(key ? responses[key] : {}), { status: 200 });
  }) as typeof fetch;
}

describe("Graph API v27", () => {
  test("usa v27.0 por defecto y acepta META_GRAPH_VERSION válida", () => {
    assert.equal(metaGraphVersion(), "v27.0");
    assert.equal(metaGraphBase(), "https://graph.facebook.com/v27.0");
    process.env.META_GRAPH_VERSION = "v28.0";
    assert.equal(metaGraphVersion(), "v28.0");
    process.env.META_GRAPH_VERSION = "latest; drop";
    assert.equal(metaGraphVersion(), "v27.0");
  });

  test("suma series diarias y toma total_value", () => {
    assert.equal(sumInsightValues([{ name: "a", values: [{ value: 2 }, { value: 3 }] }], "a"), 5);
    assert.equal(sumInsightValues([{ name: "views", total_value: { value: 40 } }], "views"), 40);
    assert.equal(sumInsightValues([], "views"), null);
  });

  test("rango de IG: máximo 30 días", () => {
    const now = Date.UTC(2026, 11, 4);
    const r = insightRange(90, now);
    assert.equal(r.until - r.since, 30 * 86400);
  });

  test("página: page_media_view y page_total_media_view_unique, sin métricas eliminadas", async () => {
    const seen: string[] = [];
    mockFetch(
      {
        "/insights": {
          data: [
            { name: "page_media_view", values: [{ value: 10 }, { value: 5 }] },
            { name: "page_total_media_view_unique", values: [{ value: 7 }] },
          ],
        },
        "fields=followers_count": { followers_count: 120, fan_count: 99 },
      },
      seen
    );
    const m = await fetchMetaPageInsights("123", "tok", 30);
    assert.deepEqual([m.impressions, m.reach, m.followers], [15, 7, 120]);
    assert.ok(seen.every((u) => u.startsWith("https://graph.facebook.com/v27.0/")));
    assert.ok(!seen.some((u) => /page_impressions|page_reach/.test(u)));
  });

  test("Instagram: views, reach y profile_links_taps con total_value", async () => {
    const seen: string[] = [];
    mockFetch(
      {
        "/insights": {
          data: [
            { name: "reach", total_value: { value: 50 } },
            { name: "views", total_value: { value: 80 } },
            { name: "profile_links_taps", total_value: { value: 4 } },
          ],
        },
        "fields=followers_count": { followers_count: 300 },
      },
      seen
    );
    const m = await fetchInstagramInsights("17841", "tok", 30);
    assert.deepEqual([m.reach, m.impressions, m.clicks, m.followers], [50, 80, 4, 300]);
    const insightsUrl = seen.find((u) => u.includes("/insights"))!;
    assert.match(insightsUrl, /metric_type=total_value/);
    assert.ok(!/impressions|profile_views/.test(insightsUrl));
  });
});
