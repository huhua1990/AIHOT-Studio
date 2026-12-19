import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdir, readdir, readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { sha256Buffer, stableStringify, type ReleaseMeta } from "@aihot-studio/bundle-schema";

const execFileAsync = promisify(execFile);

export interface SidecarState {
  appliedReleaseId: string | null;
  appliedVersion: number | null;
  appliedManifestHash: string | null;
  appliedDomain: string | null;
  appliedEngineVersion: string | null;
  appliedEnabledModules: string[];
  updatedAt: string;
}

export function releasesDir(sceneDir: string): string {
  return path.join(sceneDir, "releases");
}

export function releaseDir(sceneDir: string, version: number): string {
  return path.join(releasesDir(sceneDir), `v${version}`);
}

export function currentLinkPath(sceneDir: string): string {
  return path.join(sceneDir, "current");
}

export function stateFilePath(sceneDir: string): string {
  return path.join(sceneDir, "state.json");
}

export async function readSidecarState(sceneDir: string): Promise<SidecarState | null> {
  const file = stateFilePath(sceneDir);
  if (!existsSync(file)) return null;
  const text = await readFile(file, "utf8");
  return JSON.parse(text) as SidecarState;
}

export async function writeSidecarState(sceneDir: string, state: SidecarState): Promise<void> {
  await mkdir(sceneDir, { recursive: true });
  const target = stateFilePath(sceneDir);
  const tmp = `${target}.tmp-${process.pid}-${Date.now()}`;
  await writeFile(tmp, stableStringify(state), "utf8");
  await rename(tmp, target);
}

export async function readReleaseMeta(dir: string): Promise<ReleaseMeta | null> {
  const metaPath = path.join(dir, ".release-meta.json");
  if (!existsSync(metaPath)) return null;
  const text = await readFile(metaPath, "utf8");
  return JSON.parse(text) as ReleaseMeta;
}

export async function hasCachedRelease(
  sceneDir: string,
  version: number,
  expectedManifestHash: string,
): Promise<boolean> {
  const dir = releaseDir(sceneDir, version);
  const readyPath = path.join(dir, ".ready");
  if (!existsSync(readyPath)) return false;
  const meta = await readReleaseMeta(dir);
  return meta !== null && meta.manifestHash === expectedManifestHash;
}

export async function markReleaseReady(dir: string): Promise<void> {
  await writeFile(path.join(dir, ".ready"), `${new Date().toISOString()}\n`, "utf8");
}

export async function stageReleaseTarball(
  sceneDir: string,
  version: number,
  tarballBuffer: Buffer,
  options: {
    expectedManifestHash: string;
    expectedBundleSha256?: string;
    gzip?: boolean;
  },
): Promise<{ dir: string; meta: ReleaseMeta }> {
  if (options.expectedBundleSha256) {
    const actual = sha256Buffer(tarballBuffer).toLowerCase();
    const expected = options.expectedBundleSha256.replace(/^sha256:/i, "").toLowerCase();
    if (actual !== expected) {
      throw new Error(`Tarball SHA-256 mismatch: expected ${expected}, got ${actual}`);
    }
  }

  const baseDir = releasesDir(sceneDir);
  await mkdir(baseDir, { recursive: true });

  const nonce = `${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  const stagingDir = path.join(baseDir, `.staging-v${version}-${nonce}`);
  const tarPath = path.join(baseDir, `.staging-v${version}-${nonce}.tar`);
  const finalDir = releaseDir(sceneDir, version);

  await mkdir(stagingDir, { recursive: true });
  try {
    await writeFile(tarPath, tarballBuffer);
    const flags = options.gzip === false ? "-xf" : "-xzf";
    await execFileAsync("tar", [flags, tarPath, "-C", stagingDir]);

    const meta = await readReleaseMeta(stagingDir);
    if (!meta) {
      throw new Error(`Staged release v${version} is missing .release-meta.json`);
    }
    if (meta.manifestHash !== options.expectedManifestHash) {
      throw new Error(
        `Release manifestHash mismatch for v${version}: expected ${options.expectedManifestHash}, got ${meta.manifestHash}`,
      );
    }

    // Replace existing partial/stale folder only after staging succeeded completely.
    await rm(finalDir, { recursive: true, force: true });
    await rename(stagingDir, finalDir);
    return { dir: finalDir, meta };
  } catch (err) {
    await rm(stagingDir, { recursive: true, force: true });
    throw err;
  } finally {
    await rm(tarPath, { force: true });
  }
}

/** Reuse previous release's built apps/web artifact for L1/L2 releases without rebuilding. */
export async function reuseWebBuild(prevReleaseDir: string | null, nextReleaseDir: string): Promise<boolean> {
  const dest = path.join(nextReleaseDir, "web-build");
  if (existsSync(dest)) return true;
  if (!prevReleaseDir) return false;
  const src = path.join(prevReleaseDir, "web-build");
  if (!existsSync(src)) return false;
  await cp(src, dest, { recursive: true });
  return true;
}

/**
 * Portable POSIX atomic symlink swap (works identically on macOS and Linux).
 * Creates a temporary symlink pointing to `releases/v<version>` and renames it over `current`.
 */
export async function atomicSwitchCurrent(sceneDir: string, version: number): Promise<void> {
  const linkPath = currentLinkPath(sceneDir);
  const target = `releases/v${version}`;
  const tmpLink = path.join(sceneDir, `.current.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`);
  await symlink(target, tmpLink);
  await rename(tmpLink, linkPath);
}

/** Keep at most `keepCount` release directories, never removing `activeVersion`. */
export async function pruneOldReleases(
  sceneDir: string,
  keepCount: number,
  activeVersion: number,
): Promise<number[]> {
  const baseDir = releasesDir(sceneDir);
  if (!existsSync(baseDir)) return [];
  const entries = await readdir(baseDir, { withFileTypes: true });
  const versions = entries
    .filter((e) => e.isDirectory() && /^v\d+$/.test(e.name))
    .map((e) => Number(e.name.slice(1)))
    .sort((a, b) => b - a);

  const removed: number[] = [];
  const kept = new Set<number>([activeVersion]);
  for (const v of versions) {
    if (kept.size < keepCount) {
      kept.add(v);
      continue;
    }
    if (v === activeVersion) continue;
    await rm(releaseDir(sceneDir, v), { recursive: true, force: true });
    removed.push(v);
  }
  return removed;
}
