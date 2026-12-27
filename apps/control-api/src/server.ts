import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import cors from "@fastify/cors";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance } from "fastify";
import {
  loadBundleFromDir,
  sha256Buffer,
  type ModuleMeta,
  type ReleaseMeta,
  type SceneBundle,
} from "@aihot-studio/bundle-schema";
import { compileBundle } from "@aihot-studio/compiler";
import { extractFromAihotRepo } from "@aihot-studio/extractor";
import {
  evaluateSelectionThresholds,
  generateSceneBundleWithAi,
  parseGoldJsonl,
  runCompatibilityAudit,
  type HostConfig,
} from "@aihot-studio/orchestrator";
import {
  computeReleaseDiff,
  type DiffResult,
  type ReleaseSnapshotMeta,
  type ReleaseTarget,
  type SidecarStatusReport,
} from "@aihot-studio/protocol";
import { validateBundle, type ValidationReport } from "@aihot-studio/validator";
import { createBundleFromBlueprint, listBlueprints } from "./blueprints.ts";
import { aggregateCockpitTotals, collectSceneMetrics, type SceneCockpitMetrics } from "./cockpit.ts";
import { encryptSecret, generateSidecarToken, loadOrCreateMasterKey, maskSecret, verifyToken } from "./crypto.ts";
import {
  deleteCommunityBlueprint,
  getCommunityBlueprint,
  installCommunityBlueprintFromUrl,
  installCommunityModuleFromGit,
  installCommunityModuleFromJson,
  listCommunityBlueprints,
  listEnrichedModules,
  loadMergedModuleRegistry,
  MarketplaceError,
  saveCommunityBlueprint,
  uninstallCommunityModule,
} from "./marketplace.ts";
import {
  collectSceneDigest,
  evaluateOperationalAlerts,
  maskChannelTarget,
  sendNotification,
  type NotificationMessage,
} from "./notifications.ts";
import {
  buildMtSyncPayload,
  deriveMtSchema,
  LocalMultiTenantSupervisor,
  MultiTenantClient,
} from "./multitenant-client.ts";
import { runPromptTest, comparePromptVariants } from "./prompt-playground.ts";
import { allocateScenePort, buildSceneDatabaseUrl, deriveSceneDbName, LocalRuntimeSupervisor } from "./runtime-supervisor.ts";
import { discoverSourcesForScene } from "./source-discovery.ts";
import { checkSourcesHealth } from "./source-health.ts";
import { SidecarEventBus } from "./sse.ts";
import { FileStudioStore } from "./store/file-store.ts";
import {
  deserializeBundle,
  serializeBundle,
  type AlertRulesConfig,
  type ChannelKind,
  type DeliveryMode,
  type NotificationChannelRecord,
  type ReleaseRecord,
  type SceneDeliveryConfig,
  type SceneRecord,
  type SerializedSceneBundle,
  type SourcePatrolConfig,
  type StudioStore,
} from "./store/types.ts";
import { createDefaultBundle } from "./template.ts";

const execFileAsync = promisify(execFile);

export interface ControlServerOptions {
  dataDir: string;
  registryDir: string;
  webDistDir?: string;
  masterKey?: string;
  store?: StudioStore;
  disableScheduler?: boolean;
  notificationFetch?: typeof fetch;
  sourceFetch?: typeof fetch;
  mtFetch?: typeof fetch;
}

interface CompileResult {
  meta: ReleaseMeta;
  tarball: Buffer;
  bundleSha256: string;
}

async function compileToTarball(
  bundle: SceneBundle,
  registry: Record<string, ModuleMeta>,
  includeTarball: boolean,
): Promise<CompileResult> {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "aihot-studio-rel-"));
  const outDir = path.join(tmp, "compiled");
  const tarPath = path.join(tmp, "bundle.tar.gz");
  try {
    const meta = await compileBundle(bundle, outDir, { registry });
    if (!includeTarball) {
      return { meta, tarball: Buffer.alloc(0), bundleSha256: "" };
    }
    await execFileAsync("tar", ["-czf", tarPath, "-C", outDir, "."]);
    const tarball = await readFile(tarPath);
    return { meta, tarball, bundleSha256: sha256Buffer(tarball) };
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

function releaseToSnapshot(rel: ReleaseRecord): ReleaseSnapshotMeta {
  return {
    engineVersion: rel.engineVersion,
    domain: rel.domain,
    enabledModules: rel.enabledModules,
    files: rel.files,
  };
}

function releaseToTarget(rel: ReleaseRecord, isRollback = false): ReleaseTarget {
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
    ...(isRollback ? { isRollback: true } : {}),
  };
}

function safeChannelView(ch: NotificationChannelRecord) {
  return {
    id: ch.id,
    name: ch.name,
    kind: ch.kind,
    enabled: ch.enabled,
    hasSecret: Boolean(ch.secretEncrypted),
    chatId: ch.chatId ?? "",
    maskedTarget: ch.maskedTarget,
    createdAt: ch.createdAt,
    updatedAt: ch.updatedAt,
  };
}

const VALID_CHANNEL_KINDS = new Set<ChannelKind>(["feishu", "dingtalk", "wecom", "telegram", "webhook"]);
const VALID_DELIVERY_MODES = new Set<DeliveryMode>(["digest", "stories", "daily"]);

