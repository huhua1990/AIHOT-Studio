import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { HostConfig } from "@aihot-studio/orchestrator";
import type { ReleaseTarget } from "@aihot-studio/protocol";
import type {
  DeployEventRecord,
  DraftRecord,
  HeartbeatRecord,
  ReleaseRecord,
  SceneRecord,
  SecretRecord,
  StudioStore,
} from "./types.ts";

async function writeJsonAtomic(filePath: string, data: unknown): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
  await writeFile(tmp, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  await rename(tmp, filePath);
}

async function readJsonIfExists<T>(filePath: string): Promise<T | null> {
  if (!existsSync(filePath)) return null;
  const text = await readFile(filePath, "utf8");
  return JSON.parse(text) as T;
}

/**
 * Zero-dependency file-backed StudioStore persisted under `dataDir`.
 * Mirrors the exact PostgreSQL schema contract so production deployments can swap in a PgStudioStore.
 */
export class FileStudioStore implements StudioStore {
  private readonly root: string;
  private readonly scenesDir: string;
  private readonly releasesDir: string;

  constructor(dataDir: string) {
    this.root = path.resolve(dataDir);
    this.scenesDir = path.join(this.root, "scenes");
    this.releasesDir = path.join(this.root, "releases");
  }

  private sceneDir(sceneId: string): string {
    return path.join(this.scenesDir, sceneId);
  }

  async listScenes(): Promise<SceneRecord[]> {
    if (!existsSync(this.scenesDir)) return [];
    const entries = await readdir(this.scenesDir, { withFileTypes: true });
    const out: SceneRecord[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const rec = await readJsonIfExists<SceneRecord>(path.join(this.scenesDir, entry.name, "scene.json"));
      if (rec) out.push(rec);
    }
    return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async getScene(sceneId: string): Promise<SceneRecord | null> {
    return readJsonIfExists<SceneRecord>(path.join(this.sceneDir(sceneId), "scene.json"));
  }

  async saveScene(scene: SceneRecord): Promise<void> {
    await writeJsonAtomic(path.join(this.sceneDir(scene.id), "scene.json"), scene);
  }

  async deleteScene(sceneId: string): Promise<void> {
    const releases = await this.listReleases(sceneId);
    for (const rel of releases) {
      await rm(path.join(this.releasesDir, rel.id), { recursive: true, force: true });
    }
    await rm(this.sceneDir(sceneId), { recursive: true, force: true });
  }

  async getDraft(sceneId: string): Promise<DraftRecord | null> {
    return readJsonIfExists<DraftRecord>(path.join(this.sceneDir(sceneId), "draft.json"));
  }

  async saveDraft(draft: DraftRecord): Promise<void> {
    await writeJsonAtomic(path.join(this.sceneDir(draft.sceneId), "draft.json"), draft);
  }

  async listReleases(sceneId: string): Promise<ReleaseRecord[]> {
    const indexPath = path.join(this.sceneDir(sceneId), "releases.json");
    const ids = (await readJsonIfExists<string[]>(indexPath)) ?? [];
    const out: ReleaseRecord[] = [];
    for (const id of ids) {
      const rec = await this.getRelease(id);
      if (rec) out.push(rec);
    }
    return out.sort((a, b) => b.version - a.version);
  }

  async getRelease(releaseId: string): Promise<ReleaseRecord | null> {
    return readJsonIfExists<ReleaseRecord>(path.join(this.releasesDir, releaseId, "meta.json"));
  }

  async saveRelease(release: ReleaseRecord, tarball: Buffer): Promise<void> {
    const dir = path.join(this.releasesDir, release.id);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, "bundle.tar.gz"), tarball);
    await writeJsonAtomic(path.join(dir, "meta.json"), release);

