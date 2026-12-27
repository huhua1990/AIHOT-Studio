import type { SceneBundle } from "@aihot-studio/bundle-schema";
import type { HostConfig } from "@aihot-studio/orchestrator";
import type { DiffLevel, ReleaseTarget, SidecarPhase } from "@aihot-studio/protocol";
import type { ValidationReport } from "@aihot-studio/validator";
import type { EncryptedValue } from "../crypto.ts";

/** JSON-safe representation of SceneBundle (binary files base64-encoded for API & storage). */
export interface SerializedSceneBundle {
  manifest: SceneBundle["manifest"];
  site: SceneBundle["site"];
  models: SceneBundle["models"];
  changelog: SceneBundle["changelog"];
  taxonomy: SceneBundle["taxonomy"];
  english: SceneBundle["english"];
  topics: SceneBundle["topics"];
  sources: SceneBundle["sources"];
  selection: SceneBundle["selection"];
  wording: SceneBundle["wording"];
  modules: SceneBundle["modules"];
  prompts: Record<string, string>;
  pages: Record<string, string>;
  publicFiles: Record<string, string>;
  brandFiles: Record<string, string>;
}

export function serializeBundle(bundle: SceneBundle): SerializedSceneBundle {
  const encodeMap = (map: Record<string, Buffer>): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const k of Object.keys(map).sort()) {
      out[k] = map[k].toString("base64");
    }
    return out;
  };
  return {
    manifest: bundle.manifest,
    site: bundle.site,
    models: bundle.models,
    changelog: bundle.changelog,
    taxonomy: bundle.taxonomy,
    english: bundle.english,
    topics: bundle.topics,
    sources: bundle.sources,
    selection: bundle.selection,
    wording: bundle.wording,
    modules: bundle.modules,
    prompts: bundle.prompts,
    pages: bundle.pages,
    publicFiles: encodeMap(bundle.publicFiles),
    brandFiles: encodeMap(bundle.brandFiles),
  };
}

export function deserializeBundle(data: SerializedSceneBundle): SceneBundle {
  const decodeMap = (map: Record<string, string> | undefined): Record<string, Buffer> => {
    const out: Record<string, Buffer> = {};
    for (const [k, b64] of Object.entries(map ?? {})) {
      out[k] = Buffer.from(b64, "base64");
    }
    return out;
  };
  return {
    manifest: data.manifest,
    site: data.site,
    models: data.models,
    changelog: data.changelog,
    taxonomy: data.taxonomy,
    english: data.english,
    topics: data.topics,
    sources: data.sources,
    selection: data.selection,
    wording: data.wording,
    modules: data.modules,
    prompts: data.prompts ?? {},
    pages: data.pages ?? {},
    publicFiles: decodeMap(data.publicFiles),
    brandFiles: decodeMap(data.brandFiles),
  };
}

export interface SceneRecord {
  id: string;
  displayName: string;
  subject: string;
  domain: string;
  engineVersion: string;
  hostId?: string;
  apiPort?: number;
  workerEnabled?: boolean;
  sidecarToken: string;
  activeReleaseId: string | null;
  latestVersion: number;
  createdAt: string;
  updatedAt: string;
}

export interface DraftRecord {
  sceneId: string;
  revision: number;
  bundle: SerializedSceneBundle;
  updatedAt: string;
}

export interface ReleaseRecord {
  id: string;
  sceneId: string;
  version: number;
  manifestHash: string;
  bundleSha256: string;
  engineVersion: string;
  domain: string;
  enabledModules: string[];
  files: Record<string, string>;
  diffLevel: DiffLevel;
  changedFiles: string[];
  requiresNameplates: boolean;
  requiresMigrate: boolean;
  hasSourceChanges: boolean;
  validationSummary: { errors: number; warnings: number };
  validationReport?: ValidationReport;
  note?: string;
  createdAt: string;
}

export interface SecretRecord {
  sceneId: string;
  key: string;
  encrypted: EncryptedValue;
  maskedPreview: string;
  updatedAt: string;
}

export interface DeployEventRecord {
  id: string;
  sceneId: string;
  releaseId: string;
  version: number;
  phase: SidecarPhase;
  level?: DiffLevel;
  message?: string;
  logExcerpt?: string;
  timestamp: string;
}

export interface HeartbeatRecord {
  sceneId: string;
  appliedReleaseId: string;
  appliedVersion: number;
  appliedManifestHash: string;
  phase: SidecarPhase;
  message?: string;
  runtimeMode?: "docker" | "local" | "multitenant";
  siteUrl?: string;
  apiPort?: number;
  workerEnabled?: boolean;
  sceneDir?: string;
  hostname?: string;
  lastSeenAt: string;
}

