import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { allocateScenePort, buildSceneDatabaseUrl, deriveSceneDbName } from "../apps/control-api/src/runtime-supervisor.ts";
import { createControlServer } from "../apps/control-api/src/server.ts";

describe("runtime-supervisor helpers", () => {
  it("derives safe database names and allocates unused ports", () => {
    assert.equal(deriveSceneDbName("ai"), "aihot_ai");
    assert.equal(deriveSceneDbName("law-news"), "aihot_law_news");
    assert.equal(buildSceneDatabaseUrl("postgres://aihot:pass@127.0.0.1:5432/postgres", "aihot_ai"), "postgres://aihot:pass@127.0.0.1:5432/aihot_ai");

    assert.equal(allocateScenePort([], 3001), 3001);
    assert.equal(allocateScenePort([3001, 3002], 3001), 3003);
    assert.equal(allocateScenePort([3001, 3003], 3001), 3002);
  });
});

describe("control-api runtime lifecycle routes", () => {
  it("persists local automation host fields and supports worker/stop endpoints", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "aihot-studio-sup-"));
    const registryDir = path.resolve("registry/modules");
    const { app } = await createControlServer({ dataDir: tmp, registryDir });
    try {
      // Save local host automation fields
      const hostRes = await app.inject({
        method: "POST",
        url: "/api/studio/v1/hosts",
        payload: {
          id: "local",
          label: "本机开发环境",
          kind: "local",
          runtimeMode: "local",
          scenesRoot: path.join(tmp, "scenes"),
          engineRepoPath: "/Users/huhua/study/ai/AIHOT",
          engineRef: "dev",
          pgAdminUrl: "postgres://aihot:aihot@127.0.0.1:5432",
          pgContainer: "aihot-dev-db",
          portRangeStart: 3010,
        },
      });
      assert.equal(hostRes.statusCode, 200);
      const savedHost = hostRes.json().host;
      assert.equal(savedHost.runtimeMode, "local");
      assert.equal(savedHost.engineRepoPath, "/Users/huhua/study/ai/AIHOT");
      assert.equal(savedHost.portRangeStart, 3010);

      // Create template scene
      const createRes = await app.inject({
        method: "POST",
        url: "/api/studio/v1/scenes",
        payload: { mode: "template", sceneId: "demo", domain: "demo.local", name: "Demo", subject: "科技" },
      });
      assert.equal(createRes.statusCode, 201);

      // Toggle worker preference (not running yet -> restarted: false)
      const workerRes = await app.inject({
        method: "POST",
        url: "/api/studio/v1/scenes/demo/worker",
        payload: { enabled: true },
      });
      assert.equal(workerRes.statusCode, 200);
      assert.equal(workerRes.json().workerEnabled, true);
      assert.equal(workerRes.json().restarted, false);

      // Stop updates heartbeat phase to stopped
      const stopRes = await app.inject({
        method: "POST",
        url: "/api/studio/v1/scenes/demo/stop",
      });
      assert.equal(stopRes.statusCode, 200);

      const listRes = await app.inject({ method: "GET", url: "/api/studio/v1/scenes" });
      assert.equal(listRes.statusCode, 200);
      const scene = listRes.json().scenes.find((s: { id: string }) => s.id === "demo");
      assert.equal(scene.heartbeat.phase, "stopped");
      assert.equal(scene.managedState, "stopped");
    } finally {
      await app.close();
      await rm(tmp, { recursive: true, force: true });
    }
  });
});