    const indexPath = path.join(this.sceneDir(release.sceneId), "releases.json");
    const ids = (await readJsonIfExists<string[]>(indexPath)) ?? [];
    if (!ids.includes(release.id)) {
      ids.push(release.id);
      await writeJsonAtomic(indexPath, ids);
    }
  }

  async getReleaseTarball(releaseId: string): Promise<Buffer | null> {
    const file = path.join(this.releasesDir, releaseId, "bundle.tar.gz");
    if (!existsSync(file)) return null;
    return readFile(file);
  }

  async listSecrets(sceneId: string): Promise<SecretRecord[]> {
    const map = (await readJsonIfExists<Record<string, SecretRecord>>(path.join(this.sceneDir(sceneId), "secrets.json"))) ?? {};
    return Object.values(map).sort((a, b) => a.key.localeCompare(b.key));
  }

  async getSecret(sceneId: string, key: string): Promise<SecretRecord | null> {
    const map = (await readJsonIfExists<Record<string, SecretRecord>>(path.join(this.sceneDir(sceneId), "secrets.json"))) ?? {};
    return map[key] ?? null;
  }

  async saveSecret(secret: SecretRecord): Promise<void> {
    const file = path.join(this.sceneDir(secret.sceneId), "secrets.json");
    const map = (await readJsonIfExists<Record<string, SecretRecord>>(file)) ?? {};
    map[secret.key] = secret;
    await writeJsonAtomic(file, map);
  }

  async deleteSecret(sceneId: string, key: string): Promise<boolean> {
    const file = path.join(this.sceneDir(sceneId), "secrets.json");
    const map = (await readJsonIfExists<Record<string, SecretRecord>>(file)) ?? {};
    if (!(key in map)) return false;
    delete map[key];
    await writeJsonAtomic(file, map);
    return true;
  }

  async appendDeployEvent(event: DeployEventRecord): Promise<void> {
    const file = path.join(this.sceneDir(event.sceneId), "events.json");
    const list = (await readJsonIfExists<DeployEventRecord[]>(file)) ?? [];
    list.unshift(event);
    await writeJsonAtomic(file, list.slice(0, 100));
  }

  async listDeployEvents(sceneId: string, limit = 30): Promise<DeployEventRecord[]> {
    const list = (await readJsonIfExists<DeployEventRecord[]>(path.join(this.sceneDir(sceneId), "events.json"))) ?? [];
    return list.slice(0, limit);
  }

  async saveHeartbeat(heartbeat: HeartbeatRecord): Promise<void> {
    await writeJsonAtomic(path.join(this.sceneDir(heartbeat.sceneId), "heartbeat.json"), heartbeat);
  }

  async getHeartbeat(sceneId: string): Promise<HeartbeatRecord | null> {
    return readJsonIfExists<HeartbeatRecord>(path.join(this.sceneDir(sceneId), "heartbeat.json"));
  }

  private hostsFile(): string {
    return path.join(this.root, "hosts.json");
  }

  async listHosts(): Promise<HostConfig[]> {
    const list = await readJsonIfExists<HostConfig[]>(this.hostsFile());
    if (list && list.length > 0) return list;
    const defaultLocal: HostConfig = {
      id: "local",
      label: "本机 Docker",
      kind: "local",
      scenesRoot: "/srv/aihot-platform/scenes",
      caddyContainer: "aihot-caddy-caddy-1",
      createdAt: new Date().toISOString(),
    };
    await writeJsonAtomic(this.hostsFile(), [defaultLocal]);
    return [defaultLocal];
  }

  async saveHost(host: HostConfig): Promise<void> {
    const list = await this.listHosts();
    const idx = list.findIndex((h) => h.id === host.id);
    if (idx >= 0) list[idx] = host;
    else list.push(host);
    await writeJsonAtomic(this.hostsFile(), list);
  }

  async deleteHost(hostId: string): Promise<boolean> {
    if (hostId === "local") return false;
    const list = await this.listHosts();
    const next = list.filter((h) => h.id !== hostId);
    if (next.length === list.length) return false;
    await writeJsonAtomic(this.hostsFile(), next);
    return true;
  }

  async getTarget(sceneId: string): Promise<ReleaseTarget | null> {
    const scene = await this.getScene(sceneId);
    if (!scene || !scene.activeReleaseId) return null;
    const rel = await this.getRelease(scene.activeReleaseId);
    if (!rel) return null;
    return {
      releaseId: rel.id,
      version: rel.version,
      manifestHash: rel.manifestHash,
      bundleSha256: rel.bundleSha256,
      engineVersion: rel.engineVersion,
      domain: rel.domain,
      diffLevel: rel.diffLevel,
      changedFiles: rel.changedFiles,
      requiresNameplates: rel.requiresNameplates,
      requiresMigrate: rel.requiresMigrate,
      hasSourceChanges: rel.hasSourceChanges,
      bundleUrl: `/api/sidecar/v1/releases/${rel.id}/bundle`,
    };
  }
}
