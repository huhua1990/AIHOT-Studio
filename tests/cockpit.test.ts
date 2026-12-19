import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { aggregateCockpitTotals, collectSceneMetrics } from "../apps/control-api/src/cockpit.ts";
import { createControlServer } from "../apps/control-api/src/server.ts";

describe("cockpit metrics", () => {
  it("collects scene metrics, gracefully falls back on error, and aggregates totals", async () => {
    const okMetrics = await collectSceneMetrics(
      "ai",
      "postgres://aihot:aihot@127.0.0.1:5432/aihot_ai",
      undefined,
      async () =>
        JSON.stringify({
          articlesTotal: 200,
          articles24h: 100,
          selectedTotal: 40,
          selected24h: 25,
          storiesTotal: 60,
          enabledSources: 18,
          failingSources: 1,
          latestDailyKey: "2026-12-19",
          latestDailyAt: "2026-12-19T00:00:00Z",
          llmCalls24h: 320,
          llmCost24h: 1.2345,
          llmCurrency: "USD",
        }),
    );

    const errMetrics = await collectSceneMetrics(
      "nba",
      "postgres://aihot:aihot@127.0.0.1:5432/aihot_nba",
      undefined,
      async () => {
        throw new Error("DB unreachable");
      },
    );

    assert.equal(okMetrics.available, true);
    assert.equal(okMetrics.articles24h, 100);
    assert.equal(errMetrics.available, false);
    assert.match(errMetrics.error ?? "", /DB unreachable/);

    const totals = aggregateCockpitTotals([okMetrics, errMetrics], 1);
    assert.equal(totals.sceneCount, 2);
    assert.equal(totals.onlineScenes, 1);
    assert.equal(totals.articles24h, 100);
    assert.equal(totals.selected24h, 25);
    assert.equal(totals.selectRate24h, 25);
    assert.equal(totals.llmCalls24h, 320);
    assert.equal(totals.llmCost24h, 1.2345);
    assert.equal(totals.failingSources, 1);
  });

  it("exposes GET /api/studio/v1/cockpit on control-api", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "aihot-studio-cockpit-"));
    const registryDir = path.resolve("registry/modules");
    const { app } = await createControlServer({ dataDir: tmp, registryDir });
    try {
      await app.inject({
        method: "POST",
        url: "/api/studio/v1/scenes",
        payload: { mode: "template", sceneId: "demo", domain: "demo.local", name: "Demo", subject: "科技" },
      });

      const res = await app.inject({ method: "GET", url: "/api/studio/v1/cockpit" });
      assert.equal(res.statusCode, 200);
      const body = res.json();
      assert.equal(body.totals.sceneCount, 1);
      assert.equal(body.scenes[0].sceneId, "demo");
      assert.equal(body.scenes[0].available, false);
    } finally {
      await app.close();
      await rm(tmp, { recursive: true, force: true });
    }
  });
});
