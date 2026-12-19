import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readlink, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { promisify } from "node:util";
import { computeDirHashes, computeManifestHash, sha256Buffer, stableStringify, type ReleaseMeta } from "@aihot-studio/bundle-schema";
import type { ReleaseTarget, SidecarStatusReport } from "@aihot-studio/protocol";
import { ReleaseApplier } from "../apps/sidecar/src/apply.ts";
import type { BuildContext, RuntimeExecutor } from "../apps/sidecar/src/docker.ts";
import { readSidecarState } from "../apps/sidecar/src/storage.ts";
import { ControlPlaneClient, SidecarWatcher } from "../apps/sidecar/src/watcher.ts";

const execFileAsync = promisify(execFile);

interface FixtureBundle {
  tarball: Buffer;
  bundleSha256: string;
  meta: ReleaseMeta;
}

async function buildReleaseTarball(
  sceneId: string,
  engineVersion: string,
  enabledModules: string[],
  files: Record<string, string>,
): Promise<FixtureBundle> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "aihot-sidecar-fixture-"));
  const tarPath = path.join(dir, "..", `fixture-${Date.now()}-${Math.random().toString(16).slice(2)}.tar.gz`);
  try {
    for (const [rel, content] of Object.entries(files)) {
      const full = path.join(dir, rel);
      await mkdir(path.dirname(full), { recursive: true });
      await writeFile(full, content, "utf8");
    }
    const hashes = await computeDirHashes(dir, new Set([".release-meta.json"]));
    const meta: ReleaseMeta = {
      sceneId,
      engineVersion,
      manifestHash: computeManifestHash(hashes),
      enabledModules,
      files: hashes,
    };
    await writeFile(path.join(dir, ".release-meta.json"), stableStringify(meta), "utf8");
    await execFileAsync("tar", ["-czf", tarPath, "-C", dir, "."]);
    const tarball = await readFile(tarPath);
    return {
      tarball,
      bundleSha256: sha256Buffer(tarball),
      meta,
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
    await rm(tarPath, { force: true });
  }
}

function makeFakeRuntime(events: string[], opts: { failBuild?: boolean } = {}): RuntimeExecutor {
  return {
    async runWebBuild(ctx: BuildContext) {
      events.push(`build:${ctx.requiresNameplates ? "nameplates" : "web"}`);
      if (opts.failBuild) throw new Error("Simulated Vite build failure");
      await mkdir(path.join(ctx.releaseDir, "web-build"), { recursive: true });
      await writeFile(path.join(ctx.releaseDir, "web-build", "index.js"), "// built\n", "utf8");
    },
    async runMigrate() {
      events.push("migrate");
    },
    async restartApi() {
      events.push("restartApi");
    },
    async drainRestartWorker() {
      events.push("drainRestartWorker");
    },
    async reloadCaddy(domain: string) {
      events.push(`reloadCaddy:${domain}`);
    },
  };
}

function makeTarget(
  releaseId: string,
  version: number,
  bundle: FixtureBundle,
  overrides: Partial<ReleaseTarget> = {},
): ReleaseTarget {
  return {
    releaseId,
    version,
    manifestHash: bundle.meta.manifestHash,
    bundleSha256: bundle.bundleSha256,
    engineVersion: bundle.meta.engineVersion,
    domain: "ai.example.com",
    diffLevel: "L3",
    changedFiles: Object.keys(bundle.meta.files),
    requiresNameplates: false,
    requiresMigrate: false,
    hasSourceChanges: false,
    bundleUrl: `/api/sidecar/v1/releases/${releaseId}/bundle`,
    ...overrides,
  };
}

