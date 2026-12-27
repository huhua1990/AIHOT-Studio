export type DiffLevel = "none" | "L1" | "L2" | "L3";

export interface ValidationIssue {
  level: "error" | "warning";
  code: string;
  file: string;
  message: string;
}

export interface ValidationReport {
  ok: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

export interface DiffResult {
  level: DiffLevel;
  changedFiles: string[];
  requiresNameplates: boolean;
  requiresMigrate: boolean;
  hasSourceChanges: boolean;
  domainChanged: boolean;
}

export type BlueprintSector = "tech" | "business" | "industry" | "culture";

export interface BlueprintMeta {
  id: string;
  name: string;
  defaultSceneId: string;
  subject: string;
  sector?: BlueprintSector;
  tagline: string;
  description: string;
  categories: string[];
  sourceCount: number;
  promptCount: number;
  accent: "teal" | "emerald" | "amber" | "vermilion";
  origin?: "builtin" | "community";
  createdAt?: string;
  sourceUrl?: string;
  savedFromSceneId?: string;
}

export interface ModuleMeta {
  name: string;
  packageName: string;
  version: string;
  displayName: string;
  description: string;
  engineCompat: string;
  envKeys: string[];
  origin?: "builtin" | "community";
  usedByScenes?: string[];
  installedAt?: string;
  gitUrl?: string;
  gitRef?: string;
  subDir?: string;
  configSchema: {
    type: "object";
    properties?: Record<
      string,
      { type: "string" | "number" | "boolean" | "object" | "array"; description?: string; default?: unknown; format?: string }
    >;
    required?: string[];
  };
}

export interface HeartbeatRecord {
  sceneId: string;
  appliedReleaseId: string;
  appliedVersion: number;
  appliedManifestHash: string;
  phase: string;
  message?: string;
  runtimeMode?: "docker" | "local" | "multitenant";
  siteUrl?: string;
  apiPort?: number;
  workerEnabled?: boolean;
  sceneDir?: string;
  hostname?: string;
  lastSeenAt: string;
}

export interface DeployEventRecord {
  id: string;
  sceneId: string;
  releaseId: string;
  version: number;
  phase: string;
  level?: DiffLevel;
  message?: string;
  logExcerpt?: string;
  timestamp: string;
}

export interface ReleaseSummary {
  id: string;
  sceneId: string;
  version: number;
  manifestHash: string;
  bundleSha256: string;
  engineVersion: string;
  domain: string;
  enabledModules: string[];
  diffLevel: DiffLevel;
  changedFiles: string[];
  requiresNameplates: boolean;
  requiresMigrate: boolean;
  hasSourceChanges: boolean;
  validationSummary: { errors: number; warnings: number };
  note?: string;
  createdAt: string;
}

export interface SceneSummary {
  id: string;
  displayName: string;
  subject: string;
  domain: string;
  engineVersion: string;
  hostId?: string;
  apiPort?: number;
  workerEnabled?: boolean;
  managedState?: "running" | "starting" | "stopped";
  activeReleaseId: string | null;
  latestVersion: number;
  sidecarTokenHint: string;
  enabledModules: string[];
  draftRevision: number;
  activeVersion: number | null;
  activeDiffLevel: DiffLevel | null;
  pendingDiffLevel: DiffLevel | null;
  sourceCount: number;
  promptCount: number;
  heartbeat: HeartbeatRecord | null;
  updatedAt: string;
}

export interface SourceDef {
  id: string;
  name: string;
  kind: string;
  config: Record<string, unknown>;
  tier: string;
  owner_entity_id?: string | null;
  participation_mode: string;
  interval_minutes?: number;
  tags?: string[];
  site_fulltext?: boolean;
  syndicate_fulltext?: boolean;
  enabled?: boolean;
}

export interface SerializedSceneBundle {
  manifest: {
    sceneId: string;
    domain: string;
    engineVersion: string;
    enabledModules: string[];
    sourceRef?: string;
  };
  site: {
    EDITION_TIMES: { daily: string; weekly: string; monthly: string };
    SITE: Record<string, unknown> & {
      name: string;
      subject: string;
      homeTitle: string;
      description: string;
      tagline: string;
      mcpPrefix: string;
      crawlerName: string;
    };
    NAV: { hidden: Array<"/hot" | "/topics"> };
    ITEM_COPY: { reasonLabel: string; showScore: boolean };
    SOURCE_DEFAULTS: { siteFulltext: boolean };
    PUBLIC_CATEGORIES: { merge: Record<string, string>; feedLabels: Record<string, string> };
    [key: string]: unknown;
  };
  models: { PRESETS: Record<string, unknown>; DEFAULTS: Record<string, string> };
  changelog: Record<string, unknown>;
  taxonomy: Record<string, unknown>;
  english: Record<string, unknown>;
  topics: Record<string, unknown>;
  sources: { $comment?: string; sources: SourceDef[] };
  selection: {
    thresholds: Record<string, number>;
    classes: Record<string, { label: string; threshold: number }>;
    understandFloor: number;
    browseFloor: number;
  };
  wording: { rules: Array<{ pattern: { source: string; flags: string }; instruction: string }> };
  modules: { enabled: Record<string, Record<string, unknown>> };
  prompts: Record<string, string>;
  pages: Record<string, string>;
  publicFiles: Record<string, string>;
  brandFiles: Record<string, string>;
}

export interface SecretSummary {
  key: string;
  maskedPreview: string;
  updatedAt: string;
}

export interface HostConfig {
  id: string;
  label: string;
  kind: "local" | "ssh";
  runtimeMode?: "docker" | "local" | "multitenant";
  engineRepoPath?: string;
  engineRef?: string;
  pgAdminUrl?: string;
  pgContainer?: string;
  portRangeStart?: number;
  mtApiUrl?: string;
  mtControlToken?: string;
  mtDatabaseUrl?: string;
  sshHost?: string;
  sshUser?: string;
  sshPort?: number;
  scenesRoot: string;
  caddyContainer?: string;
  createdAt: string;
}

export interface SourceHealthResult {
  id: string;
  name: string;
  kind: string;
  status: "healthy" | "degraded" | "failed" | "skipped";
  url: string | null;
  httpStatus: number | null;
  latencyMs: number | null;
  itemCount: number | null;
  sampleTitles: string[];
  message: string;
}

export interface SourceHealthReport {
  checkedAt: string;
  total: number;
  healthy: number;
  degraded: number;
  failed: number;
  skipped: number;
  results: SourceHealthResult[];
}

export interface PromptCompareResult {
  baseline: PromptTestResult;
  candidate: PromptTestResult;
  delta: {
    tokensDelta: number;
    latencyDeltaMs: number;
    scoreDelta: number | null;
    decisionChanged: boolean;
  };
}

export interface DiscoveredSourceCandidate {
  origin: "llm" | "catalog";
  reason: string;
  source: SourceDef;
  health?: SourceHealthReport["results"][number];
}

export interface SourceDiscoveryReport {
  mode: "llm" | "catalog";
  topic: string;
  discoveredAt: string;
  candidates: DiscoveredSourceCandidate[];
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

export interface PromptTestResult {
  mode: "llm" | "preview";
  promptName: string;
  expandedPrompt: string;
  missingIncludes: string[];
  cycles: string[];
  estimatedTokens: number;
  latencyMs: number;
  output: string;
  simulatedScore?: number;
  threshold?: number;
  wouldSelect?: boolean;
  model?: string;
}

export interface SceneCockpitMetrics {
  sceneId: string;
  available: boolean;
  error?: string;
  articlesTotal: number;
  articles24h: number;
  selectedTotal: number;
  selected24h: number;
  storiesTotal: number;
  enabledSources: number;
  failingSources: number;
  latestDailyKey: string | null;
  latestDailyAt: string | null;
  llmCalls24h: number;
  llmCost24h: number;
  llmCurrency: string;
}

export interface CockpitTotals {
  sceneCount: number;
  onlineScenes: number;
  articlesTotal: number;
  articles24h: number;
  selectedTotal: number;
  selected24h: number;
  selectRate24h: number;
  storiesTotal: number;
  enabledSources: number;
  failingSources: number;
  llmCalls24h: number;
  llmCost24h: number;
  llmCurrency: string;
}

export interface CockpitReport {
  generatedAt: string;
  totals: CockpitTotals;
  scenes: SceneCockpitMetrics[];
}

export type ChannelKind = "feishu" | "dingtalk" | "wecom" | "telegram" | "webhook";
export type DeliveryMode = "digest" | "stories" | "daily";

export interface NotificationChannelView {
  id: string;
  name: string;
  kind: ChannelKind;
  enabled: boolean;
  hasSecret: boolean;
  chatId: string;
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

export interface DigestPreview {
  sceneId: string;
  sceneName: string;
  mode: DeliveryMode;
  dailyKey: string | null;
  dailyAt: string | null;
  dailySummary: string;
  items: Array<{
    title: string;
    url?: string;
    summary?: string;
    score?: number | null;
    category?: string | null;
  }>;
  message: {
    title: string;
    summary: string;
    siteUrl?: string;
  };
}

export interface SceneLogsResponse {
  mode: string;
  role: "api" | "worker";
  logPath: string | null;
  content: string | null;
  events: DeployEventRecord[];
}

export interface TierMetrics {
  total: number;
  tp: number;
  fp: number;
  tn: number;
  fn: number;
  accuracy: number;
  precision: number;
  recall: number;
  f1: number;
}

export interface SelectionEvalReport {
  overall: TierMetrics;
  byTier: Record<string, TierMetrics>;
  currentThresholds: Record<string, number>;
  recommendedThresholds: Record<string, number>;
  misclassified: Array<{
    id: string;
    title: string;
    tier: string;
    expectedSelected: boolean;
    predictedSelected: boolean;
    averageScore: number;
    threshold: number;
  }>;
}

export interface CompatibilityAuditReport {
  targetEngineVersion: string;
  total: number;
  passed: number;
  failed: number;
  results: Array<{
    sceneId: string;
    ok: boolean;
    previousEngineVersion: string;
    targetEngineVersion: string;
    errors: ValidationIssue[];
    warnings: ValidationIssue[];
    incompatibleModules: string[];
    manifestHash: string | null;
    durationMs: number;
  }>;
  timestamp: string;
}

export interface SceneDetailResponse {
  scene: {
    id: string;
    displayName: string;
    subject: string;
    domain: string;
    engineVersion: string;
    activeReleaseId: string | null;
    latestVersion: number;
    sidecarTokenHint: string;
    createdAt: string;
    updatedAt: string;
  };
  sidecarToken: string;
  draft: {
    sceneId: string;
    revision: number;
    bundle: SerializedSceneBundle;
    updatedAt: string;
  };
  validation: ValidationReport | null;
  diff: DiffResult | null;
  releases: ReleaseSummary[];
  secrets: SecretSummary[];
  events: DeployEventRecord[];
  heartbeat: HeartbeatRecord | null;
}

async function reqJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    throw new Error(data?.error || `HTTP ${res.status}`);
  }
  return data as T;
}

export const studioApi = {
  getCockpit: () => reqJson<CockpitReport>("/api/studio/v1/cockpit"),
  listModules: () => reqJson<{ modules: ModuleMeta[] }>("/api/studio/v1/modules"),
  listBlueprints: () => reqJson<{ blueprints: BlueprintMeta[] }>("/api/studio/v1/blueprints"),
  installModule: (payload: {
    mode: "git" | "json";
    gitUrl?: string;
    ref?: string;
    subDir?: string;
    meta?: unknown;
  }) =>
    reqJson<{ module: ModuleMeta }>("/api/studio/v1/modules/install", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  uninstallModule: (name: string) =>
    reqJson<{ ok: boolean }>(`/api/studio/v1/modules/${encodeURIComponent(name)}`, { method: "DELETE" }),
  installBlueprint: (payload: {
    mode: "url" | "json";
    url?: string;
    id?: string;
    name?: string;
    tagline?: string;
    description?: string;
    bundle?: unknown;
  }) =>
    reqJson<{ blueprint: BlueprintMeta }>("/api/studio/v1/blueprints/install", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  saveSceneAsBlueprint: (
    sceneId: string,
    payload: { blueprintId?: string; name?: string; tagline?: string; description?: string },
  ) =>
    reqJson<{ blueprint: BlueprintMeta }>(`/api/studio/v1/scenes/${encodeURIComponent(sceneId)}/save-blueprint`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  deleteBlueprint: (blueprintId: string) =>
    reqJson<{ ok: boolean }>(`/api/studio/v1/blueprints/${encodeURIComponent(blueprintId)}`, { method: "DELETE" }),
  listScenes: () => reqJson<{ scenes: SceneSummary[] }>("/api/studio/v1/scenes"),
  getScene: (id: string) => reqJson<SceneDetailResponse>(`/api/studio/v1/scenes/${encodeURIComponent(id)}`),
  createScene: (payload: Record<string, unknown>) =>
    reqJson<{ scene: { id: string }; generation?: { mode: "llm" | "heuristic"; summary: string } }>("/api/studio/v1/scenes", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  deleteScene: (id: string) =>
    reqJson<{ ok: boolean }>(`/api/studio/v1/scenes/${encodeURIComponent(id)}`, { method: "DELETE" }),
  saveDraft: (id: string, expectedRevision: number, bundle: SerializedSceneBundle) =>
    reqJson<{
      revision: number;
      updatedAt: string;
      validation: ValidationReport | null;
      diff: DiffResult | null;
    }>(`/api/studio/v1/scenes/${encodeURIComponent(id)}/draft`, {
      method: "PUT",
      body: JSON.stringify({ expectedRevision, bundle }),
    }),
  publish: (id: string, note?: string) =>
    reqJson<{ release: ReleaseSummary }>(`/api/studio/v1/scenes/${encodeURIComponent(id)}/publish`, {
      method: "POST",
      body: JSON.stringify({ note }),
    }),
  rollback: (id: string, releaseId: string) =>
    reqJson<{ ok: boolean }>(`/api/studio/v1/scenes/${encodeURIComponent(id)}/rollback`, {
      method: "POST",
      body: JSON.stringify({ releaseId }),
    }),
  putSecret: (id: string, key: string, value: string) =>
    reqJson<SecretSummary>(`/api/studio/v1/scenes/${encodeURIComponent(id)}/secrets/${encodeURIComponent(key)}`, {
      method: "PUT",
      body: JSON.stringify({ value }),
    }),
  deleteSecret: (id: string, key: string) =>
    reqJson<{ ok: boolean }>(`/api/studio/v1/scenes/${encodeURIComponent(id)}/secrets/${encodeURIComponent(key)}`, {
      method: "DELETE",
    }),
  exportUrl: (id: string) => `/api/studio/v1/scenes/${encodeURIComponent(id)}/export`,
  evalSelection: (id: string, goldJsonl: string) =>
    reqJson<{ report: SelectionEvalReport }>(`/api/studio/v1/scenes/${encodeURIComponent(id)}/eval-selection`, {
      method: "POST",
      body: JSON.stringify({ goldJsonl }),
    }),
  auditCompatibility: (targetEngineVersion: string) =>
    reqJson<{ report: CompatibilityAuditReport }>("/api/studio/v1/audit/compatibility", {
      method: "POST",
      body: JSON.stringify({ targetEngineVersion }),
    }),
  listHosts: () => reqJson<{ hosts: HostConfig[] }>("/api/studio/v1/hosts"),
  saveHost: (payload: Partial<HostConfig>) =>
    reqJson<{ host: HostConfig }>("/api/studio/v1/hosts", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  startScene: (id: string, payload: { apiPort?: number; workerEnabled?: boolean; hostId?: string } = {}) =>
    reqJson<{ ok: boolean; apiPort: number; workerEnabled: boolean; sceneDir: string; autoPublished: boolean }>(
      `/api/studio/v1/scenes/${encodeURIComponent(id)}/start`,
      { method: "POST", body: JSON.stringify(payload) },
    ),
  stopScene: (id: string) =>
    reqJson<{ ok: boolean }>(`/api/studio/v1/scenes/${encodeURIComponent(id)}/stop`, { method: "POST" }),
  setSceneWorker: (id: string, enabled: boolean) =>
    reqJson<{ ok: boolean; workerEnabled: boolean; restarted: boolean }>(
      `/api/studio/v1/scenes/${encodeURIComponent(id)}/worker`,
      { method: "POST", body: JSON.stringify({ enabled }) },
    ),
  checkSources: (id: string, sourceIds?: string[]) =>
    reqJson<{ report: SourceHealthReport }>(`/api/studio/v1/scenes/${encodeURIComponent(id)}/sources/check`, {
      method: "POST",
      body: JSON.stringify(sourceIds ? { sourceIds } : {}),
    }),
  discoverSources: (
    id: string,
    payload: { topic?: string; keywords?: string; probeHealth?: boolean; limit?: number },
  ) =>
    reqJson<{ report: SourceDiscoveryReport }>(`/api/studio/v1/scenes/${encodeURIComponent(id)}/sources/discover`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getSourcePatrol: (id: string) =>
    reqJson<{ patrol: SourcePatrolConfig }>(`/api/studio/v1/scenes/${encodeURIComponent(id)}/sources/patrol`),
  saveSourcePatrol: (id: string, payload: Partial<SourcePatrolConfig>) =>
    reqJson<{ patrol: SourcePatrolConfig }>(`/api/studio/v1/scenes/${encodeURIComponent(id)}/sources/patrol`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  runSourcePatrol: (id: string, quarantineNow = false) =>
    reqJson<{ report: SourceHealthReport; patrol: SourcePatrolConfig; quarantinedIds: string[] }>(
      `/api/studio/v1/scenes/${encodeURIComponent(id)}/sources/patrol/run`,
      { method: "POST", body: JSON.stringify({ quarantineNow }) },
    ),
  comparePrompt: (
    id: string,
    payload: {
      promptName: string;
      baselineContent?: string;
      candidateContent: string;
      sampleTitle: string;
      sampleBody: string;
      sampleTier?: string;
    },
  ) =>
    reqJson<{ comparison: PromptCompareResult }>(`/api/studio/v1/scenes/${encodeURIComponent(id)}/prompts/compare`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  testPrompt: (
    id: string,
    payload: { promptName: string; promptContent?: string; sampleTitle: string; sampleBody: string; sampleTier?: string },
  ) =>
    reqJson<{ result: PromptTestResult }>(`/api/studio/v1/scenes/${encodeURIComponent(id)}/prompts/test`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  restartScene: (id: string) =>
    reqJson<{ ok: boolean }>(`/api/studio/v1/scenes/${encodeURIComponent(id)}/restart`, { method: "POST" }),
  getSceneLogs: (id: string, role: "api" | "worker" = "api", lines = 120) =>
    reqJson<SceneLogsResponse>(
      `/api/studio/v1/scenes/${encodeURIComponent(id)}/logs?role=${encodeURIComponent(role)}&lines=${lines}`,
    ),
  deleteHost: (hostId: string) =>
    reqJson<{ ok: boolean }>(`/api/studio/v1/hosts/${encodeURIComponent(hostId)}`, { method: "DELETE" }),

  listChannels: () => reqJson<{ channels: NotificationChannelView[] }>("/api/studio/v1/channels"),
  saveChannel: (payload: {
    id?: string;
    name: string;
    kind: ChannelKind;
    enabled?: boolean;
    target?: string;
    secret?: string;
    clearSecret?: boolean;
    chatId?: string;
  }) =>
    reqJson<{ channel: NotificationChannelView }>("/api/studio/v1/channels", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  deleteChannel: (channelId: string) =>
    reqJson<{ ok: boolean }>(`/api/studio/v1/channels/${encodeURIComponent(channelId)}`, { method: "DELETE" }),
  testChannel: (channelId: string) =>
    reqJson<{ ok: boolean; error?: string }>(`/api/studio/v1/channels/${encodeURIComponent(channelId)}/test`, {
      method: "POST",
    }),
  getAlertRules: () => reqJson<{ rules: AlertRulesConfig }>("/api/studio/v1/alerts/rules"),
  saveAlertRules: (payload: Partial<AlertRulesConfig>) =>
    reqJson<{ rules: AlertRulesConfig }>("/api/studio/v1/alerts/rules", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  checkAlerts: (ignoreCooldown = false) =>
    reqJson<{ checkedScenes: number; triggered: number; sent: number; failed: number }>(
      "/api/studio/v1/alerts/check",
      { method: "POST", body: JSON.stringify({ ignoreCooldown }) },
    ),
  listDeliveryLogs: (options?: { sceneId?: string; limit?: number }) => {
    const qs = new URLSearchParams();
    if (options?.sceneId) qs.set("sceneId", options.sceneId);
    if (options?.limit) qs.set("limit", String(options.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return reqJson<{ logs: DeliveryLogRecord[] }>(`/api/studio/v1/delivery/logs${suffix}`);
  },
  getSceneDelivery: (id: string) =>
    reqJson<{ config: SceneDeliveryConfig }>(`/api/studio/v1/scenes/${encodeURIComponent(id)}/delivery`),
  saveSceneDelivery: (id: string, payload: Partial<SceneDeliveryConfig>) =>
    reqJson<{ config: SceneDeliveryConfig }>(`/api/studio/v1/scenes/${encodeURIComponent(id)}/delivery`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  previewSceneDelivery: (id: string, payload: { mode?: DeliveryMode; maxItems?: number }) =>
    reqJson<{ digest: DigestPreview }>(`/api/studio/v1/scenes/${encodeURIComponent(id)}/delivery/preview`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  sendSceneDelivery: (id: string, payload: { mode?: DeliveryMode; maxItems?: number; channelIds?: string[] }) =>
    reqJson<{
      digest: DigestPreview;
      sent: number;
      failed: number;
      results: Array<{ channelId: string; channelName: string; ok: boolean; error?: string }>;
    }>(`/api/studio/v1/scenes/${encodeURIComponent(id)}/delivery/send`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
};
