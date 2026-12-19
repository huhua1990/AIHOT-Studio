import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readlink, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { ReleaseApplier } from "../apps/sidecar/src/apply.ts";
import type { BuildContext, RuntimeExecutor } from "../apps/sidecar/src/docker.ts";
import { ControlPlaneClient, SidecarWatcher } from "../apps/sidecar/src/watcher.ts";
import { createControlServer } from "../apps/control-api/src/server.ts";
import type { SerializedSceneBundle } from "../apps/control-api/src/store/types.ts";

const REGISTRY_DIR = path.resolve(import.meta.dirname, "..", "registry", "modules");
const AIHOT_REPO = "/Users/huhua/study/ai/AIHOT";

describe("control-api + real sidecar end-to-end", () => {
  it("supports template, clone, extract, optimistic lock, secret masking, live SSE publish (L3->L1), and rollback", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "aihot-studio-cp-"));
    const dataDir = path.join(tmp, "studio-data");
    const sceneDir = path.join(tmp, "scene-demo");
    const { app } = await createControlServer({ dataDir, registryDir: REGISTRY_DIR });

    await app.listen({ host: "127.0.0.1", port: 0 });
    const addr = app.server.address();
    assert.ok(addr && typeof addr === "object");
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const api = async <T>(url: string, init?: RequestInit): Promise<{ status: number; body: T }> => {
      const res = await fetch(`${baseUrl}${url}`, {
        ...init,
        headers: {
          ...(init?.body ? { "Content-Type": "application/json" } : {}),
          ...init?.headers,
        },
      });
      return { status: res.status, body: (await res.json()) as T };
    };

    const runtimeEvents: string[] = [];
    const runtime: RuntimeExecutor = {
      async runWebBuild(ctx: BuildContext) {
        runtimeEvents.push(`build:${ctx.requiresNameplates ? "np" : "web"}`);
        await mkdir(path.join(ctx.releaseDir, "web-build"), { recursive: true });
        await writeFile(path.join(ctx.releaseDir, "web-build", "app.js"), "// built\n", "utf8");
      },
      async runMigrate() {
        runtimeEvents.push("migrate");
      },
      async restartApi() {
        runtimeEvents.push("restartApi");
      },
      async drainRestartWorker() {
        runtimeEvents.push("drainRestartWorker");
      },
      async reloadCaddy(domain: string) {
        runtimeEvents.push(`reloadCaddy:${domain}`);
      },
    };

    let watcher: SidecarWatcher | null = null;

    try {
      // 1. Modules catalog
      const mods = await api<{ modules: Array<{ name: string }> }>("/api/studio/v1/modules");
      assert.equal(mods.status, 200);
      assert.ok(mods.body.modules.some((m) => m.name === "leaderboard"));

      // 2. Create template scene
      const created = await api<{ scene: { id: string }; sidecarToken: string; revision: number }>(
        "/api/studio/v1/scenes",
        {
          method: "POST",
          body: JSON.stringify({
            mode: "template",
            sceneId: "demo",
            domain: "demo.example.com",
            name: "律界HOT",
            subject: "法律",
          }),
        },
      );
      assert.equal(created.status, 201);
      const token = created.body.sidecarToken;

      // 3. Clone scene
      const cloned = await api<{ scene: { id: string } }>("/api/studio/v1/scenes", {
        method: "POST",
        body: JSON.stringify({
          mode: "clone",
          sourceSceneId: "demo",
          sceneId: "demo-copy",
          domain: "copy.example.com",
          name: "律界精选",
        }),
      });
      assert.equal(cloned.status, 201);

      // 4. Optional extract from real AIHOT dev branch
      if (existsSync(path.join(AIHOT_REPO, ".git"))) {
        const extracted = await api<{ scene: { id: string }; validation: { ok: boolean } }>(
          "/api/studio/v1/scenes",
          {
            method: "POST",
            body: JSON.stringify({
              mode: "extract",
              repoPath: AIHOT_REPO,
              ref: "dev",
              sceneId: "ai-dev",
              domain: "ai.example.com",
            }),
          },
        );
        assert.equal(extracted.status, 201);
        assert.equal(extracted.body.validation.ok, true);
      }

      // 5. Encrypted secrets never leak plaintext
      const putSec = await api<{ key: string; maskedPreview: string }>("/api/studio/v1/scenes/demo/secrets/LLM_API_KEY", {
        method: "PUT",
        body: JSON.stringify({ value: "sk-super-secret-value-9988" }),
      });
      assert.equal(putSec.status, 200);
      assert.ok(!putSec.body.maskedPreview.includes("super-secret"));

      const listSec = await api<{ secrets: Array<{ key: string; maskedPreview: string }> }>(
        "/api/studio/v1/scenes/demo/secrets",
      );
      assert.equal(listSec.body.secrets.length, 1);
      assert.ok(!JSON.stringify(listSec.body).includes("super-secret"));

      // 6. Unauthorized sidecar request rejected
      const badAuth = await fetch(`${baseUrl}/api/sidecar/v1/scenes/demo/target`, {
        headers: { Authorization: "Bearer wrong-token" },
      });
      assert.equal(badAuth.status, 401);

      // 7. Start REAL Phase 2 SidecarWatcher connected to control-api
      const client = new ControlPlaneClient({ baseUrl, sceneId: "demo", token });
      const applier = new ReleaseApplier({
        sceneDir,
        keepReleases: 5,
        downloadBundle: (t) => client.downloadBundle(t),
        reportStatus: (r) => client.reportStatus(r),
        runtime,
        sourceSync: {
          async sync(sources) {
            runtimeEvents.push(`sync:${sources.length}`);
            return { inserted: sources.length, updated: 0, paused: 0, unchanged: 0 };
          },
        },
      });
      watcher = new SidecarWatcher({ client, applier, pollIntervalMs: 60_000, reconnectDelayMs: 500 });
      watcher.start();
      await new Promise((r) => setTimeout(r, 80));

      // 8. Publish v1 (L3) -> SSE pushes to sidecar -> applies automatically
      const pub1 = await api<{ release: { id: string; version: number; diffLevel: string } }>(
        "/api/studio/v1/scenes/demo/publish",
        { method: "POST", body: JSON.stringify({ note: "initial" }) },
      );
      assert.equal(pub1.status, 201);
      assert.equal(pub1.body.release.version, 1);

      const waitApplied = async (targetVersion: number) => {
        const deadline = Date.now() + 4_000;
        while (Date.now() < deadline) {
          const detail = await api<{ heartbeat: { appliedVersion: number; phase: string } | null }>(
            "/api/studio/v1/scenes/demo",
          );
          if (detail.body.heartbeat?.appliedVersion === targetVersion && detail.body.heartbeat.phase === "applied") {
            return;
          }
          await new Promise((r) => setTimeout(r, 40));
        }
        throw new Error(`Timed out waiting for sidecar applied v${targetVersion}`);
      };

      await waitApplied(1);
      assert.equal(await readlink(path.join(sceneDir, "current")), "releases/v1");
      assert.ok(runtimeEvents.includes("restartApi"));
      assert.ok(runtimeEvents.includes("drainRestartWorker"));

      // 9. Optimistic locking conflict check (409)
      const detail = await api<{ draft: { revision: number; bundle: SerializedSceneBundle } }>(
        "/api/studio/v1/scenes/demo",
      );
      const conflict = await api("/api/studio/v1/scenes/demo/draft", {
        method: "PUT",
        body: JSON.stringify({ expectedRevision: detail.body.draft.revision + 99, bundle: detail.body.draft.bundle }),
      });
      assert.equal(conflict.status, 409);

      // 10. Validation blocks publish when prompt include is broken
      const brokenBundle = structuredClone(detail.body.draft.bundle);
      brokenBundle.prompts.prefilter = "broken {{> does_not_exist}}";
      const savedBad = await api<{ revision: number; validation: { ok: boolean } }>(
        "/api/studio/v1/scenes/demo/draft",
        {
          method: "PUT",
          body: JSON.stringify({ expectedRevision: detail.body.draft.revision, bundle: brokenBundle }),
        },
      );
      assert.equal(savedBad.status, 200);
      assert.equal(savedBad.body.validation.ok, false);
      const blockedPub = await api("/api/studio/v1/scenes/demo/publish", { method: "POST", body: "{}" });
      assert.equal(blockedPub.status, 422);

      // 11. Restore prompt & add a source -> L1 release (0 restarts!)
      const fixedBundle = structuredClone(detail.body.draft.bundle);
      fixedBundle.sources.sources.push({
        id: "rss-law-1",
        name: "Law Blog",
        kind: "rss",
        config: { feedUrl: "https://law.example.com/rss" },
        tier: "T1",
        participation_mode: "editorial",
      });
      const savedOk = await api<{ diff: { level: string } }>("/api/studio/v1/scenes/demo/draft", {
        method: "PUT",
        body: JSON.stringify({ expectedRevision: savedBad.body.revision, bundle: fixedBundle }),
      });
      assert.equal(savedOk.status, 200);
      assert.equal(savedOk.body.diff.level, "L1");

      runtimeEvents.length = 0;
      const pub2 = await api<{ release: { id: string; version: number; diffLevel: string } }>(
        "/api/studio/v1/scenes/demo/publish",
        { method: "POST", body: JSON.stringify({ note: "add source" }) },
      );
      assert.equal(pub2.status, 201);
      assert.equal(pub2.body.release.diffLevel, "L1");
      await waitApplied(2);
      assert.deepEqual(runtimeEvents, ["sync:1"]); // L1: zero build, zero restart!

      // 12. Rollback to cached v1
      runtimeEvents.length = 0;
      const rb = await api("/api/studio/v1/scenes/demo/rollback", {
        method: "POST",
        body: JSON.stringify({ releaseId: pub1.body.release.id }),
      });
      assert.equal(rb.status, 200);
      await waitApplied(1);
      assert.equal(await readlink(path.join(sceneDir, "current")), "releases/v1");
      assert.deepEqual(runtimeEvents, ["sync:0"]); // rollback L1 from cache!
    } finally {
      if (watcher) await watcher.stop();
      await app.close();
      await rm(tmp, { recursive: true, force: true });
    }
  });
});
