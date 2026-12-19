import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { loadSidecarConfig } from "../apps/sidecar/src/config.ts";
import { LocalProcessExecutor } from "../apps/sidecar/src/local.ts";

describe("loadSidecarConfig (local mode)", () => {
  it("parses RUNTIME_MODE=local options and validates ENGINE_DIR", () => {
    assert.throws(
      () =>
        loadSidecarConfig({
          RUNTIME_MODE: "local",
          SCENE_ID: "ai",
          CONTROL_PLANE_URL: "http://localhost:3100/",
          SIDECAR_TOKEN: "tok",
          SCENE_DIR: "/tmp/scene-ai",
        }),
      /ENGINE_DIR/,
    );

    const cfg = loadSidecarConfig({
      RUNTIME_MODE: "local",
      SCENE_ID: "ai",
      CONTROL_PLANE_URL: "http://localhost:3100/",
      SIDECAR_TOKEN: "tok",
      SCENE_DIR: "/tmp/scene-ai",
      ENGINE_DIR: "/tmp/engine-ai",
      API_PORT: "3005",
      RUN_WORKER: "false",
      SKIP_WEB_BUILD: "true",
    });

    assert.equal(cfg.runtimeMode, "local");
    assert.equal(cfg.controlPlaneUrl, "http://localhost:3100");
    assert.equal(cfg.engineDir, path.resolve("/tmp/engine-ai"));
    assert.equal(cfg.apiPort, 3005);
    assert.equal(cfg.siteUrl, "http://localhost:3005");
    assert.equal(cfg.runWorker, false);
    assert.equal(cfg.skipWebBuild, true);
  });

  it("rejects invalid RUNTIME_MODE values", () => {
    assert.throws(
      () =>
        loadSidecarConfig({
          RUNTIME_MODE: "k8s",
          SCENE_ID: "ai",
          CONTROL_PLANE_URL: "http://localhost:3100",
          SIDECAR_TOKEN: "tok",
          SCENE_DIR: "/tmp/scene-ai",
        }),
      /RUNTIME_MODE/,
    );
  });
});

describe("LocalProcessExecutor", () => {
  it("builds web with temporary release symlinks, restores current, migrates, and manages api/worker lifecycle", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "aihot-local-exec-"));
    const sceneDir = path.join(tmp, "scene");
    const engineDir = path.join(tmp, "engine");
    const v1Dir = path.join(sceneDir, "releases", "v1");
    const v2Dir = path.join(sceneDir, "releases", "v2");

    const executor = new LocalProcessExecutor({
      sceneDir,
      engineDir,
      apiHost: "127.0.0.1",
      apiPort: 3901,
      apiStopTimeoutMs: 5000,
      workerStopTimeoutMs: 5000,
      webBuildCommand: [
        process.execPath,
        [
          "-e",
          "const fs=require('node:fs'); const p=require('node:path'); fs.mkdirSync(p.join(process.cwd(),'apps/web/build'),{recursive:true}); const content=fs.readFileSync(p.join(process.cwd(),'site/site.ts'),'utf8'); fs.writeFileSync(p.join(process.cwd(),'apps/web/build/out.txt'), content);",
        ],
      ],
      migrateCommand: [
        process.execPath,
        [
          "-e",
          "const fs=require('node:fs'); const p=require('node:path'); fs.writeFileSync(p.join(process.env.AIHOT_DATA_DIR,'migrated.txt'), fs.readFileSync(p.join(process.cwd(),'site/site.ts'),'utf8'));",
        ],
      ],
      apiCommand: [
        process.execPath,
        ["-e", "console.log('api-started:' + process.env.API_PORT); setInterval(()=>{}, 1000);"],
      ],
      workerCommand: [
        process.execPath,
        ["-e", "console.log('worker-started'); setInterval(()=>{}, 1000);"],
      ],
    });

    try {
      await mkdir(path.join(engineDir, "site"), { recursive: true });
      await writeFile(path.join(engineDir, "site", "site.ts"), "orig", "utf8");
      await mkdir(path.join(sceneDir, "data"), { recursive: true });

      await mkdir(path.join(v1Dir, "site"), { recursive: true });
      await mkdir(path.join(v1Dir, "industry"), { recursive: true });
      await writeFile(path.join(v1Dir, "site", "site.ts"), "v1-site", "utf8");
      await writeFile(path.join(v1Dir, "industry", "sources.json"), "{}", "utf8");

      await mkdir(path.join(v2Dir, "site"), { recursive: true });
      await mkdir(path.join(v2Dir, "industry"), { recursive: true });
      await writeFile(path.join(v2Dir, "site", "site.ts"), "v2-site", "utf8");
      await writeFile(path.join(v2Dir, "industry", "sources.json"), "{}", "utf8");

      await symlink("releases/v1", path.join(sceneDir, "current"));

      // Build v2: should temporarily sync engineDir/site <- v2/site, copy out.txt, and restore current (v1).
      await executor.runWebBuild({ releaseDir: v2Dir, engineVersion: "1.0.0", requiresNameplates: false });
      assert.equal(await readFile(path.join(v2Dir, "web-build", "out.txt"), "utf8"), "v2-site");
      assert.equal(existsSync(path.join(engineDir, "site.orig")), true);
      assert.equal(await readFile(path.join(engineDir, "site", "site.ts"), "utf8"), "v1-site");

      // Run migrate against v2 and confirm env injection.
      await executor.runMigrate(v2Dir);
      assert.equal(await readFile(path.join(sceneDir, "data", "migrated.txt"), "utf8"), "v2-site");

      // Start and restart api + worker processes.
      await executor.restartApi();
      const pid1 = (await readFile(path.join(sceneDir, "pids", "api.pid"), "utf8")).trim();
      assert.ok(Number(pid1) > 0);
      await new Promise((r) => setTimeout(r, 200));

      await executor.restartApi();
      const pid2 = (await readFile(path.join(sceneDir, "pids", "api.pid"), "utf8")).trim();
      assert.ok(Number(pid2) > 0);
      assert.notEqual(pid1, pid2);
      await new Promise((r) => setTimeout(r, 200));

      await executor.drainRestartWorker();
      const workerPid = (await readFile(path.join(sceneDir, "pids", "worker.pid"), "utf8")).trim();
      assert.ok(Number(workerPid) > 0);
      await new Promise((r) => setTimeout(r, 200));

      await executor.stopAll();
      assert.equal(existsSync(path.join(sceneDir, "pids", "api.pid")), false);
      assert.equal(existsSync(path.join(sceneDir, "pids", "worker.pid")), false);

      const apiLog = await readFile(path.join(sceneDir, "logs", "api.log"), "utf8");
      assert.match(apiLog, /api-started:3901/);
    } finally {
      await executor.stopAll();
      await rm(tmp, { recursive: true, force: true });
    }
  });
});