describe("ReleaseApplier", () => {
  it("runs L3 -> L1 (0 restart) -> L2 (api before worker + web-build reuse) -> failure safety -> rollback cache hit", async () => {
    const sceneDir = await mkdtemp(path.join(os.tmpdir(), "aihot-sidecar-scene-"));
    try {
      const baseFiles = {
        "site/site.ts": "export const SITE = { name: 'v1' };\n",
        "industry/prompts/score.md": "score v1\n",
        "industry/sources.json": JSON.stringify({ sources: [{ id: "s1", name: "S1", kind: "rss", config: {}, tier: "T1", participation_mode: "editorial" }] }),
      };

      const v1 = await buildReleaseTarball("ai", "1.0.0", [], baseFiles);
      const v2 = await buildReleaseTarball("ai", "1.0.0", [], {
        ...baseFiles,
        "industry/sources.json": JSON.stringify({ sources: [{ id: "s2", name: "S2", kind: "rss", config: {}, tier: "T1", participation_mode: "editorial" }] }),
      });
      const v3 = await buildReleaseTarball("ai", "1.0.0", [], {
        ...baseFiles,
        "industry/sources.json": JSON.stringify({ sources: [{ id: "s2", name: "S2", kind: "rss", config: {}, tier: "T1", participation_mode: "editorial" }] }),
        "industry/prompts/score.md": "score v3\n",
      });
      const v4Bad = await buildReleaseTarball("ai", "1.0.0", [], {
        ...baseFiles,
        "site/site.ts": "export const SITE = { name: 'broken' };\n",
      });

      const bundles: Record<string, FixtureBundle> = { rel_1: v1, rel_2: v2, rel_3: v3, rel_4: v4Bad };
      const runtimeEvents: string[] = [];
      const reports: SidecarStatusReport[] = [];
      let syncedSourceIds: string[] = [];
      let failBuild = false;

      const applier = new ReleaseApplier({
        sceneDir,
        keepReleases: 5,
        downloadBundle: async (t) => bundles[t.releaseId].tarball,
        reportStatus: async (r) => {
          reports.push(r);
        },
        runtime: makeFakeRuntime(runtimeEvents, { failBuild: false }),
        sourceSync: {
          async sync(sources) {
            syncedSourceIds = sources.map((s) => s.id);
            runtimeEvents.push(`syncSources:${syncedSourceIds.join(",")}`);
            return { inserted: sources.length, updated: 0, paused: 0, unchanged: 0 };
          },
        },
      });
      // Replace runWebBuild with dynamic failBuild toggle.
      const origRuntime = (applier as unknown as { deps: { runtime: RuntimeExecutor } }).deps.runtime;
      const origBuild = origRuntime.runWebBuild.bind(origRuntime);
      origRuntime.runWebBuild = async (ctx) => {
        if (failBuild) throw new Error("Simulated build failure");
        return origBuild(ctx);
      };

      // 1. Initial deploy (L3)
      await applier.enqueue(makeTarget("rel_1", 1, v1));
      assert.equal(await readlink(path.join(sceneDir, "current")), "releases/v1");
      assert.deepEqual(runtimeEvents, ["build:nameplates", "migrate", "syncSources:s1", "restartApi", "reloadCaddy:ai.example.com", "drainRestartWorker"]);

      // 2. Sources-only change (L1: 0 build, 0 restart)
      runtimeEvents.length = 0;
      await applier.enqueue(makeTarget("rel_2", 2, v2, { diffLevel: "L1", hasSourceChanges: true }));
      assert.equal(await readlink(path.join(sceneDir, "current")), "releases/v2");
      assert.deepEqual(runtimeEvents, ["syncSources:s2"]);
      assert.equal(existsSync(path.join(sceneDir, "releases/v2/web-build/index.js")), true);

      // 3. Prompt change (L2: reuse web-build, restartApi BEFORE drainRestartWorker, 0 build)
      runtimeEvents.length = 0;
      await applier.enqueue(makeTarget("rel_3", 3, v3, { diffLevel: "L2" }));
      assert.equal(await readlink(path.join(sceneDir, "current")), "releases/v3");
      assert.deepEqual(runtimeEvents, ["restartApi", "drainRestartWorker"]);
      assert.equal(existsSync(path.join(sceneDir, "releases/v3/web-build/index.js")), true);

      // 4. Failed L3 build must NOT touch `current` or `state.json`
      runtimeEvents.length = 0;
      failBuild = true;
      await applier.enqueue(makeTarget("rel_4", 4, v4Bad, { diffLevel: "L3" }));
      assert.equal(await readlink(path.join(sceneDir, "current")), "releases/v3");
      const stateAfterFail = await readSidecarState(sceneDir);
      assert.equal(stateAfterFail?.appliedVersion, 3);
      assert.equal(reports.at(-1)?.phase, "failed");

      // 5. Rollback to cached v1 skips download & build!
      failBuild = false;
      runtimeEvents.length = 0;
      reports.length = 0;
      await applier.enqueue(makeTarget("rel_1", 1, v1, { isRollback: true, diffLevel: "L2" }));
      assert.equal(await readlink(path.join(sceneDir, "current")), "releases/v1");
      assert.deepEqual(runtimeEvents, ["syncSources:s1", "restartApi", "drainRestartWorker"]);
      assert.equal(reports.some((r) => r.phase === "downloading"), false);
      assert.equal(reports.some((r) => r.phase === "building"), false);
    } finally {
      await rm(sceneDir, { recursive: true, force: true });
    }
  });

  it("rejects tampered tarballs on SHA-256 mismatch without touching current", async () => {
    const sceneDir = await mkdtemp(path.join(os.tmpdir(), "aihot-sidecar-sha-"));
    try {
      const v1 = await buildReleaseTarball("ai", "1.0.0", [], { "site/site.ts": "v1\n" });
      const reports: SidecarStatusReport[] = [];
      const applier = new ReleaseApplier({
        sceneDir,
        keepReleases: 5,
        downloadBundle: async () => Buffer.from("tampered-bytes"),
        reportStatus: async (r) => {
          reports.push(r);
        },
        runtime: makeFakeRuntime([]),
        sourceSync: null,
      });

      await applier.enqueue(makeTarget("rel_1", 1, v1));
      assert.equal(existsSync(path.join(sceneDir, "current")), false);
      assert.equal(reports.at(-1)?.phase, "failed");
      assert.match(reports.at(-1)?.message ?? "", /SHA-256 mismatch/);
    } finally {
      await rm(sceneDir, { recursive: true, force: true });
    }
  });
});