function formatLocalHHMM(d: Date): string {
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function formatLocalDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function safeSceneView(scene: SceneRecord) {
  return {
    id: scene.id,
    displayName: scene.displayName,
    subject: scene.subject,
    domain: scene.domain,
    engineVersion: scene.engineVersion,
    hostId: scene.hostId,
    apiPort: scene.apiPort,
    workerEnabled: scene.workerEnabled,
    activeReleaseId: scene.activeReleaseId,
    latestVersion: scene.latestVersion,
    createdAt: scene.createdAt,
    updatedAt: scene.updatedAt,
    sidecarTokenHint: maskSecret(scene.sidecarToken),
  };
}

export async function createControlServer(options: ControlServerOptions): Promise<{
  app: FastifyInstance;
  store: StudioStore;
  bus: SidecarEventBus;
}> {
  const store = options.store ?? new FileStudioStore(options.dataDir);
  const masterKey = await loadOrCreateMasterKey(options.dataDir, options.masterKey);
  const bus = new SidecarEventBus();
  const supervisor = new LocalRuntimeSupervisor();
  const mtSupervisor = new LocalMultiTenantSupervisor();
  const notifyFetch = options.notificationFetch ?? fetch;
  const sourceFetch = options.sourceFetch ?? fetch;
  const mtFetch = options.mtFetch ?? fetch;

  const app = Fastify({
    logger: false,
    bodyLimit: 20 * 1024 * 1024, // allow rich scene bundles with brand assets
  });

  await app.register(cors, { origin: true });

  async function resolveSceneDbContext(
    scene: SceneRecord,
    hosts?: HostConfig[],
  ): Promise<{ databaseUrl: string | null; pgContainer?: string; schema?: string }> {
    const hostList = hosts ?? (await store.listHosts());
    const defaultHost = hostList.find((h) => h.id === "local") ?? hostList[0];
    const host = hostList.find((h) => h.id === scene.hostId) ?? defaultHost;
    if (host?.runtimeMode === "multitenant" && host.mtDatabaseUrl?.trim()) {
      return {
        databaseUrl: host.mtDatabaseUrl.trim(),
        pgContainer: host.pgContainer,
        schema: deriveMtSchema(scene.id),
      };
    }
    const databaseUrl = host?.pgAdminUrl?.trim()
      ? buildSceneDatabaseUrl(host.pgAdminUrl.trim(), deriveSceneDbName(scene.id))
      : null;
    return { databaseUrl, pgContainer: host?.pgContainer };
  }

  async function dispatchToChannels(
    channelIds: string[],
    message: NotificationMessage,
    opts: { category: "digest" | "alert" | "test"; sceneId?: string; sceneName?: string },
  ): Promise<{ sent: number; failed: number; results: Array<{ channelId: string; channelName: string; ok: boolean; error?: string }> }> {
    const allChannels = await store.listChannels();
    const idSet = new Set(channelIds);
    const targets = allChannels.filter((c) => idSet.has(c.id) && c.enabled);
    let sent = 0;
    let failed = 0;
    const results: Array<{ channelId: string; channelName: string; ok: boolean; error?: string }> = [];

    for (const ch of targets) {
      const res = await sendNotification(ch, masterKey, message, notifyFetch);
      if (res.ok) sent += 1;
      else failed += 1;
      results.push({ channelId: ch.id, channelName: ch.name, ok: res.ok, ...(res.error ? { error: res.error } : {}) });
      await store.appendDeliveryLog({
        id: `dl_${randomUUID().slice(0, 12)}`,
        category: opts.category,
        ...(opts.sceneId ? { sceneId: opts.sceneId } : {}),
        ...(opts.sceneName ? { sceneName: opts.sceneName } : {}),
        channelId: ch.id,
        channelName: ch.name,
        channelKind: ch.kind,
        title: message.title,
        status: res.ok ? "ok" : "failed",
        ...(res.error ? { error: res.error } : {}),
        summary: message.summary.slice(0, 160),
        createdAt: new Date().toISOString(),
      });
    }

    return { sent, failed, results };
  }

  async function runAlertsCheck(ignoreCooldown = false) {
    const [rules, scenes, hosts, cooldowns] = await Promise.all([
      store.getAlertRules(),
      store.listScenes(),
      store.listHosts(),
      store.getAlertCooldowns(),
    ]);

    const sceneEntries = await Promise.all(
      scenes.map(async (scene) => {
        const [heartbeat, dbCtx] = await Promise.all([
          store.getHeartbeat(scene.id),
          resolveSceneDbContext(scene, hosts),
        ]);
        const metrics = await collectSceneMetrics(scene.id, dbCtx.databaseUrl, dbCtx.pgContainer, undefined, dbCtx.schema);
        return { scene, heartbeat, metrics };
      }),
    );

    const metricsMap = new Map<string, SceneCockpitMetrics>();
    for (const entry of sceneEntries) metricsMap.set(entry.scene.id, entry.metrics);

    const now = new Date();
    const alerts = evaluateOperationalAlerts({
      rules,
      scenes: sceneEntries.map((e) => ({ scene: e.scene, heartbeat: e.heartbeat })),
      metricsMap,
      cooldowns,
      now,
      ignoreCooldown,
    });

    if (rules.channelIds.length === 0 || alerts.length === 0) {
      return { checkedScenes: scenes.length, triggered: alerts.length, sent: 0, failed: 0 };
    }

    let sent = 0;
    let failed = 0;
    const nextCooldowns = { ...cooldowns };
    for (const alert of alerts) {
      const outcome = await dispatchToChannels(rules.channelIds, alert.message, {
        category: "alert",
        sceneId: alert.sceneId,
        sceneName: alert.sceneName,
      });
      sent += outcome.sent;
      failed += outcome.failed;
      if (outcome.sent > 0) {
        nextCooldowns[alert.dedupeKey] = now.toISOString();
      }
    }
    await store.saveAlertCooldowns(nextCooldowns);
    return { checkedScenes: scenes.length, triggered: alerts.length, sent, failed };
  }

  async function runSourcePatrol(sceneId: string, quarantineNow = false) {
    const draft = await store.getDraft(sceneId);
    if (!draft) return null;
    const patrol = await store.getSourcePatrol(sceneId);
    const allSources = draft.bundle.sources?.sources ?? [];
    const enabledSources = allSources.filter((s) => s.enabled !== false);
    const report = await checkSourcesHealth(enabledSources, { fetchImpl: sourceFetch });

    const nextStreaks: Record<string, number> = { ...patrol.failStreaks };
    const quarantinedIds: string[] = [];
    const shouldQuarantine = quarantineNow || patrol.autoQuarantine;

    for (const r of report.results) {
      if (r.status === "healthy") {
        delete nextStreaks[r.id];
      } else if (r.status === "failed") {
        const nextCount = (nextStreaks[r.id] ?? 0) + 1;
        nextStreaks[r.id] = nextCount;
        if (shouldQuarantine && nextCount >= Math.max(1, patrol.failThreshold)) {
          quarantinedIds.push(r.id);
        }
      }
    }

    if (quarantinedIds.length > 0) {
      const qSet = new Set(quarantinedIds);
      const updatedSources = allSources.map((s) => (qSet.has(s.id) ? { ...s, enabled: false } : s));
      await store.saveDraft({
        ...draft,
        revision: draft.revision + 1,
        bundle: {
          ...draft.bundle,
          sources: {
            ...draft.bundle.sources,
            sources: updatedSources,
          },
        },
        updatedAt: new Date().toISOString(),
      });
    }

    const updatedPatrol: SourcePatrolConfig = {
      ...patrol,
      lastRunAt: new Date().toISOString(),
      failStreaks: nextStreaks,
      lastQuarantinedIds: quarantinedIds,
      updatedAt: new Date().toISOString(),
    };
    await store.saveSourcePatrol(updatedPatrol);
    return { report, patrol: updatedPatrol, quarantinedIds };
  }

  let schedulerTicking = false;
  async function runSchedulerTick() {
    if (schedulerTicking) return;
    schedulerTicking = true;
    try {
      const now = new Date();
      const hhmm = formatLocalHHMM(now);
      const today = formatLocalDate(now);

      const [scenes, hosts, alertRules] = await Promise.all([
        store.listScenes(),
        store.listHosts(),
        store.getAlertRules(),
      ]);

      for (const scene of scenes) {
        const cfg = await store.getSceneDelivery(scene.id);
        if (!cfg.enabled || !cfg.scheduleEnabled || cfg.channelIds.length === 0) continue;
        if (cfg.scheduleTime !== hhmm || cfg.lastSentDate === today) continue;
        try {
          const [dbCtx, hb] = await Promise.all([
            resolveSceneDbContext(scene, hosts),
            store.getHeartbeat(scene.id),
          ]);
          const digest = await collectSceneDigest(scene, dbCtx.databaseUrl, dbCtx.pgContainer, {
            mode: cfg.mode,
            maxItems: cfg.maxItems,
            siteUrl: hb?.siteUrl,
          });
          await dispatchToChannels(cfg.channelIds, digest.message, {
            category: "digest",
            sceneId: scene.id,
            sceneName: scene.displayName,
          });
          await store.saveSceneDelivery({ ...cfg, lastSentDate: today, updatedAt: new Date().toISOString() });
        } catch {
          // Keep scheduler alive even if one scene DB is temporarily unavailable.
        }
      }

      if (alertRules.enabled && alertRules.channelIds.length > 0) {
        await runAlertsCheck(false);
      }

      for (const scene of scenes) {
        const patrol = await store.getSourcePatrol(scene.id);
        if (!patrol.enabled) continue;
        const intervalMs = Math.max(1, patrol.intervalHours) * 3_600_000;
        const lastMs = patrol.lastRunAt ? Date.parse(patrol.lastRunAt) : 0;
        if (Number.isFinite(lastMs) && now.getTime() - lastMs < intervalMs) continue;
        try {
          await runSourcePatrol(scene.id, false);
        } catch {
          // Keep scheduler alive if one scene's patrol fails.
        }
      }
    } catch {
      // Ignore transient scheduler errors.
    } finally {
      schedulerTicking = false;
    }
  }

  let schedulerTimer: NodeJS.Timeout | null = null;
  if (!options.disableScheduler) {
    schedulerTimer = setInterval(() => {
      void runSchedulerTick();
    }, 60_000);
    schedulerTimer.unref?.();
  }

  app.addHook("onClose", async () => {
    if (schedulerTimer) {
      clearInterval(schedulerTimer);
      schedulerTimer = null;
    }
    bus.closeAll();
    await supervisor.stopAll();
    await mtSupervisor.stopAll();
  });

  const getRegistry = async () => loadMergedModuleRegistry(options.registryDir, options.dataDir);
  const getBuiltinBlueprintIds = () => new Set(listBlueprints().map((b) => b.id));

  async function collectSceneModuleUsage(): Promise<Array<{ id: string; enabledModules: string[] }>> {
    const scenes = await store.listScenes();
    return Promise.all(
      scenes.map(async (s) => {
        const draft = await store.getDraft(s.id);
        return {
          id: s.id,
          enabledModules: draft ? Object.keys(draft.bundle.modules?.enabled ?? {}).sort() : [],
        };
      }),
    );
  }

  async function publishSceneDraft(
    id: string,
    note?: string,
  ): Promise<
    | { ok: false; status: number; error: string; validation?: ValidationReport }
    | { ok: true; release: Omit<ReleaseRecord, "files">; target: ReleaseTarget; scene: ReturnType<typeof safeSceneView> }
  > {
    const scene = await store.getScene(id);
    if (!scene) return { ok: false, status: 404, error: "Scene not found" };
    const draft = await store.getDraft(id);
    if (!draft) return { ok: false, status: 404, error: "Draft not found" };

    const registry = await getRegistry();
    const bundle = deserializeBundle(draft.bundle);
    bundle.manifest.enabledModules = Object.keys(bundle.modules?.enabled ?? {}).sort();

    const validation = validateBundle(bundle, registry);
    if (!validation.ok) {
      return {
        ok: false,
        status: 422,
        error: "Validation failed; fix errors before publishing",
        validation,
      };
    }

    const { meta, tarball, bundleSha256 } = await compileToTarball(bundle, registry, true);
    const activeRel = scene.activeReleaseId ? await store.getRelease(scene.activeReleaseId) : null;
    const diff = computeReleaseDiff(
      activeRel ? releaseToSnapshot(activeRel) : null,
      {
        engineVersion: bundle.manifest.engineVersion,
        domain: bundle.manifest.domain,
        enabledModules: meta.enabledModules,
        files: meta.files,
      },
    );

    const version = scene.latestVersion + 1;
    const releaseId = `rel_${id}_v${version}_${randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();

    const release: ReleaseRecord = {
      id: releaseId,
      sceneId: id,
      version,
      manifestHash: meta.manifestHash,
      bundleSha256,
      engineVersion: bundle.manifest.engineVersion,
      domain: bundle.manifest.domain,
      enabledModules: meta.enabledModules,
      files: meta.files,
      diffLevel: diff.level === "none" ? "L1" : diff.level,
      changedFiles: diff.changedFiles,
      requiresNameplates: diff.requiresNameplates,
      requiresMigrate: diff.requiresMigrate,
      hasSourceChanges: diff.hasSourceChanges,
      validationSummary: { errors: validation.errors.length, warnings: validation.warnings.length },
      validationReport: validation,
      note: note?.trim() || undefined,
      createdAt: now,
    };

    await store.saveRelease(release, tarball);
    scene.latestVersion = version;
    scene.activeReleaseId = releaseId;
    scene.updatedAt = now;
    await store.saveScene(scene);

    const target = releaseToTarget(release);
    bus.publish({
      type: "release.published",
      sceneId: id,
      target,
      timestamp: now,
    });

    const { files: _f, ...releaseSummary } = release;
    return {
      ok: true,
      release: releaseSummary,
      target,
      scene: safeSceneView(scene),
    };
  }

  async function computeDraftStatus(
    scene: SceneRecord,
    bundle: SceneBundle,
    registry: Record<string, ModuleMeta>,
  ): Promise<{ validation: ValidationReport; diff: DiffResult | null }> {
    const validation = validateBundle(bundle, registry);
    if (!validation.ok) {
      return { validation, diff: null };
    }
    try {
      const { meta } = await compileToTarball(bundle, registry, false);
      const activeRel = scene.activeReleaseId ? await store.getRelease(scene.activeReleaseId) : null;
      const diff = computeReleaseDiff(
        activeRel ? releaseToSnapshot(activeRel) : null,
        {
          engineVersion: bundle.manifest.engineVersion,
          domain: bundle.manifest.domain,
          enabledModules: meta.enabledModules,
          files: meta.files,
        },
      );
      return { validation, diff };
    } catch {
      return { validation, diff: null };
    }
  }

  // ── Studio API (/api/studio/v1/*) ───────────────────────────────────────────

  app.get("/api/studio/v1/health", async () => ({
    ok: true,
    timestamp: new Date().toISOString(),
  }));

  app.get("/api/studio/v1/cockpit", async () => {
    const [scenes, hosts] = await Promise.all([store.listScenes(), store.listHosts()]);

    const entries = await Promise.all(
      scenes.map(async (scene) => {
        const [hb, dbCtx] = await Promise.all([
          store.getHeartbeat(scene.id),
          resolveSceneDbContext(scene, hosts),
        ]);
        const metrics = await collectSceneMetrics(scene.id, dbCtx.databaseUrl, dbCtx.pgContainer, undefined, dbCtx.schema);
        return { metrics, online: hb?.phase === "applied" };
      }),
    );

    const sceneMetrics = entries.map((e) => e.metrics);
    const onlineScenes = entries.filter((e) => e.online).length;
    return {
      generatedAt: new Date().toISOString(),
      totals: aggregateCockpitTotals(sceneMetrics, onlineScenes),
      scenes: sceneMetrics,
    };
  });

  app.get("/api/studio/v1/modules", async () => {
    const usage = await collectSceneModuleUsage();
    const modules = await listEnrichedModules(options.registryDir, options.dataDir, usage);
    return { modules };
  });

  app.post("/api/studio/v1/modules/install", async (req, reply) => {
    const body = (req.body ?? {}) as {
      mode?: "git" | "json";
      gitUrl?: string;
      ref?: string;
      subDir?: string;
      meta?: unknown;
    };
    try {
      if (body.mode === "git" || (!body.mode && body.gitUrl)) {
        if (!body.gitUrl?.trim()) {
          return reply.code(400).send({ error: "请填写 Git 仓库地址" });
        }
        const mod = await installCommunityModuleFromGit(options.dataDir, options.registryDir, {
          gitUrl: body.gitUrl,
          ref: body.ref,
          subDir: body.subDir,
        });
        return reply.code(201).send({ module: mod });
      }
      const rawMeta = body.meta;
      if (!rawMeta) {
        return reply.code(400).send({ error: "请提供 module-meta.json 内容" });
      }
      const mod = await installCommunityModuleFromJson(options.dataDir, options.registryDir, rawMeta);
      return reply.code(201).send({ module: mod });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return reply.code(err.status).send({ error: err.message });
      }
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.delete("/api/studio/v1/modules/:name", async (req, reply) => {
    const { name } = req.params as { name: string };
    try {
      const usage = await collectSceneModuleUsage();
      const usedBy = usage.filter((u) => u.enabledModules.includes(name)).map((u) => u.id);
      await uninstallCommunityModule(options.dataDir, options.registryDir, name, usedBy);
      return { ok: true };
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return reply.code(err.status).send({ error: err.message });
      }
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get("/api/studio/v1/blueprints", async () => {
    const builtin = listBlueprints().map((bp) => ({ ...bp, origin: "builtin" as const }));
    const community = (await listCommunityBlueprints(options.dataDir)).map((rec) => rec.meta);
    return { blueprints: [...builtin, ...community] };
  });

  app.post("/api/studio/v1/blueprints/install", async (req, reply) => {
    const body = (req.body ?? {}) as {
      mode?: "url" | "json";
      url?: string;
      id?: string;
      name?: string;
      tagline?: string;
      description?: string;
      accent?: "teal" | "emerald" | "amber" | "vermilion";
      bundle?: SerializedSceneBundle | { bundle: SerializedSceneBundle };
    };
    try {
      const registry = await getRegistry();
      const reservedIds = getBuiltinBlueprintIds();
      if (body.mode === "url" || (!body.mode && body.url)) {
        if (!body.url?.trim()) {
          return reply.code(400).send({ error: "请填写蓝图 JSON 地址" });
        }
        const rec = await installCommunityBlueprintFromUrl(
          options.dataDir,
          body.url,
          registry,
          reservedIds,
          sourceFetch,
        );
        return reply.code(201).send({ blueprint: rec.meta });
      }
      const raw = body.bundle;
      if (!raw || typeof raw !== "object") {
        return reply.code(400).send({ error: "请提供场景蓝图 JSON 内容" });
      }
      const serialized = ("bundle" in raw && raw.bundle && typeof raw.bundle === "object"
        ? raw.bundle
        : raw) as SerializedSceneBundle;
      const rec = await saveCommunityBlueprint(
        options.dataDir,
        {
          id: body.id,
          name: body.name || serialized.site?.SITE?.name || "社区蓝图",
          tagline: body.tagline,
          description: body.description,
          accent: body.accent,
          bundle: serialized,
        },
        registry,
        reservedIds,
      );
      return reply.code(201).send({ blueprint: rec.meta });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return reply.code(err.status).send({ error: err.message });
      }
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post("/api/studio/v1/scenes/:id/save-blueprint", async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = (req.body ?? {}) as {
      blueprintId?: string;
      name?: string;
      tagline?: string;
      description?: string;
      accent?: "teal" | "emerald" | "amber" | "vermilion";
    };
    const [scene, draft, registry] = await Promise.all([
      store.getScene(id),
      store.getDraft(id),
      getRegistry(),
    ]);
    if (!scene || !draft) return reply.code(404).send({ error: "Scene not found" });

    try {
      const rec = await saveCommunityBlueprint(
        options.dataDir,
        {
          id: body.blueprintId,
          name: body.name?.trim() || `${scene.displayName} 蓝图`,
          tagline: body.tagline,
          description: body.description,
          accent: body.accent,
          savedFromSceneId: scene.id,
          bundle: structuredClone(draft.bundle),
        },
        registry,
        getBuiltinBlueprintIds(),
      );
      return reply.code(201).send({ blueprint: rec.meta });
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return reply.code(err.status).send({ error: err.message });
      }
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.delete("/api/studio/v1/blueprints/:blueprintId", async (req, reply) => {
    const { blueprintId } = req.params as { blueprintId: string };
    try {
      await deleteCommunityBlueprint(options.dataDir, blueprintId, getBuiltinBlueprintIds());
      return { ok: true };
    } catch (err) {
      if (err instanceof MarketplaceError) {
        return reply.code(err.status).send({ error: err.message });
      }
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get("/api/studio/v1/scenes", async () => {
    const [scenes, registry] = await Promise.all([store.listScenes(), getRegistry()]);
    const items = await Promise.all(
      scenes.map(async (scene) => {
        const [draft, activeRelease, heartbeat] = await Promise.all([
          store.getDraft(scene.id),
          scene.activeReleaseId ? store.getRelease(scene.activeReleaseId) : Promise.resolve(null),
          store.getHeartbeat(scene.id),
        ]);
        const enabledModules = draft ? Object.keys(draft.bundle.modules?.enabled ?? {}).sort() : [];
        let pendingLevel: string | null = null;
        if (draft) {
          const { diff } = await computeDraftStatus(scene, deserializeBundle(draft.bundle), registry);
          pendingLevel = diff?.level ?? null;
        }
        return {
          ...safeSceneView(scene),
          enabledModules,
          draftRevision: draft?.revision ?? 0,
          activeVersion: activeRelease?.version ?? null,
          activeDiffLevel: activeRelease?.diffLevel ?? null,
          pendingDiffLevel: pendingLevel,
          sourceCount: draft?.bundle.sources?.sources?.length ?? 0,
          promptCount: Object.keys(draft?.bundle.prompts ?? {}).length,
          heartbeat,
          managedState: supervisor.getManagedState(scene.id),
        };
      }),
    );
    return { scenes: items };
  });

  app.post("/api/studio/v1/scenes", async (req, reply) => {
    const body = (req.body ?? {}) as {
      mode?: "template" | "extract" | "clone" | "ai" | "blueprint" | "import";
      sceneId?: string;
      domain?: string;
      name?: string;
      subject?: string;
      engineVersion?: string;
      repoPath?: string;
      ref?: string;
      sourceSceneId?: string;
      blueprintId?: string;
      bundle?: SerializedSceneBundle | { bundle: SerializedSceneBundle };
      industryPrompt?: string;
      llmBaseUrl?: string;
      llmModel?: string;
      hostId?: string;
    };

    const mode = body.mode ?? "template";
    const sceneId = body.sceneId?.trim() ?? "";
    const domain = body.domain?.trim() ?? "";
    if (!/^[a-z0-9][a-z0-9-]*$/.test(sceneId)) {
      return reply.code(400).send({ error: "sceneId must match /^[a-z0-9][a-z0-9-]*$/" });
    }
    if (!domain) {
      return reply.code(400).send({ error: "domain is required" });
    }
    const existing = await store.getScene(sceneId);
    if (existing) {
      return reply.code(409).send({ error: `Scene "${sceneId}" already exists` });
    }

    let bundle: SceneBundle;
    let generationMeta: { mode: "llm" | "heuristic"; summary: string } | undefined;
    if (mode === "template") {
      const name = body.name?.trim() || sceneId.toUpperCase();
      const subject = body.subject?.trim() || "行业";
      bundle = createDefaultBundle({
        sceneId,
        domain,
        name,
        subject,
        engineVersion: body.engineVersion?.trim() || "1.0.0",
      });
    } else if (mode === "extract") {
      const repoPath = body.repoPath?.trim();
      if (!repoPath) {
        return reply.code(400).send({ error: "repoPath is required for extract mode" });
      }
      const tmp = await mkdtemp(path.join(os.tmpdir(), "aihot-studio-api-extract-"));
      try {
        await extractFromAihotRepo({
          repoPath: path.resolve(repoPath),
          ref: body.ref?.trim() || undefined,
          sceneId,
          domain,
          engineVersion: body.engineVersion?.trim() || "1.0.0",
          outDir: tmp,
        });
        bundle = await loadBundleFromDir(tmp);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return reply.code(400).send({ error: `Extract failed: ${msg}` });
      } finally {
        await rm(tmp, { recursive: true, force: true });
      }
    } else if (mode === "clone") {
      const sourceId = body.sourceSceneId?.trim();
      if (!sourceId) {
        return reply.code(400).send({ error: "sourceSceneId is required for clone mode" });
      }
      const srcDraft = await store.getDraft(sourceId);
      if (!srcDraft) {
        return reply.code(404).send({ error: `Source scene "${sourceId}" not found` });
      }
      bundle = deserializeBundle(structuredClone(srcDraft.bundle));
      bundle.manifest.sceneId = sceneId;
      bundle.manifest.domain = domain;
      if (body.name?.trim()) {
        bundle.site.SITE.name = body.name.trim();
        bundle.site.SITE.organization = { ...bundle.site.SITE.organization, name: body.name.trim() };
      }
      if (body.subject?.trim()) {
        bundle.site.SITE.subject = body.subject.trim();
      }
      bundle.site.SITE.defaultUrl = `https://${domain}`;
      bundle.site.SITE.mcpPrefix = sceneId.replace(/[^a-z0-9]/g, "") || "myhot";
    } else if (mode === "ai") {
      const industryPrompt = body.industryPrompt?.trim();
      if (!industryPrompt) {
        return reply.code(400).send({ error: "industryPrompt is required for ai mode" });
      }
      const apiKey = process.env.LLM_API_KEY?.trim();
      const baseUrl = body.llmBaseUrl?.trim() || process.env.LLM_BASE_URL?.trim();
      const model = body.llmModel?.trim() || process.env.LLM_MODEL?.trim();
      try {
        const gen = await generateSceneBundleWithAi({
          sceneId,
          domain,
          industryPrompt,
          name: body.name?.trim(),
          subject: body.subject?.trim(),
          engineVersion: body.engineVersion?.trim() || "1.0.0",
          llm: apiKey && baseUrl && model ? { apiKey, baseUrl, model } : null,
        });
        bundle = gen.bundle;
        generationMeta = { mode: gen.mode, summary: gen.summary };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return reply.code(400).send({ error: `AI generation failed: ${msg}` });
      }
    } else if (mode === "blueprint") {
      const blueprintId = body.blueprintId?.trim();
      if (!blueprintId) {
        return reply.code(400).send({ error: "blueprintId is required for blueprint mode" });
      }
      try {
        const communityBp = await getCommunityBlueprint(options.dataDir, blueprintId);
        if (communityBp) {
          bundle = deserializeBundle(structuredClone(communityBp.bundle));
          bundle.manifest.sceneId = sceneId;
          bundle.manifest.domain = domain;
          bundle.manifest.engineVersion = body.engineVersion?.trim() || bundle.manifest.engineVersion || "1.0.0";
          if (body.name?.trim()) {
            bundle.site.SITE.name = body.name.trim();
            bundle.site.SITE.organization = { ...bundle.site.SITE.organization, name: body.name.trim() };
          }
          if (body.subject?.trim()) {
            bundle.site.SITE.subject = body.subject.trim();
          }
          bundle.site.SITE.defaultUrl = `https://${domain}`;
          bundle.site.SITE.mcpPrefix = sceneId.replace(/[^a-z0-9]/g, "") || "myhot";
        } else {
          bundle = createBundleFromBlueprint(blueprintId, {
            sceneId,
            domain,
            name: body.name?.trim(),
            subject: body.subject?.trim(),
            engineVersion: body.engineVersion?.trim() || "1.0.0",
          });
        }
      } catch (err) {
        return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
      }
    } else if (mode === "import") {
      const raw = body.bundle;
      if (!raw || typeof raw !== "object") {
        return reply.code(400).send({ error: "bundle JSON is required for import mode" });
      }
      const serialized = ("bundle" in raw && raw.bundle && typeof raw.bundle === "object"
        ? raw.bundle
        : raw) as SerializedSceneBundle;
      if (!serialized.manifest || !serialized.site?.SITE) {
        return reply.code(400).send({ error: "导入的场景包格式无效（缺少 manifest 或 site.SITE）" });
      }
      try {
        bundle = deserializeBundle(structuredClone(serialized));
        bundle.manifest.sceneId = sceneId;
        bundle.manifest.domain = domain;
        if (body.name?.trim()) {
          bundle.site.SITE.name = body.name.trim();
          bundle.site.SITE.organization = { ...bundle.site.SITE.organization, name: body.name.trim() };
        }
        if (body.subject?.trim()) {
          bundle.site.SITE.subject = body.subject.trim();
        }
        bundle.site.SITE.defaultUrl = `https://${domain}`;
        bundle.site.SITE.mcpPrefix = sceneId.replace(/[^a-z0-9]/g, "") || "myhot";
      } catch (err) {
        return reply.code(400).send({ error: `场景包解析失败：${err instanceof Error ? err.message : String(err)}` });
      }
    } else {
      return reply.code(400).send({ error: `Unsupported mode: ${String(mode)}` });
    }

    const now = new Date().toISOString();
    const scene: SceneRecord = {
      id: sceneId,
      displayName: bundle.site.SITE.name,
      subject: bundle.site.SITE.subject,
      domain: bundle.manifest.domain,
      engineVersion: bundle.manifest.engineVersion,
      sidecarToken: generateSidecarToken(),
      activeReleaseId: null,
      latestVersion: 0,
      createdAt: now,
      updatedAt: now,
    };

    await store.saveScene(scene);
    await store.saveDraft({
      sceneId,
      revision: 1,
      bundle: serializeBundle(bundle),
      updatedAt: now,
    });

    const registry = await getRegistry();
    const { validation, diff } = await computeDraftStatus(scene, bundle, registry);
    return reply.code(201).send({
      scene: safeSceneView(scene),
      sidecarToken: scene.sidecarToken,
      revision: 1,
      validation,
      diff,
      ...(generationMeta ? { generation: generationMeta } : {}),
    });
  });

  app.get("/api/studio/v1/scenes/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const scene = await store.getScene(id);
    if (!scene) return reply.code(404).send({ error: "Scene not found" });

    const [draft, releases, secrets, events, heartbeat, registry] = await Promise.all([
      store.getDraft(id),
      store.listReleases(id),
      store.listSecrets(id),
      store.listDeployEvents(id, 40),
      store.getHeartbeat(id),
      getRegistry(),
    ]);

    const status = draft ? await computeDraftStatus(scene, deserializeBundle(draft.bundle), registry) : null;

    return {
      scene: safeSceneView(scene),
      sidecarToken: scene.sidecarToken,
      draft,
      validation: status?.validation ?? null,
      diff: status?.diff ?? null,
      releases: releases.map(({ files: _f, ...rest }) => rest),
      secrets: secrets.map((s) => ({
        key: s.key,
        maskedPreview: s.maskedPreview,
        updatedAt: s.updatedAt,
      })),
      events,
      heartbeat,
    };
  });

  app.delete("/api/studio/v1/scenes/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const scene = await store.getScene(id);
    if (!scene) return reply.code(404).send({ error: "Scene not found" });
    await store.deleteScene(id);
    return { ok: true };
  });

  app.put("/api/studio/v1/scenes/:id/draft", async (req, reply) => {
    const { id } = req.params as { id: string };
    const scene = await store.getScene(id);
    if (!scene) return reply.code(404).send({ error: "Scene not found" });
    const currentDraft = await store.getDraft(id);
    if (!currentDraft) return reply.code(404).send({ error: "Draft not found" });

    const body = (req.body ?? {}) as {
      expectedRevision?: number;
      bundle?: SerializedSceneBundle;
    };
    if (typeof body.expectedRevision === "number" && body.expectedRevision !== currentDraft.revision) {
      return reply.code(409).send({
        error: `Draft revision conflict: expected ${body.expectedRevision}, current is ${currentDraft.revision}`,
        currentRevision: currentDraft.revision,
      });
    }
    if (!body.bundle) {
      return reply.code(400).send({ error: "bundle is required" });
    }

    // Keep enabledModules list synced with modules.enabled keys.
    const nextSerialized = body.bundle;
    nextSerialized.manifest.sceneId = id;
    nextSerialized.manifest.enabledModules = Object.keys(nextSerialized.modules?.enabled ?? {}).sort();

    const now = new Date().toISOString();
    const nextRevision = currentDraft.revision + 1;
    await store.saveDraft({
      sceneId: id,
      revision: nextRevision,
      bundle: nextSerialized,
      updatedAt: now,
    });

    scene.displayName = nextSerialized.site?.SITE?.name ?? scene.displayName;
    scene.subject = nextSerialized.site?.SITE?.subject ?? scene.subject;
    scene.domain = nextSerialized.manifest?.domain ?? scene.domain;
    scene.engineVersion = nextSerialized.manifest?.engineVersion ?? scene.engineVersion;
    scene.updatedAt = now;
    await store.saveScene(scene);

    const registry = await getRegistry();
    const { validation, diff } = await computeDraftStatus(scene, deserializeBundle(nextSerialized), registry);

    return {
      revision: nextRevision,
      updatedAt: now,
      scene: safeSceneView(scene),
      validation,
      diff,
    };
  });

  app.post("/api/studio/v1/scenes/:id/validate", async (req, reply) => {
    const { id } = req.params as { id: string };
    const scene = await store.getScene(id);
    if (!scene) return reply.code(404).send({ error: "Scene not found" });
    const draft = await store.getDraft(id);
    if (!draft) return reply.code(404).send({ error: "Draft not found" });

    const registry = await getRegistry();
    const { validation, diff } = await computeDraftStatus(scene, deserializeBundle(draft.bundle), registry);
    return { validation, diff };
  });

  app.post("/api/studio/v1/scenes/:id/publish", async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = (req.body ?? {}) as { note?: string };
    const result = await publishSceneDraft(id, body.note);
    if (!result.ok) {
      return reply.code(result.status).send({
        error: result.error,
        ...(result.validation ? { validation: result.validation } : {}),
      });
    }
    return reply.code(201).send({
      release: result.release,
      target: result.target,
      scene: result.scene,
    });
  });

  app.post("/api/studio/v1/scenes/:id/rollback", async (req, reply) => {
    const { id } = req.params as { id: string };
    const scene = await store.getScene(id);
    if (!scene) return reply.code(404).send({ error: "Scene not found" });

    const body = (req.body ?? {}) as { releaseId?: string };
    if (!body.releaseId) {
      return reply.code(400).send({ error: "releaseId is required" });
    }
    const targetRel = await store.getRelease(body.releaseId);
    if (!targetRel || targetRel.sceneId !== id) {
      return reply.code(404).send({ error: "Release not found for scene" });
    }

    const currentRel = scene.activeReleaseId ? await store.getRelease(scene.activeReleaseId) : null;
    const diff = computeReleaseDiff(
      currentRel ? releaseToSnapshot(currentRel) : null,
      releaseToSnapshot(targetRel),
    );

    const now = new Date().toISOString();
    scene.activeReleaseId = targetRel.id;
    scene.updatedAt = now;
    await store.saveScene(scene);

    const target: ReleaseTarget = {
      ...releaseToTarget(targetRel, true),
      diffLevel: diff.level === "none" ? targetRel.diffLevel : diff.level,
      changedFiles: diff.changedFiles,
      requiresNameplates: diff.requiresNameplates,
      requiresMigrate: diff.requiresMigrate,
      hasSourceChanges: diff.hasSourceChanges,
    };

    bus.publish({
      type: "release.rollback",
      sceneId: id,
      target,
      timestamp: now,
    });

    return {
      ok: true,
      scene: safeSceneView(scene),
      target,
    };
  });

  app.get("/api/studio/v1/scenes/:id/export", async (req, reply) => {
    const { id } = req.params as { id: string };
    const draft = await store.getDraft(id);
    if (!draft) return reply.code(404).send({ error: "Scene draft not found" });
    reply
      .header("Content-Type", "application/json; charset=utf-8")
      .header("Content-Disposition", `attachment; filename="${id}-scene-bundle.json"`);
    return draft.bundle;
  });

  app.get("/api/studio/v1/scenes/:id/secrets", async (req, reply) => {
    const { id } = req.params as { id: string };
    const scene = await store.getScene(id);
    if (!scene) return reply.code(404).send({ error: "Scene not found" });
    const list = await store.listSecrets(id);
    return {
      secrets: list.map((s) => ({
        key: s.key,
        maskedPreview: s.maskedPreview,
        updatedAt: s.updatedAt,
      })),
    };
  });

  app.put("/api/studio/v1/scenes/:id/secrets/:key", async (req, reply) => {
    const { id, key } = req.params as { id: string; key: string };
    const scene = await store.getScene(id);
    if (!scene) return reply.code(404).send({ error: "Scene not found" });
    if (!/^[A-Z][A-Z0-9_]*$/.test(key)) {
      return reply.code(400).send({ error: "Secret key must match /^[A-Z][A-Z0-9_]*$/" });
    }
    const body = (req.body ?? {}) as { value?: string };
    if (typeof body.value !== "string" || body.value.length === 0) {
      return reply.code(400).send({ error: "value must be a non-empty string" });
    }
    const record = {
      sceneId: id,
      key,
      encrypted: encryptSecret(body.value, masterKey),
      maskedPreview: maskSecret(body.value),
      updatedAt: new Date().toISOString(),
    };
    await store.saveSecret(record);
    return { key: record.key, maskedPreview: record.maskedPreview, updatedAt: record.updatedAt };
  });

  app.delete("/api/studio/v1/scenes/:id/secrets/:key", async (req, reply) => {
    const { id, key } = req.params as { id: string; key: string };
    const deleted = await store.deleteSecret(id, key);
    if (!deleted) return reply.code(404).send({ error: "Secret not found" });
    return { ok: true };
  });

  // ── Phase 4: SelectBench, Compatibility Audit, Multi-Host Registry ──────────

  app.post("/api/studio/v1/scenes/:id/eval-selection", async (req, reply) => {
    const { id } = req.params as { id: string };
    const draft = await store.getDraft(id);
    if (!draft) return reply.code(404).send({ error: "Scene not found" });

    const body = (req.body ?? {}) as {
      goldJsonl?: string;
      sweepMin?: number;
      sweepMax?: number;
      sweepStep?: number;
    };
    if (!body.goldJsonl?.trim()) {
      return reply.code(400).send({ error: "goldJsonl is required" });
    }
    try {
      const samples = parseGoldJsonl(body.goldJsonl);
      const report = evaluateSelectionThresholds(samples, draft.bundle.selection, {
        min: body.sweepMin,
        max: body.sweepMax,
        step: body.sweepStep,
      });
      return { report };
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post("/api/studio/v1/audit/compatibility", async (req, reply) => {
    const body = (req.body ?? {}) as { targetEngineVersion?: string };
    const targetEngineVersion = body.targetEngineVersion?.trim();
    if (!targetEngineVersion) {
      return reply.code(400).send({ error: "targetEngineVersion is required" });
    }
    const [scenes, registry] = await Promise.all([store.listScenes(), getRegistry()]);
    const inputs: Array<{ sceneId: string; bundle: SceneBundle }> = [];
    for (const s of scenes) {
      const draft = await store.getDraft(s.id);
      if (!draft) continue;
      inputs.push({ sceneId: s.id, bundle: deserializeBundle(draft.bundle) });
    }
    const report = await runCompatibilityAudit(inputs, targetEngineVersion, registry);
    return { report };
  });

  app.get("/api/studio/v1/hosts", async () => {
    const hosts = await store.listHosts();
    return { hosts };
  });

  app.post("/api/studio/v1/scenes/:id/start", async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = (req.body ?? {}) as { apiPort?: number; workerEnabled?: boolean; hostId?: string };

    let scene = await store.getScene(id);
    if (!scene) return reply.code(404).send({ error: "Scene not found" });

    const hosts = await store.listHosts();
    const targetHostId = body.hostId?.trim() || scene.hostId || "local";
    const host = hosts.find((h) => h.id === targetHostId) ?? hosts.find((h) => h.id === "local");
    if (!host) return reply.code(400).send({ error: "未找到可用的本机宿主机节点" });
    const mode = host.runtimeMode ?? "docker";
    if (mode !== "local" && mode !== "multitenant") {
      return reply.code(400).send({ error: "当前仅支持对「本机进程（无 Docker）」或「多租户共享引擎」节点执行一键启动" });
    }
    if (mode === "multitenant") {
      let autoPublished = false;
      if (!scene.activeReleaseId) {
        const pubRes = await publishSceneDraft(id, "Auto-published on start");
        if (!pubRes.ok) {
          return reply.code(pubRes.status).send({
            error: `自动发布失败：${pubRes.error}`,
            ...(pubRes.validation ? { validation: pubRes.validation } : {}),
          });
        }
        autoPublished = true;
        scene = (await store.getScene(id))!;
      }
      const draft = await store.getDraft(id);
      if (!draft) return reply.code(404).send({ error: "Draft not found" });
      const workerEnabled =
        body.workerEnabled !== undefined ? Boolean(body.workerEnabled) : Boolean(scene.workerEnabled);
      const mtApiUrl = host.mtApiUrl?.trim() || `http://127.0.0.1:${host.portRangeStart ?? 3100}`;
      const apiPort = Number(new URL(mtApiUrl).port || host.portRangeStart || 3100);
      if (host.engineRepoPath?.trim() && host.mtDatabaseUrl?.trim() && !options.mtFetch) {
        await mtSupervisor.ensureRunning({
          engineDir: host.engineRepoPath.trim(),
          scenesRoot: host.scenesRoot,
          apiPort,
          databaseUrl: host.mtDatabaseUrl.trim(),
          controlToken: host.mtControlToken,
        });
      }
      const client = new MultiTenantClient(mtApiUrl, host.mtControlToken ?? "", mtFetch);
      const syncPayload = buildMtSyncPayload({
        sceneId: id,
        domain: scene.domain,
        version: scene.latestVersion,
        workerEnabled,
        bundle: draft.bundle,
      });
      const syncRes = await client.syncScene(syncPayload);
      const now = new Date().toISOString();
      scene.hostId = host.id;
      scene.apiPort = apiPort;
      scene.workerEnabled = workerEnabled;
      scene.updatedAt = now;
      await store.saveScene(scene);
      await store.saveHeartbeat({
        sceneId: id,
        appliedReleaseId: scene.activeReleaseId ?? "",
        appliedVersion: scene.latestVersion,
        appliedManifestHash: syncRes.schema,
        phase: "applied",
        message: `Synced to shared MT engine (${syncRes.schema}) in ${syncRes.elapsedMs}ms`,
        runtimeMode: "multitenant",
        siteUrl: mtApiUrl,
        apiPort,
        workerEnabled,
        hostname: os.hostname(),
        lastSeenAt: now,
      });
      return { ok: true, runtimeMode: "multitenant", apiPort, workerEnabled, schema: syncRes.schema, autoPublished };
    }
    if (!host.engineRepoPath?.trim()) {
      return reply.code(400).send({ error: "请先在「运维 → 宿主机管理」编辑本机节点，填写 AIHOT 引擎仓库路径" });
    }

    let autoPublished = false;
    if (!scene.activeReleaseId) {
      const pubRes = await publishSceneDraft(id, "Auto-published on start");
      if (!pubRes.ok) {
        return reply.code(pubRes.status).send({
          error: `自动发布失败：${pubRes.error}`,
          ...(pubRes.validation ? { validation: pubRes.validation } : {}),
        });
      }
      autoPublished = true;
      scene = (await store.getScene(id))!;
    }

    const allScenes = await store.listScenes();
    const allHeartbeats = await Promise.all(allScenes.map((s) => store.getHeartbeat(s.id)));
    const usedPorts: number[] = [];
    allScenes.forEach((s, idx) => {
      if (s.id === id) return;
      if (s.apiPort) usedPorts.push(s.apiPort);
      const hbPort = allHeartbeats[idx]?.apiPort;
      if (hbPort) usedPorts.push(hbPort);
    });

    const existingHb = await store.getHeartbeat(id);
    const apiPort =
      (body.apiPort && Number.isInteger(body.apiPort) && body.apiPort > 0 ? body.apiPort : undefined) ??
      scene.apiPort ??
      existingHb?.apiPort ??
      allocateScenePort(usedPorts, host.portRangeStart ?? 3001);

    const workerEnabled =
      body.workerEnabled !== undefined
        ? Boolean(body.workerEnabled)
        : scene.workerEnabled ?? existingHb?.workerEnabled ?? false;

    scene.hostId = host.id;
    scene.apiPort = apiPort;
    scene.workerEnabled = workerEnabled;
    scene.updatedAt = new Date().toISOString();
    await store.saveScene(scene);

    const reqHost = req.headers.host || "127.0.0.1:4100";
    const controlPlaneUrl = `http://${reqHost}`;

    try {
      const started = await supervisor.startScene({
        sceneId: id,
        sidecarToken: scene.sidecarToken,
        controlPlaneUrl,
        scenesRoot: host.scenesRoot,
        engineRepoPath: host.engineRepoPath.trim(),
        engineRef: host.engineRef?.trim() || "dev",
        pgAdminUrl: host.pgAdminUrl?.trim() || undefined,
        pgContainer: host.pgContainer?.trim() || undefined,
        apiPort,
        workerEnabled,
      });

      const activeRel = scene.activeReleaseId ? await store.getRelease(scene.activeReleaseId) : null;
      await store.saveHeartbeat({
        sceneId: id,
        appliedReleaseId: scene.activeReleaseId ?? "",
        appliedVersion: activeRel?.version ?? 0,
        appliedManifestHash: activeRel?.manifestHash ?? "",
        phase: "building",
        message: "Starting local runtime",
        runtimeMode: "local",
        siteUrl: `http://localhost:${apiPort}`,
        apiPort,
        workerEnabled,
        sceneDir: started.sceneDir,
        hostname: os.hostname(),
        lastSeenAt: new Date().toISOString(),
      });

      return {
        ok: true,
        apiPort,
        workerEnabled,
        sceneDir: started.sceneDir,
        autoPublished,
      };
    } catch (err) {
      return reply.code(500).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post("/api/studio/v1/scenes/:id/stop", async (req, reply) => {
    const { id } = req.params as { id: string };
    const scene = await store.getScene(id);
    if (!scene) return reply.code(404).send({ error: "Scene not found" });

    const hb = await store.getHeartbeat(id);
    const hosts = await store.listHosts();
    const host = hosts.find((h) => h.id === (scene.hostId ?? "local")) ?? hosts.find((h) => h.id === "local");
    const fallbackDir = host ? path.join(path.resolve(host.scenesRoot), id) : undefined;
    const sceneDir = hb?.sceneDir ?? fallbackDir;

    if (hb?.runtimeMode === "multitenant" && host?.mtApiUrl?.trim()) {
      const client = new MultiTenantClient(host.mtApiUrl.trim(), host.mtControlToken ?? "", mtFetch);
      await client.setWorker(id, false).catch(() => {});
      await client.removeScene(id, false).catch(() => {});
    } else {
      await supervisor.stopScene(id, sceneDir);
    }

    const now = new Date().toISOString();
    await store.saveHeartbeat({
      sceneId: id,
      appliedReleaseId: hb?.appliedReleaseId ?? scene.activeReleaseId ?? "",
      appliedVersion: hb?.appliedVersion ?? 0,
      appliedManifestHash: hb?.appliedManifestHash ?? "",
      phase: "stopped",
      message: "Stopped by operator",
      runtimeMode: hb?.runtimeMode ?? "local",
      siteUrl: hb?.siteUrl ?? (scene.apiPort ? `http://localhost:${scene.apiPort}` : undefined),
      apiPort: hb?.apiPort ?? scene.apiPort,
      workerEnabled: false,
      sceneDir: hb?.sceneDir ?? fallbackDir,
      hostname: hb?.hostname ?? os.hostname(),
      lastSeenAt: now,
    });

    return { ok: true };
  });

  app.post("/api/studio/v1/scenes/:id/worker", async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = (req.body ?? {}) as { enabled?: boolean };
    const enabled = Boolean(body.enabled);

    const scene = await store.getScene(id);
    if (!scene) return reply.code(404).send({ error: "Scene not found" });

    scene.workerEnabled = enabled;
    scene.updatedAt = new Date().toISOString();
    await store.saveScene(scene);

    const hb = await store.getHeartbeat(id);
    const isRunning = hb?.phase === "applied" || supervisor.getManagedState(id) === "running";
    let restarted = false;

    if (isRunning && hb?.runtimeMode === "multitenant") {
      const hosts = await store.listHosts();
      const host = hosts.find((h) => h.id === (scene.hostId ?? "local")) ?? hosts.find((h) => h.id === "local");
      if (host?.mtApiUrl?.trim()) {
        const client = new MultiTenantClient(host.mtApiUrl.trim(), host.mtControlToken ?? "", mtFetch);
        await client.setWorker(id, enabled);
        await store.saveHeartbeat({ ...hb, workerEnabled: enabled, lastSeenAt: new Date().toISOString() });
        restarted = false;
      }
    } else if (isRunning && (hb?.runtimeMode ?? "local") === "local") {
      const hosts = await store.listHosts();
      const host = hosts.find((h) => h.id === (scene.hostId ?? "local")) ?? hosts.find((h) => h.id === "local");
      if (host?.engineRepoPath?.trim()) {
        const apiPort = scene.apiPort ?? hb?.apiPort ?? host.portRangeStart ?? 3001;
        await supervisor.startScene({
          sceneId: id,
          sidecarToken: scene.sidecarToken,
          controlPlaneUrl: `http://${req.headers.host || "127.0.0.1:4100"}`,
          scenesRoot: host.scenesRoot,
          engineRepoPath: host.engineRepoPath.trim(),
          engineRef: host.engineRef?.trim() || "dev",
          pgAdminUrl: host.pgAdminUrl?.trim() || undefined,
          pgContainer: host.pgContainer?.trim() || undefined,
          apiPort,
          workerEnabled: enabled,
        });
        restarted = true;
      }
    }

    return { ok: true, workerEnabled: enabled, restarted };
  });

  app.post("/api/studio/v1/scenes/:id/sources/check", async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = (req.body ?? {}) as { sourceIds?: string[] };
    const draft = await store.getDraft(id);
    if (!draft) return reply.code(404).send({ error: "Scene not found" });

    let sources = draft.bundle.sources?.sources ?? [];
    if (Array.isArray(body.sourceIds) && body.sourceIds.length > 0) {
      const idSet = new Set(body.sourceIds);
      sources = sources.filter((s) => idSet.has(s.id));
    }

    const report = await checkSourcesHealth(sources, { fetchImpl: sourceFetch });
    return { report };
  });

  app.post("/api/studio/v1/scenes/:id/sources/discover", async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = (req.body ?? {}) as {
      topic?: string;
      keywords?: string;
      probeHealth?: boolean;
      limit?: number;
    };
    const draft = await store.getDraft(id);
    if (!draft) return reply.code(404).send({ error: "Scene not found" });

    const apiKey = process.env.LLM_API_KEY?.trim();
    const baseUrl = process.env.LLM_BASE_URL?.trim();
    const model = process.env.LLM_MODEL?.trim();

    const report = await discoverSourcesForScene({
      topic: body.topic?.trim() || draft.bundle.site.SITE.subject || draft.bundle.site.SITE.name || "科技",
      keywords: body.keywords?.trim(),
      existingSources: draft.bundle.sources?.sources ?? [],
      probeHealth: body.probeHealth !== false,
      limit: body.limit,
      llm: apiKey && baseUrl && model ? { apiKey, baseUrl, model } : null,
      fetchImpl: sourceFetch,
    });
    return { report };
  });

  app.get("/api/studio/v1/scenes/:id/sources/patrol", async (req, reply) => {
    const { id } = req.params as { id: string };
    const scene = await store.getScene(id);
    if (!scene) return reply.code(404).send({ error: "Scene not found" });
    const patrol = await store.getSourcePatrol(id);
    return { patrol };
  });

  app.put("/api/studio/v1/scenes/:id/sources/patrol", async (req, reply) => {
    const { id } = req.params as { id: string };
    const scene = await store.getScene(id);
    if (!scene) return reply.code(404).send({ error: "Scene not found" });

    const body = (req.body ?? {}) as Partial<SourcePatrolConfig>;
    const current = await store.getSourcePatrol(id);
    const next: SourcePatrolConfig = {
      ...current,
      enabled: typeof body.enabled === "boolean" ? body.enabled : current.enabled,
      intervalHours:
        typeof body.intervalHours === "number" && Number.isFinite(body.intervalHours)
          ? Math.max(1, Math.min(168, Math.floor(body.intervalHours)))
          : current.intervalHours,
      failThreshold:
        typeof body.failThreshold === "number" && Number.isFinite(body.failThreshold)
          ? Math.max(1, Math.min(20, Math.floor(body.failThreshold)))
          : current.failThreshold,
      autoQuarantine: typeof body.autoQuarantine === "boolean" ? body.autoQuarantine : current.autoQuarantine,
      updatedAt: new Date().toISOString(),
    };
    await store.saveSourcePatrol(next);
    return { patrol: next };
  });

  app.post("/api/studio/v1/scenes/:id/sources/patrol/run", async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = (req.body ?? {}) as { quarantineNow?: boolean };
    const result = await runSourcePatrol(id, Boolean(body.quarantineNow));
    if (!result) return reply.code(404).send({ error: "Scene not found" });
    return result;
  });

  app.post("/api/studio/v1/scenes/:id/prompts/compare", async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = (req.body ?? {}) as {
      promptName?: string;
      baselineContent?: string;
      candidateContent?: string;
      sampleTitle?: string;
      sampleBody?: string;
      sampleTier?: string;
    };
    const promptName = body.promptName?.trim();
    const sampleTitle = body.sampleTitle?.trim();
    if (!promptName) return reply.code(400).send({ error: "promptName is required" });
    if (!sampleTitle) return reply.code(400).send({ error: "sampleTitle is required" });
    if (typeof body.candidateContent !== "string") {
      return reply.code(400).send({ error: "candidateContent is required" });
    }

    const draft = await store.getDraft(id);
    if (!draft) return reply.code(404).send({ error: "Scene not found" });

    const apiKey = process.env.LLM_API_KEY?.trim();
    const baseUrl = process.env.LLM_BASE_URL?.trim();
    const model = process.env.LLM_MODEL?.trim();

    try {
      const comparison = await comparePromptVariants({
        promptName,
        prompts: draft.bundle.prompts ?? {},
        baselineContent: body.baselineContent,
        candidateContent: body.candidateContent,
        siteName: draft.bundle.site.SITE.name,
        subject: draft.bundle.site.SITE.subject,
        thresholds: draft.bundle.selection?.thresholds ?? { T1: 60, T1_5: 65, T2: 75 },
        sampleTitle,
        sampleBody: body.sampleBody ?? "",
        sampleTier: body.sampleTier,
        llm: apiKey && baseUrl && model ? { apiKey, baseUrl, model } : null,
      });
      return { comparison };
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post("/api/studio/v1/scenes/:id/prompts/test", async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = (req.body ?? {}) as {
      promptName?: string;
      promptContent?: string;
      sampleTitle?: string;
      sampleBody?: string;
      sampleTier?: string;
    };
    const promptName = body.promptName?.trim();
    const sampleTitle = body.sampleTitle?.trim();
    if (!promptName) return reply.code(400).send({ error: "promptName is required" });
    if (!sampleTitle) return reply.code(400).send({ error: "sampleTitle is required" });

    const draft = await store.getDraft(id);
    if (!draft) return reply.code(404).send({ error: "Scene not found" });

    const apiKey = process.env.LLM_API_KEY?.trim();
    const baseUrl = process.env.LLM_BASE_URL?.trim();
    const model = process.env.LLM_MODEL?.trim();

    try {
      const result = await runPromptTest({
        promptName,
        prompts: draft.bundle.prompts ?? {},
        overrideContent: body.promptContent,
        siteName: draft.bundle.site.SITE.name,
        subject: draft.bundle.site.SITE.subject,
        thresholds: draft.bundle.selection?.thresholds ?? { T1: 60, T1_5: 65, T2: 75 },
        sampleTitle,
        sampleBody: body.sampleBody ?? "",
        sampleTier: body.sampleTier,
        llm: apiKey && baseUrl && model ? { apiKey, baseUrl, model } : null,
      });
      return { result };
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post("/api/studio/v1/scenes/:id/restart", async (req, reply) => {
    const { id } = req.params as { id: string };
    const scene = await store.getScene(id);
    if (!scene) return reply.code(404).send({ error: "Scene not found" });

    bus.publish({
      type: "scene.restart",
      sceneId: id,
      timestamp: new Date().toISOString(),
    });
    return { ok: true };
  });

  app.get("/api/studio/v1/scenes/:id/logs", async (req, reply) => {
    const { id } = req.params as { id: string };
    const query = (req.query ?? {}) as { role?: string; lines?: string };
    const role = query.role === "worker" ? "worker" : "api";
    const rawLines = Number(query.lines ?? "120");
    const lines = Number.isFinite(rawLines) ? Math.min(500, Math.max(10, Math.floor(rawLines))) : 120;

    const scene = await store.getScene(id);
    if (!scene) return reply.code(404).send({ error: "Scene not found" });

    const [heartbeat, events] = await Promise.all([
      store.getHeartbeat(id),
      store.listDeployEvents(id, 40),
    ]);

    if (heartbeat?.runtimeMode === "local" && heartbeat.sceneDir) {
      const logPath = path.join(path.resolve(heartbeat.sceneDir), "logs", `${role}.log`);
      if (existsSync(logPath)) {
        const raw = await readFile(logPath, "utf8");
        const tail = raw.split(/\r?\n/).slice(-lines).join("\n");
        return { mode: "local", role, logPath, content: tail, events };
      }
      return { mode: "local", role, logPath, content: "", events };
    }

    return {
      mode: heartbeat?.runtimeMode ?? "unknown",
      role,
      logPath: null,
      content: null,
      events,
    };
  });

  app.post("/api/studio/v1/hosts", async (req, reply) => {
    const body = (req.body ?? {}) as Partial<HostConfig>;
    const id = body.id?.trim() ?? "";
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) {
      return reply.code(400).send({ error: "host id must match /^[a-z0-9][a-z0-9-]*$/" });
    }
    if (body.kind === "ssh" && (!body.sshHost?.trim() || !body.sshUser?.trim())) {
      return reply.code(400).send({ error: "sshHost and sshUser are required for ssh hosts" });
    }
    const existingHosts = await store.listHosts();
    const existing = existingHosts.find((h) => h.id === id);
    const runtimeMode: HostConfig["runtimeMode"] =
      body.runtimeMode === "multitenant" ? "multitenant" : body.runtimeMode === "local" ? "local" : "docker";
    const host: HostConfig = {
      id,
      label: body.label?.trim() || id,
      kind: body.kind === "ssh" ? "ssh" : "local",
      runtimeMode,
      ...(body.engineRepoPath?.trim() ? { engineRepoPath: body.engineRepoPath.trim() } : {}),
      ...(body.engineRef?.trim() ? { engineRef: body.engineRef.trim() } : {}),
      ...(body.pgAdminUrl?.trim() ? { pgAdminUrl: body.pgAdminUrl.trim() } : {}),
      ...(body.pgContainer?.trim() ? { pgContainer: body.pgContainer.trim() } : {}),
      ...(body.mtApiUrl?.trim() ? { mtApiUrl: body.mtApiUrl.trim() } : {}),
      ...(body.mtControlToken?.trim() ? { mtControlToken: body.mtControlToken.trim() } : {}),
      ...(body.mtDatabaseUrl?.trim() ? { mtDatabaseUrl: body.mtDatabaseUrl.trim() } : {}),
      ...(body.portRangeStart && Number.isInteger(Number(body.portRangeStart))
        ? { portRangeStart: Number(body.portRangeStart) }
        : {}),
      ...(body.kind === "ssh" && body.sshHost ? { sshHost: body.sshHost.trim() } : {}),
      ...(body.kind === "ssh" && body.sshUser ? { sshUser: body.sshUser.trim() } : {}),
      ...(body.kind === "ssh" && body.sshPort ? { sshPort: Number(body.sshPort) } : {}),
      scenesRoot: body.scenesRoot?.trim() || "/srv/aihot-platform/scenes",
      ...(body.caddyContainer ? { caddyContainer: body.caddyContainer.trim() } : {}),
      createdAt: existing?.createdAt ?? new Date().toISOString(),
    };
    await store.saveHost(host);
    return reply.code(existing ? 200 : 201).send({ host });
  });

  app.delete("/api/studio/v1/hosts/:hostId", async (req, reply) => {
    const { hostId } = req.params as { hostId: string };
    const ok = await store.deleteHost(hostId);
    if (!ok) return reply.code(400).send({ error: "Host not found or cannot delete default local host" });
    return { ok: true };
  });

  // ── v3.1: Multi-channel Distribution & Operational Alerts ───────────────────

  app.get("/api/studio/v1/channels", async () => {
    const channels = await store.listChannels();
    return { channels: channels.map(safeChannelView) };
  });

  app.post("/api/studio/v1/channels", async (req, reply) => {
    const body = (req.body ?? {}) as {
      id?: string;
      name?: string;
      kind?: ChannelKind;
      enabled?: boolean;
      target?: string;
      secret?: string;
      clearSecret?: boolean;
      chatId?: string;
    };

    const kind = body.kind;
    if (!kind || !VALID_CHANNEL_KINDS.has(kind)) {
      return reply.code(400).send({ error: "无效的通道类型" });
    }
    const name = body.name?.trim();
    if (!name) {
      return reply.code(400).send({ error: "请填写通道名称" });
    }

    const existing = body.id?.trim() ? await store.getChannel(body.id.trim()) : null;
    if (body.id?.trim() && !existing) {
      return reply.code(404).send({ error: "Channel not found" });
    }

    const rawTarget = body.target?.trim() ?? "";
    if (!existing && !rawTarget) {
      return reply.code(400).send({ error: kind === "telegram" ? "请填写 Bot Token" : "请填写 Webhook 地址" });
    }
    if (kind !== "telegram" && rawTarget && !/^https?:\/\//i.test(rawTarget)) {
      return reply.code(400).send({ error: "Webhook 地址必须以 http:// 或 https:// 开头" });
    }
    const chatId = body.chatId !== undefined ? body.chatId.trim() : existing?.chatId ?? "";
    if (kind === "telegram" && !chatId) {
      return reply.code(400).send({ error: "Telegram 通道必须填写 Chat ID" });
    }

    const now = new Date().toISOString();
    const targetEncrypted = rawTarget ? encryptSecret(rawTarget, masterKey) : existing!.targetEncrypted;
    const maskedTarget = rawTarget ? maskChannelTarget(kind, rawTarget) : existing!.maskedTarget;

    let secretEncrypted = existing?.secretEncrypted;
    if (body.clearSecret) {
      secretEncrypted = undefined;
    } else if (body.secret?.trim()) {
      secretEncrypted = encryptSecret(body.secret.trim(), masterKey);
    }

    const record: NotificationChannelRecord = {
      id: existing?.id ?? `ch_${randomUUID().slice(0, 10)}`,
      name,
      kind,
      enabled: body.enabled ?? existing?.enabled ?? true,
      targetEncrypted,
      ...(secretEncrypted ? { secretEncrypted } : {}),
      ...(kind === "telegram" ? { chatId } : {}),
      maskedTarget,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    await store.saveChannel(record);
    return reply.code(existing ? 200 : 201).send({ channel: safeChannelView(record) });
  });

  app.delete("/api/studio/v1/channels/:channelId", async (req, reply) => {
    const { channelId } = req.params as { channelId: string };
    const ok = await store.deleteChannel(channelId);
    if (!ok) return reply.code(404).send({ error: "Channel not found" });
    return { ok: true };
  });

  app.post("/api/studio/v1/channels/:channelId/test", async (req, reply) => {
    const { channelId } = req.params as { channelId: string };
    const channel = await store.getChannel(channelId);
    if (!channel) return reply.code(404).send({ error: "Channel not found" });

    const message: NotificationMessage = {
      event: "channel.test",
      category: "test",
      severity: "info",
      title: "AIHOT Studio 通道连通性测试",
      summary: `通道「${channel.name}」配置正常，已准备就绪接收日报精选与运维告警。`,
      items: [
        { title: "多场景日报与精选推送", summary: "支持每日定时发送或手动预览后立即推送。" },
        { title: "主动运维告警", summary: "覆盖实例异常、信源死链与 24h 模型费用超限。" },
      ],
      timestamp: new Date().toISOString(),
    };

    const result = await sendNotification(channel, masterKey, message, notifyFetch);
    await store.appendDeliveryLog({
      id: `dl_${randomUUID().slice(0, 12)}`,
      category: "test",
      channelId: channel.id,
      channelName: channel.name,
      channelKind: channel.kind,
      title: message.title,
      status: result.ok ? "ok" : "failed",
      ...(result.error ? { error: result.error } : {}),
      summary: message.summary,
      createdAt: new Date().toISOString(),
    });
    return { ok: result.ok, ...(result.error ? { error: result.error } : {}) };
  });

  app.get("/api/studio/v1/alerts/rules", async () => {
    const rules = await store.getAlertRules();
    return { rules };
  });

  app.put("/api/studio/v1/alerts/rules", async (req) => {
    const body = (req.body ?? {}) as Partial<AlertRulesConfig>;
    const current = await store.getAlertRules();
    const next: AlertRulesConfig = {
      enabled: typeof body.enabled === "boolean" ? body.enabled : current.enabled,
      channelIds: Array.isArray(body.channelIds)
        ? body.channelIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0)
        : current.channelIds,
      cooldownMinutes:
        typeof body.cooldownMinutes === "number" && Number.isFinite(body.cooldownMinutes)
          ? Math.max(0, Math.min(1440, Math.floor(body.cooldownMinutes)))
          : current.cooldownMinutes,
      onInstanceFailed: typeof body.onInstanceFailed === "boolean" ? body.onInstanceFailed : current.onInstanceFailed,
      failingSourcesThreshold:
        typeof body.failingSourcesThreshold === "number" && Number.isFinite(body.failingSourcesThreshold)
          ? Math.max(0, Math.floor(body.failingSourcesThreshold))
          : current.failingSourcesThreshold,
      dailyCostLimitUsd:
        typeof body.dailyCostLimitUsd === "number" && Number.isFinite(body.dailyCostLimitUsd)
          ? Math.max(0, Number(body.dailyCostLimitUsd.toFixed(4)))
          : current.dailyCostLimitUsd,
      updatedAt: new Date().toISOString(),
    };
    await store.saveAlertRules(next);
    return { rules: next };
  });

  app.post("/api/studio/v1/alerts/check", async (req) => {
    const body = (req.body ?? {}) as { ignoreCooldown?: boolean };
    return runAlertsCheck(Boolean(body.ignoreCooldown));
  });

  app.get("/api/studio/v1/delivery/logs", async (req) => {
    const query = (req.query ?? {}) as { sceneId?: string; limit?: string };
    const limit = Number(query.limit ?? "50");
    const logs = await store.listDeliveryLogs({
      ...(query.sceneId?.trim() ? { sceneId: query.sceneId.trim() } : {}),
      ...(Number.isFinite(limit) ? { limit } : {}),
    });
    return { logs };
  });

  app.get("/api/studio/v1/scenes/:id/delivery", async (req, reply) => {
    const { id } = req.params as { id: string };
    const scene = await store.getScene(id);
    if (!scene) return reply.code(404).send({ error: "Scene not found" });
    const config = await store.getSceneDelivery(id);
    return { config };
  });

  app.put("/api/studio/v1/scenes/:id/delivery", async (req, reply) => {
    const { id } = req.params as { id: string };
    const scene = await store.getScene(id);
    if (!scene) return reply.code(404).send({ error: "Scene not found" });

    const body = (req.body ?? {}) as Partial<SceneDeliveryConfig>;
    const current = await store.getSceneDelivery(id);
    const mode = body.mode && VALID_DELIVERY_MODES.has(body.mode) ? body.mode : current.mode;
    const scheduleTime =
      typeof body.scheduleTime === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(body.scheduleTime.trim())
        ? body.scheduleTime.trim()
        : current.scheduleTime;

    const next: SceneDeliveryConfig = {
      sceneId: id,
      enabled: typeof body.enabled === "boolean" ? body.enabled : current.enabled,
      channelIds: Array.isArray(body.channelIds)
        ? body.channelIds.filter((cid): cid is string => typeof cid === "string" && cid.trim().length > 0)
        : current.channelIds,
      mode,
      maxItems:
        typeof body.maxItems === "number" && Number.isFinite(body.maxItems)
          ? Math.max(1, Math.min(25, Math.floor(body.maxItems)))
          : current.maxItems,
      scheduleEnabled: typeof body.scheduleEnabled === "boolean" ? body.scheduleEnabled : current.scheduleEnabled,
      scheduleTime,
      ...(current.lastSentDate ? { lastSentDate: current.lastSentDate } : {}),
      updatedAt: new Date().toISOString(),
    };
    await store.saveSceneDelivery(next);
    return { config: next };
  });

  app.post("/api/studio/v1/scenes/:id/delivery/preview", async (req, reply) => {
    const { id } = req.params as { id: string };
    const scene = await store.getScene(id);
    if (!scene) return reply.code(404).send({ error: "Scene not found" });

    const body = (req.body ?? {}) as { mode?: DeliveryMode; maxItems?: number };
    const saved = await store.getSceneDelivery(id);
    const mode = body.mode && VALID_DELIVERY_MODES.has(body.mode) ? body.mode : saved.mode;
    const maxItems =
      typeof body.maxItems === "number" && Number.isFinite(body.maxItems)
        ? Math.max(1, Math.min(25, Math.floor(body.maxItems)))
        : saved.maxItems;

    try {
      const [dbCtx, hb] = await Promise.all([resolveSceneDbContext(scene), store.getHeartbeat(id)]);
      const digest = await collectSceneDigest(scene, dbCtx.databaseUrl, dbCtx.pgContainer, {
        mode,
        maxItems,
        siteUrl: hb?.siteUrl,
      });
      return { digest };
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post("/api/studio/v1/scenes/:id/delivery/send", async (req, reply) => {
    const { id } = req.params as { id: string };
    const scene = await store.getScene(id);
    if (!scene) return reply.code(404).send({ error: "Scene not found" });

    const body = (req.body ?? {}) as { mode?: DeliveryMode; maxItems?: number; channelIds?: string[] };
    const saved = await store.getSceneDelivery(id);
    const mode = body.mode && VALID_DELIVERY_MODES.has(body.mode) ? body.mode : saved.mode;
    const maxItems =
      typeof body.maxItems === "number" && Number.isFinite(body.maxItems)
        ? Math.max(1, Math.min(25, Math.floor(body.maxItems)))
        : saved.maxItems;
    const channelIds =
      Array.isArray(body.channelIds) && body.channelIds.length > 0 ? body.channelIds : saved.channelIds;

    if (channelIds.length === 0) {
      return reply.code(400).send({ error: "请至少选择一个推送通道" });
    }

    try {
      const [dbCtx, hb] = await Promise.all([resolveSceneDbContext(scene), store.getHeartbeat(id)]);
      const digest = await collectSceneDigest(scene, dbCtx.databaseUrl, dbCtx.pgContainer, {
        mode,
        maxItems,
        siteUrl: hb?.siteUrl,
      });
      const outcome = await dispatchToChannels(channelIds, digest.message, {
        category: "digest",
        sceneId: scene.id,
        sceneName: scene.displayName,
      });
      return { digest, ...outcome };
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // ── Sidecar Protocol API (/api/sidecar/v1/*) ────────────────────────────────

  async function requireSidecarAuth(sceneId: string, authHeader: string | undefined): Promise<SceneRecord | null> {
    if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
    const token = authHeader.slice(7).trim();
    const scene = await store.getScene(sceneId);
    if (!scene) return null;
    return verifyToken(token, scene.sidecarToken) ? scene : null;
  }

  app.get("/api/sidecar/v1/scenes/:sceneId/target", async (req, reply) => {
    const { sceneId } = req.params as { sceneId: string };
    const scene = await requireSidecarAuth(sceneId, req.headers.authorization);
    if (!scene) return reply.code(401).send({ error: "Unauthorized" });
    const target = await store.getTarget(sceneId);
    return { sceneId, target };
  });

  app.get("/api/sidecar/v1/scenes/:sceneId/events", async (req, reply) => {
    const { sceneId } = req.params as { sceneId: string };
    const scene = await requireSidecarAuth(sceneId, req.headers.authorization);
    if (!scene) return reply.code(401).send({ error: "Unauthorized" });

    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.write(": connected\n\n");

    const unsubscribe = bus.subscribe(sceneId, res);
    const keepalive = setInterval(() => {
      if (res.writableEnded || res.destroyed) return;
      res.write(": ping\n\n");
    }, 20_000);
    keepalive.unref?.();

    req.raw.on("close", () => {
      clearInterval(keepalive);
      unsubscribe();
    });
  });

  app.get("/api/sidecar/v1/releases/:releaseId/bundle", async (req, reply) => {
    const { releaseId } = req.params as { releaseId: string };
    const rel = await store.getRelease(releaseId);
    if (!rel) return reply.code(404).send({ error: "Release not found" });
    const scene = await requireSidecarAuth(rel.sceneId, req.headers.authorization);
    if (!scene) return reply.code(401).send({ error: "Unauthorized" });

    const tarball = await store.getReleaseTarball(releaseId);
    if (!tarball) return reply.code(404).send({ error: "Release bundle not found" });

    reply
      .header("Content-Type", "application/gzip")
      .header("X-Release-Sha256", rel.bundleSha256)
      .header("X-Manifest-Hash", rel.manifestHash);
    return reply.send(tarball);
  });

  app.post("/api/sidecar/v1/scenes/:sceneId/status", async (req, reply) => {
    const { sceneId } = req.params as { sceneId: string };
    const scene = await requireSidecarAuth(sceneId, req.headers.authorization);
    if (!scene) return reply.code(401).send({ error: "Unauthorized" });

    const report = req.body as SidecarStatusReport;
    if (!report || !report.releaseId || !report.phase) {
      return reply.code(400).send({ error: "Invalid status report" });
    }

    const now = report.timestamp || new Date().toISOString();
    await store.appendDeployEvent({
      id: `evt_${randomUUID().slice(0, 12)}`,
      sceneId,
      releaseId: report.releaseId,
      version: report.version,
      phase: report.phase,
      level: report.level,
      message: report.message,
      logExcerpt: report.logExcerpt,
      timestamp: now,
    });
    await store.saveHeartbeat({
      sceneId,
      appliedReleaseId: report.releaseId,
      appliedVersion: report.version,
      appliedManifestHash: report.manifestHash,
      phase: report.phase,
      message: report.message,
      ...(report.runtimeMode ? { runtimeMode: report.runtimeMode } : {}),
      ...(report.siteUrl ? { siteUrl: report.siteUrl } : {}),
      ...(report.apiPort !== undefined ? { apiPort: report.apiPort } : {}),
      ...(report.workerEnabled !== undefined ? { workerEnabled: report.workerEnabled } : {}),
      ...(report.sceneDir ? { sceneDir: report.sceneDir } : {}),
      ...(report.hostname ? { hostname: report.hostname } : {}),
      lastSeenAt: now,
    });

    return { ok: true };
  });

  // ── Optional static SPA serving for built control-web ──────────────────────
  if (options.webDistDir && existsSync(options.webDistDir)) {
    await app.register(fastifyStatic, {
      root: path.resolve(options.webDistDir),
      prefix: "/",
    });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith("/api/")) {
        reply.code(404).send({ error: "API route not found" });
        return;
      }
      reply.sendFile("index.html");
    });
  }

  return { app, store, bus };
}
