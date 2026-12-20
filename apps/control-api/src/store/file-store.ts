import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { HostConfig } from "@aihot-studio/orchestrator";
import type { ReleaseTarget } from "@aihot-studio/protocol";
import type {
  AlertRulesConfig,
  DeliveryLogRecord,
  DeployEventRecord,
  DraftRecord,
  HeartbeatRecord,
  NotificationChannelRecord,
  ReleaseRecord,
  SceneDeliveryConfig,
  SceneRecord,
  SecretRecord,
  SourcePatrolConfig,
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

  private channelsFile(): string {
    return path.join(this.root, "channels.json");
  }

  async listChannels(): Promise<NotificationChannelRecord[]> {
    const list = (await readJsonIfExists<NotificationChannelRecord[]>(this.channelsFile())) ?? [];
    return list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async getChannel(channelId: string): Promise<NotificationChannelRecord | null> {
    const list = await this.listChannels();
    return list.find((c) => c.id === channelId) ?? null;
  }

  async saveChannel(channel: NotificationChannelRecord): Promise<void> {
    const list = await this.listChannels();
    const idx = list.findIndex((c) => c.id === channel.id);
    if (idx >= 0) list[idx] = channel;
    else list.push(channel);
    await writeJsonAtomic(this.channelsFile(), list);
  }

  async deleteChannel(channelId: string): Promise<boolean> {
    const list = await this.listChannels();
    const next = list.filter((c) => c.id !== channelId);
    if (next.length === list.length) return false;
    await writeJsonAtomic(this.channelsFile(), next);
    return true;
  }

  private alertRulesFile(): string {
    return path.join(this.root, "alert-rules.json");
  }

  async getAlertRules(): Promise<AlertRulesConfig> {
    const saved = await readJsonIfExists<AlertRulesConfig>(this.alertRulesFile());
    if (saved) return saved;
    return {
      enabled: false,
      channelIds: [],
      cooldownMinutes: 30,
      onInstanceFailed: true,
      failingSourcesThreshold: 3,
      dailyCostLimitUsd: 0,
      updatedAt: new Date(0).toISOString(),
    };
  }

  async saveAlertRules(rules: AlertRulesConfig): Promise<void> {
    await writeJsonAtomic(this.alertRulesFile(), rules);
  }

  async getSceneDelivery(sceneId: string): Promise<SceneDeliveryConfig> {
    const saved = await readJsonIfExists<SceneDeliveryConfig>(path.join(this.sceneDir(sceneId), "delivery.json"));
    if (saved) return saved;
    return {
      sceneId,
      enabled: false,
      channelIds: [],
      mode: "digest",
      maxItems: 8,
      scheduleEnabled: false,
      scheduleTime: "09:00",
      updatedAt: new Date(0).toISOString(),
    };
  }

  async saveSceneDelivery(config: SceneDeliveryConfig): Promise<void> {
    await writeJsonAtomic(path.join(this.sceneDir(config.sceneId), "delivery.json"), config);
  }

  private deliveryLogsFile(): string {
    return path.join(this.root, "delivery-logs.json");
  }

  async appendDeliveryLog(log: DeliveryLogRecord): Promise<void> {
    const list = (await readJsonIfExists<DeliveryLogRecord[]>(this.deliveryLogsFile())) ?? [];
    list.unshift(log);
    await writeJsonAtomic(this.deliveryLogsFile(), list.slice(0, 100));
  }

  async listDeliveryLogs(options: { sceneId?: string; limit?: number } = {}): Promise<DeliveryLogRecord[]> {
    const list = (await readJsonIfExists<DeliveryLogRecord[]>(this.deliveryLogsFile())) ?? [];
    const filtered = options.sceneId ? list.filter((l) => l.sceneId === options.sceneId) : list;
    const limit = Math.max(1, Math.min(100, options.limit ?? 50));
    return filtered.slice(0, limit);
  }

  private alertCooldownsFile(): string {
    return path.join(this.root, "alert-cooldowns.json");
  }

  async getAlertCooldowns(): Promise<Record<string, string>> {
    return (await readJsonIfExists<Record<string, string>>(this.alertCooldownsFile())) ?? {};
  }

  async saveAlertCooldowns(cooldowns: Record<string, string>): Promise<void> {
    await writeJsonAtomic(this.alertCooldownsFile(), cooldowns);
  }

  async getSourcePatrol(sceneId: string): Promise<SourcePatrolConfig> {
    const saved = await readJsonIfExists<SourcePatrolConfig>(path.join(this.sceneDir(sceneId), "source-patrol.json"));
    if (saved) return saved;
    return {
      sceneId,
      enabled: false,
      intervalHours: 6,
      failThreshold: 3,
      autoQuarantine: true,
      failStreaks: {},
      lastQuarantinedIds: [],
      updatedAt: new Date(0).toISOString(),
    };
  }

  async saveSourcePatrol(config: SourcePatrolConfig): Promise<void> {
    await writeJsonAtomic(path.join(this.sceneDir(config.sceneId), "source-patrol.json"), config);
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