export type ChannelKind = "feishu" | "dingtalk" | "wecom" | "telegram" | "webhook";

export interface NotificationChannelRecord {
  id: string;
  name: string;
  kind: ChannelKind;
  enabled: boolean;
  targetEncrypted: EncryptedValue;
  secretEncrypted?: EncryptedValue;
  chatId?: string;
  maskedTarget: string;
  createdAt: string;
  updatedAt: string;
}

export interface AlertRulesConfig {
  enabled: boolean;
  channelIds: string[];
  cooldownMinutes: number;
  onInstanceFailed: boolean;
  failingSourcesThreshold: number;
  dailyCostLimitUsd: number;
  updatedAt: string;
}

export type DeliveryMode = "digest" | "stories" | "daily";

export interface SceneDeliveryConfig {
  sceneId: string;
  enabled: boolean;
  channelIds: string[];
  mode: DeliveryMode;
  maxItems: number;
  scheduleEnabled: boolean;
  scheduleTime: string;
  lastSentDate?: string;
  updatedAt: string;
}

export interface DeliveryLogRecord {
  id: string;
  category: "digest" | "alert" | "test";
  sceneId?: string;
  sceneName?: string;
  channelId: string;
  channelName: string;
  channelKind: ChannelKind;
  title: string;
  status: "ok" | "failed";
  error?: string;
  summary?: string;
  createdAt: string;
}

export interface SourcePatrolConfig {
  sceneId: string;
  enabled: boolean;
  intervalHours: number;
  failThreshold: number;
  autoQuarantine: boolean;
  lastRunAt?: string;
  failStreaks: Record<string, number>;
  lastQuarantinedIds: string[];
  updatedAt: string;
}

export interface StudioStore {
  listScenes(): Promise<SceneRecord[]>;
  getScene(sceneId: string): Promise<SceneRecord | null>;
  saveScene(scene: SceneRecord): Promise<void>;
  deleteScene(sceneId: string): Promise<void>;

  getDraft(sceneId: string): Promise<DraftRecord | null>;
  saveDraft(draft: DraftRecord): Promise<void>;

  listReleases(sceneId: string): Promise<ReleaseRecord[]>;
  getRelease(releaseId: string): Promise<ReleaseRecord | null>;
  saveRelease(release: ReleaseRecord, tarball: Buffer): Promise<void>;
  getReleaseTarball(releaseId: string): Promise<Buffer | null>;

  listSecrets(sceneId: string): Promise<SecretRecord[]>;
  getSecret(sceneId: string, key: string): Promise<SecretRecord | null>;
  saveSecret(secret: SecretRecord): Promise<void>;
  deleteSecret(sceneId: string, key: string): Promise<boolean>;

  appendDeployEvent(event: DeployEventRecord): Promise<void>;
  listDeployEvents(sceneId: string, limit?: number): Promise<DeployEventRecord[]>;

  saveHeartbeat(heartbeat: HeartbeatRecord): Promise<void>;
  getHeartbeat(sceneId: string): Promise<HeartbeatRecord | null>;

  getTarget(sceneId: string): Promise<ReleaseTarget | null>;

  listHosts(): Promise<HostConfig[]>;
  saveHost(host: HostConfig): Promise<void>;
  deleteHost(hostId: string): Promise<boolean>;

  listChannels(): Promise<NotificationChannelRecord[]>;
  getChannel(channelId: string): Promise<NotificationChannelRecord | null>;
  saveChannel(channel: NotificationChannelRecord): Promise<void>;
  deleteChannel(channelId: string): Promise<boolean>;

  getAlertRules(): Promise<AlertRulesConfig>;
  saveAlertRules(rules: AlertRulesConfig): Promise<void>;

  getSceneDelivery(sceneId: string): Promise<SceneDeliveryConfig>;
  saveSceneDelivery(config: SceneDeliveryConfig): Promise<void>;

  appendDeliveryLog(log: DeliveryLogRecord): Promise<void>;
  listDeliveryLogs(options?: { sceneId?: string; limit?: number }): Promise<DeliveryLogRecord[]>;

  getAlertCooldowns(): Promise<Record<string, string>>;
  saveAlertCooldowns(cooldowns: Record<string, string>): Promise<void>;

  getSourcePatrol(sceneId: string): Promise<SourcePatrolConfig>;
  saveSourcePatrol(config: SourcePatrolConfig): Promise<void>;
}
