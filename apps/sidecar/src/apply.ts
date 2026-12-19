import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { SourceDef } from "@aihot-studio/bundle-schema";
import {
  computeReleaseDiff,
  type DiffLevel,
  type ReleaseSnapshotMeta,
  type ReleaseTarget,
  type SidecarPhase,
  type SidecarStatusReport,
} from "@aihot-studio/protocol";
import type { RuntimeExecutor } from "./docker.ts";
import {
  atomicSwitchCurrent,
  hasCachedRelease,
  markReleaseReady,
  pruneOldReleases,
  readReleaseMeta,
  readSidecarState,
  releaseDir,
  reuseWebBuild,
  stageReleaseTarball,
  writeSidecarState,
} from "./storage.ts";
import type { SourceSyncExecutor } from "./sync-sources.ts";

export interface SidecarRuntimeInfo {
  runtimeMode: "docker" | "local";
  siteUrl?: string;
  apiPort?: number;
  workerEnabled?: boolean;
  sceneDir?: string;
  hostname?: string;
}

export interface ReleaseApplierDeps {
  sceneDir: string;
  keepReleases: number;
  downloadBundle: (target: ReleaseTarget) => Promise<Buffer>;
  reportStatus: (report: SidecarStatusReport) => Promise<void>;
  runtime: RuntimeExecutor;
  sourceSync: SourceSyncExecutor | null;
  runtimeInfo?: SidecarRuntimeInfo;
}

function makeReport(
  target: ReleaseTarget,
  phase: SidecarPhase,
  opts: { level?: DiffLevel; message?: string; logExcerpt?: string; runtimeInfo?: SidecarRuntimeInfo } = {},
): SidecarStatusReport {
  return {
    releaseId: target.releaseId,
    version: target.version,
    manifestHash: target.manifestHash,
    phase,
    level: opts.level,
    message: opts.message,
    logExcerpt: opts.logExcerpt,
    ...(opts.runtimeInfo ?? {}),
    timestamp: new Date().toISOString(),
  };
}

/**
 * Coordinates release downloads, SHA-256 verification, atomic symlink swaps,
 * L1/L2/L3 execution ordering, graceful worker draining, rollback cache hits,
 * and rapid-publish coalescing.
 */
export class ReleaseApplier {
  private readonly deps: ReleaseApplierDeps;
  private inFlight: Promise<void> | null = null;
  private pendingTarget: ReleaseTarget | null = null;

  constructor(deps: ReleaseApplierDeps) {
    this.deps = deps;
  }

  /** Enqueue a target release; rapid publishes while one is running coalesce to the latest target. */
  enqueue(target: ReleaseTarget): Promise<void> {
    if (this.inFlight) {
      this.pendingTarget = target;
      return this.inFlight;
    }
    this.inFlight = this.drainLoop(target);
    return this.inFlight;
  }

  private async drainLoop(first: ReleaseTarget): Promise<void> {
    let current: ReleaseTarget | null = first;
    try {
      while (current) {
        const target = current;
        current = null;
        await this.applyOnce(target);
        if (this.pendingTarget) {
          current = this.pendingTarget;
          this.pendingTarget = null;
        }
      }
    } finally {
      this.inFlight = null;
    }
  }

  private report(
    target: ReleaseTarget,
    phase: SidecarPhase,
    opts: { level?: DiffLevel; message?: string; logExcerpt?: string } = {},
  ): Promise<void> {
    return this.deps.reportStatus(makeReport(target, phase, { ...opts, runtimeInfo: this.deps.runtimeInfo }));
  }

  /** Gracefully restart api and worker processes for the currently applied release. */
  async restartRuntime(): Promise<void> {
    const state = await readSidecarState(this.deps.sceneDir);
    if (!state || !state.appliedReleaseId || state.appliedVersion === null) {
      return;
    }
    const target: ReleaseTarget = {
      releaseId: state.appliedReleaseId,
      version: state.appliedVersion,
      manifestHash: state.appliedManifestHash ?? "",
      engineVersion: state.appliedEngineVersion ?? "1.0.0",
      domain: state.appliedDomain ?? "",
      diffLevel: "L2",
      changedFiles: [],
      requiresNameplates: false,
      requiresMigrate: false,
      hasSourceChanges: false,
      bundleUrl: "",
    };
    try {
      await this.deps.runtime.restartApi();
      await this.report(target, "api_applied", { level: "L2", message: "API restarted" });
      await this.report(target, "worker_draining", { level: "L2" });
      await this.deps.runtime.drainRestartWorker();
      await this.report(target, "applied", { level: "L2", message: "Restarted runtime" });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await this.report(target, "failed", { message, logExcerpt: message.slice(0, 1000) });
    }
  }