describe("SidecarWatcher integration with mock control plane", () => {
  it("receives SSE release.published, downloads tarball, applies, and posts status", async () => {
    const sceneDir = await mkdtemp(path.join(os.tmpdir(), "aihot-sidecar-http-"));
    const v1 = await buildReleaseTarball("ai", "1.0.0", [], { "site/site.ts": "v1\n" });
    const target = makeTarget("rel_http_1", 1, v1);

    const postedReports: SidecarStatusReport[] = [];
    let sseRes: http.ServerResponse | null = null;

    const server = http.createServer((req, res) => {
      assert.equal(req.headers.authorization, "Bearer test-token");
      if (req.url === "/api/sidecar/v1/scenes/ai/target" && req.method === "GET") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ sceneId: "ai", target: null }));
        return;
      }
      if (req.url === "/api/sidecar/v1/scenes/ai/events" && req.method === "GET") {
        res.writeHead(200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
        });
        res.write(": connected\n\n");
        sseRes = res;
        // Push event right after SSE stream establishes.
        setTimeout(() => {
          res.write(`data: ${JSON.stringify({ type: "release.published", sceneId: "ai", target, timestamp: new Date().toISOString() })}\n\n`);
        }, 20);
        return;
      }
      if (req.url === "/api/sidecar/v1/releases/rel_http_1/bundle" && req.method === "GET") {
        res.writeHead(200, { "Content-Type": "application/gzip", "X-Release-Sha256": v1.bundleSha256 });
        res.end(v1.tarball);
        return;
      }
      if (req.url === "/api/sidecar/v1/scenes/ai/status" && req.method === "POST") {
        let body = "";
        req.on("data", (chunk) => {
          body += chunk;
        });
        req.on("end", () => {
          postedReports.push(JSON.parse(body) as SidecarStatusReport);
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: true }));
        });
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr === "object");
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const client = new ControlPlaneClient({ baseUrl, sceneId: "ai", token: "test-token" });
    const applier = new ReleaseApplier({
      sceneDir,
      keepReleases: 3,
      downloadBundle: (t) => client.downloadBundle(t),
      reportStatus: (r) => client.reportStatus(r),
      runtime: makeFakeRuntime([]),
      sourceSync: null,
    });
    const watcher = new SidecarWatcher({
      client,
      applier,
      pollIntervalMs: 60_000,
      reconnectDelayMs: 500,
    });

    try {
      watcher.start();
      // Wait for applied status report (up to 3s).
      const deadline = Date.now() + 3_000;
      while (Date.now() < deadline && !postedReports.some((r) => r.phase === "applied")) {
        await new Promise((r) => setTimeout(r, 25));
      }
      assert.ok(postedReports.some((r) => r.phase === "applied"), `phases: ${postedReports.map((r) => r.phase)}`);
      assert.equal(await readlink(path.join(sceneDir, "current")), "releases/v1");
    } finally {
      await watcher.stop();
      if (sseRes) (sseRes as http.ServerResponse).end();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await rm(sceneDir, { recursive: true, force: true });
    }
  });
});
