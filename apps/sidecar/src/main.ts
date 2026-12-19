#!/usr/bin/env node
import os from "node:os";
import { ReleaseApplier } from "./apply.ts";
import { loadSidecarConfig } from "./config.ts";
import { DockerComposeExecutor, type RuntimeExecutor } from "./docker.ts";
import { LocalProcessExecutor } from "./local.ts";
import { PsqlSourceSyncExecutor } from "./sync-sources.ts";
import { ControlPlaneClient, SidecarWatcher } from "./watcher.ts";

function main(): void {
  const cfg = loadSidecarConfig();

  const client = new ControlPlaneClient({
    baseUrl: cfg.controlPlaneUrl,
    sceneId: cfg.sceneId,
    token: cfg.sidecarToken,
  });

  const localRuntime =
    cfg.runtimeMode === "local" && cfg.engineDir
      ? new LocalProcessExecutor({
          sceneDir: cfg.sceneDir,
          engineDir: cfg.engineDir,
          apiHost: cfg.apiHost,
          apiPort: cfg.apiPort,
          siteUrl: cfg.siteUrl,
          databaseUrl: cfg.databaseUrl,
          runWorker: cfg.runWorker,
          skipWebBuild: cfg.skipWebBuild,
          workerStopTimeoutMs: cfg.workerStopTimeoutMs,
        })
      : null;

  const runtime: RuntimeExecutor =
    localRuntime ??
    new DockerComposeExecutor({
      composeFile: cfg.composeFile,
      caddyContainer: cfg.caddyContainer,
    });

  const sourceSync = cfg.databaseUrl ? new PsqlSourceSyncExecutor(cfg.databaseUrl, cfg.pgContainer) : null;

  const applier = new ReleaseApplier({
    sceneDir: cfg.sceneDir,
    keepReleases: cfg.keepReleases,
    downloadBundle: (target) => client.downloadBundle(target),
    reportStatus: (report) => client.reportStatus(report),
    runtime,
    sourceSync,
    runtimeInfo: {
      runtimeMode: cfg.runtimeMode,
      siteUrl: cfg.siteUrl,
      apiPort: cfg.apiPort,
      workerEnabled: cfg.runtimeMode === "local" ? cfg.runWorker : true,
      sceneDir: cfg.sceneDir,
      hostname: os.hostname(),
    },
  });

  const watcher = new SidecarWatcher({
    client,
    applier,
    pollIntervalMs: cfg.pollIntervalMs,
    onError: (err) => {
      console.error(`[sidecar:${cfg.sceneId}]`, err instanceof Error ? err.message : err);
    },
  });

  const shutdown = async (signal: string) => {
    console.log(`[sidecar:${cfg.sceneId}] received ${signal}, shutting down`);
    await watcher.stop();
    if (localRuntime) {
      await localRuntime.stopAll();
    }
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  const modeSummary =
    cfg.runtimeMode === "local"
      ? `mode=local, engineDir=${cfg.engineDir}, apiPort=${cfg.apiPort}`
      : `mode=docker, compose=${cfg.composeFile}`;
  console.log(`[sidecar:${cfg.sceneId}] starting (${modeSummary}, poll=${cfg.pollIntervalMs}ms, keep=${cfg.keepReleases})`);
  watcher.start();
}

main();