  async applyOnce(target: ReleaseTarget): Promise<void> {
    const state = await readSidecarState(this.deps.sceneDir);
    if (
      state &&
      state.appliedReleaseId === target.releaseId &&
      state.appliedManifestHash === target.manifestHash &&
      !target.isRollback
    ) {
      return;
    }

    const prevDir = state?.appliedVersion !== null && state?.appliedVersion !== undefined
      ? releaseDir(this.deps.sceneDir, state.appliedVersion)
      : null;
    const prevMeta = prevDir ? await readReleaseMeta(prevDir) : null;

    try {
      const nextDir = releaseDir(this.deps.sceneDir, target.version);
      const cacheHit = await hasCachedRelease(this.deps.sceneDir, target.version, target.manifestHash);

      let nextMeta = cacheHit ? await readReleaseMeta(nextDir) : null;
      if (!cacheHit) {
        await this.report(target, "downloading");
        const tarball = await this.deps.downloadBundle(target);
        const staged = await stageReleaseTarball(this.deps.sceneDir, target.version, tarball, {
          expectedManifestHash: target.manifestHash,
          expectedBundleSha256: target.bundleSha256,
        });
        nextMeta = staged.meta;
      }

      if (!nextMeta) {
        throw new Error(`Missing release metadata for v${target.version}`);
      }

      // Recompute effective diff against actually applied local state (accurate on rollback and coalescing).
      const prevSnapshot: ReleaseSnapshotMeta | null =
        prevMeta && state
          ? {
              engineVersion: state.appliedEngineVersion ?? prevMeta.engineVersion,
              domain: state.appliedDomain ?? target.domain,
              enabledModules: state.appliedEnabledModules ?? prevMeta.enabledModules,
              files: prevMeta.files,
            }
          : null;

      const nextSnapshot: ReleaseSnapshotMeta = {
        engineVersion: target.engineVersion,
        domain: target.domain,
        enabledModules: nextMeta.enabledModules,
        files: nextMeta.files,
      };

      const diff = computeReleaseDiff(prevSnapshot, nextSnapshot);
      const level = diff.level === "none" ? target.diffLevel : diff.level;
      const needsBuild = !cacheHit && level === "L3";
      const needsMigrate = diff.requiresMigrate || target.requiresMigrate;
      const needsSources = diff.hasSourceChanges || target.hasSourceChanges || level === "L1";
      const needsNameplates = diff.requiresNameplates || target.requiresNameplates;

      if (level === "L1") {
        if (this.deps.sourceSync && needsSources) {
          await this.report(target, "syncing_sources", { level });
          const sourcesPath = path.join(nextDir, "industry", "sources.json");
          if (existsSync(sourcesPath)) {
            const parsed = JSON.parse(await readFile(sourcesPath, "utf8")) as { sources: SourceDef[] };
            await this.deps.sourceSync.sync(parsed.sources);
          }
        }
        if (!cacheHit) {
          await reuseWebBuild(prevDir, nextDir);
          await markReleaseReady(nextDir);
        }
        await atomicSwitchCurrent(this.deps.sceneDir, target.version);
        await writeSidecarState(this.deps.sceneDir, {
          appliedReleaseId: target.releaseId,
          appliedVersion: target.version,
          appliedManifestHash: target.manifestHash,
          appliedDomain: target.domain,
          appliedEngineVersion: target.engineVersion,
          appliedEnabledModules: nextMeta.enabledModules,
          updatedAt: new Date().toISOString(),
        });
        await pruneOldReleases(this.deps.sceneDir, this.deps.keepReleases, target.version);
        await this.report(
          target,
          "applied",
          { level, message: cacheHit ? "Applied L1 from cache" : "Applied L1 without restart" },
        );
        return;
      }

      if (needsBuild) {
        await this.report(target, "building", { level });
        await this.deps.runtime.runWebBuild({
          releaseDir: nextDir,
          engineVersion: target.engineVersion,
          requiresNameplates: needsNameplates,
        });
      } else if (!cacheHit) {
        await reuseWebBuild(prevDir, nextDir);
      }

      if (needsMigrate && level === "L3") {
        await this.report(target, "migrating", { level });
        await this.deps.runtime.runMigrate(nextDir);
      }

      if (this.deps.sourceSync && needsSources) {
        await this.deps.reportStatus(makeReport(target, "syncing_sources", { level }));
        const sourcesPath = path.join(nextDir, "industry", "sources.json");
        if (existsSync(sourcesPath)) {
          const parsed = JSON.parse(await readFile(sourcesPath, "utf8")) as { sources: SourceDef[] };
          await this.deps.sourceSync.sync(parsed.sources);
        }
      }

      if (!cacheHit) {
        await markReleaseReady(nextDir);
      }

      // Atomic symlink switch only after build + migrate + staging all succeeded.
      await atomicSwitchCurrent(this.deps.sceneDir, target.version);

      await this.deps.runtime.restartApi();
      await this.report(target, "api_applied", { level });

      if (diff.domainChanged && level === "L3") {
        await this.deps.runtime.reloadCaddy(target.domain);
      }

      await this.report(target, "worker_draining", { level });
      await this.deps.runtime.drainRestartWorker();

      await writeSidecarState(this.deps.sceneDir, {
        appliedReleaseId: target.releaseId,
        appliedVersion: target.version,
        appliedManifestHash: target.manifestHash,
        appliedDomain: target.domain,
        appliedEngineVersion: target.engineVersion,
        appliedEnabledModules: nextMeta.enabledModules,
        updatedAt: new Date().toISOString(),
      });
      await pruneOldReleases(this.deps.sceneDir, this.deps.keepReleases, target.version);

      await this.report(target, "applied", {
        level,
        message: cacheHit ? `Applied ${level} from local cache` : `Applied ${level}`,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await this.report(target, "failed", {
        message,
        logExcerpt: message.slice(0, 1000),
      });
    }
  }
}
