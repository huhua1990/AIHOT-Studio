#!/usr/bin/env node
import { ReleaseApplier } from "./apply.ts";
import { loadSidecarConfig } from "./config.ts";
import { DockerComposeExecutor } from "./docker.ts";
import { PsqlSourceSyncExecutor } from "./sync-sources.ts";
import { ControlPlaneClient, SidecarWatcher } from "./watcher.ts";

function main(): void {
  const cfg = loadSidecarConfig();

  const client = new ControlPlaneClient({
    baseUrl: cfg.controlPlaneUrl,
    sceneId: cfg.sceneId,
    token: cfg.sidecarToken,
  });

  const runtime = new DockerComposeExecutor({
    composeFile: cfg.composeFile,
    caddyContainer: cfg.caddyContainer,
  });

  const sourceSync = cfg.databaseUrl ? new PsqlSourceSyncExecutor(cfg.databaseUrl) : null;

  const applier = new ReleaseApplier({
    sceneDir: cfg.sceneDir,
    keepReleases: cfg.keepReleases,
    downloadBundle: (target) => client.downloadBundle(target),
    reportStatus: (report) => client.reportStatus(report),
    runtime,
    sourceSync,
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
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  console.log(`[sidecar:${cfg.sceneId}] starting (poll=${cfg.pollIntervalMs}ms, keep=${cfg.keepReleases})`);
  watcher.start();
}

main();
