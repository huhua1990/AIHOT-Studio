import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, openSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import type { SerializedSceneBundle } from "./store/types.ts";

export interface MtSyncPayload {
  sceneId: string;
  domain: string;
  version: number;
  workerEnabled: boolean;
  site: Record<string, unknown>;
  industry: Record<string, unknown>;
  prompts: Record<string, string>;
  secrets: Record<string, string>;
  enabledModules: string[];
  sources: unknown[];
}

export interface MtHealthResponse {
  ok: boolean;
  multitenant: boolean;
  sceneCount: number;
  scenes: Array<{
    sceneId: string;
    schema: string;
    domain: string;
    version: number;
    workerEnabled: boolean;
    enabledModules: string[];
  }>;
  memoryMb: { rss: number; heapUsed: number };
  uptimeSec: number;
}

export function deriveMtSchema(sceneId: string): string {
  const safe = sceneId.toLowerCase().replace(/[^a-z0-9_]/g, "_");
  return `scene_${safe || "scene"}`;
}

export function buildMtSyncPayload(params: {
  sceneId: string;
  domain: string;
  version: number;
  workerEnabled: boolean;
  bundle: SerializedSceneBundle;
  secrets?: Record<string, string>;
}): MtSyncPayload {
  const { bundle } = params;
  return {
    sceneId: params.sceneId,
    domain: params.domain,
    version: params.version,
    workerEnabled: params.workerEnabled,
    site: {
      SITE: bundle.site.SITE,
      POLICY: bundle.site.POLICY,
      ITEM_COPY: bundle.site.ITEM_COPY,
      EDITION_TIMES: bundle.site.EDITION_TIMES,
      MODELS_DEFAULTS: bundle.models?.DEFAULTS ?? {},
    },
    industry: {
      taxonomy: bundle.taxonomy,
      selection: bundle.selection,
      wording: bundle.wording,
      english: bundle.english,
    },
    prompts: bundle.prompts ?? {},
    secrets: params.secrets ?? {},
    enabledModules: Object.keys(bundle.modules?.enabled ?? {}).sort(),
    sources: bundle.sources?.sources ?? [],
  };
}

export class MultiTenantClient {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly fetchImpl: typeof fetch;

  constructor(baseUrl: string, token = "", fetchImpl: typeof fetch = fetch) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.token = token.trim();
    this.fetchImpl = fetchImpl;
  }

  private headers(): Record<string, string> {
    return {
      "Content-Type": "application/json",
      ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
    };
  }

  async getHealth(): Promise<MtHealthResponse> {
    const res = await this.fetchImpl(`${this.baseUrl}/internal/mt/health`, {
      method: "GET",
      headers: this.headers(),
    });
    if (!res.ok) throw new Error(`MT engine health failed (HTTP ${res.status})`);
    return (await res.json()) as MtHealthResponse;
  }

  async syncScene(payload: MtSyncPayload): Promise<{
    ok: boolean;
    sceneId: string;
    schema: string;
    version: number;
    migrationsApplied: number;
    sourcesSynced: number;
    elapsedMs: number;
  }> {
    const res = await this.fetchImpl(`${this.baseUrl}/internal/mt/scenes/${encodeURIComponent(payload.sceneId)}/sync`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify(payload),
    });
    const text = await res.text();
    const data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    if (!res.ok) {
      throw new Error(String(data.error || `MT sync failed (HTTP ${res.status})`));
    }
    return data as {
      ok: boolean;
      sceneId: string;
      schema: string;
      version: number;
      migrationsApplied: number;
      sourcesSynced: number;
      elapsedMs: number;
    };
  }

  async setWorker(sceneId: string, enabled: boolean): Promise<{ ok: boolean; workerEnabled: boolean }> {
    const res = await this.fetchImpl(`${this.baseUrl}/internal/mt/scenes/${encodeURIComponent(sceneId)}/worker`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({ enabled }),
    });
    const text = await res.text();
    const data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    if (!res.ok) {
      throw new Error(String(data.error || `MT worker toggle failed (HTTP ${res.status})`));
    }
    return data as { ok: boolean; workerEnabled: boolean };
  }

  async removeScene(sceneId: string, dropSchema = false): Promise<{ ok: boolean; removed: boolean }> {
    const qs = dropSchema ? "?dropSchema=true" : "";
    const res = await this.fetchImpl(`${this.baseUrl}/internal/mt/scenes/${encodeURIComponent(sceneId)}${qs}`, {
      method: "DELETE",
      headers: this.headers(),
    });
    if (!res.ok) {
      throw new Error(`MT remove scene failed (HTTP ${res.status})`);
    }
    return (await res.json()) as { ok: boolean; removed: boolean };
  }
}

/**
 * Manages the single shared (mt-api + mt-worker) process pair on the local host.
 * Instead of spawning 3N processes for N scenes, only 2 shared processes run for all scenes.
 */
export class LocalMultiTenantSupervisor {
  private apiProc: ChildProcess | null = null;
  private workerProc: ChildProcess | null = null;

  getState(): "running" | "stopped" {
    return this.apiProc && !this.apiProc.killed ? "running" : "stopped";
  }

  async ensureRunning(params: {
    engineDir: string;
    scenesRoot: string;
    apiPort: number;
    databaseUrl: string;
    controlToken?: string;
    apiPoolMax?: number;
    workerPoolMax?: number;
    workerConcurrency?: number;
  }): Promise<void> {
    if (this.apiProc && !this.apiProc.killed) return;
    const logDir = path.join(path.resolve(params.scenesRoot), "_multitenant", "logs");
    await mkdir(logDir, { recursive: true });

    const baseEnv: NodeJS.ProcessEnv = {
      ...process.env,
      NODE_ENV: "development",
      AIHOT_MULTITENANT: "1",
      DATABASE_URL: params.databaseUrl,
      API_PORT: String(params.apiPort),
      API_HOST: "127.0.0.1",
      SITE_URL: `http://127.0.0.1:${params.apiPort}`,
      MT_CONTROL_TOKEN: params.controlToken ?? "",
      MT_WORKER_CONCURRENCY: String(params.workerConcurrency ?? 3),
    };

    const apiFd = openSync(path.join(logDir, "api.log"), "a");
    this.apiProc = spawn(process.execPath, ["apps/api/src/main.ts"], {
      cwd: path.resolve(params.engineDir),
      env: { ...baseEnv, DATABASE_POOL_MAX: String(params.apiPoolMax ?? 12) },
      stdio: ["ignore", apiFd, apiFd],
    });
    closeSync(apiFd);
    this.apiProc.once("exit", () => {
      this.apiProc = null;
    });

    const workerFd = openSync(path.join(logDir, "worker.log"), "a");
    this.workerProc = spawn(process.execPath, ["apps/worker/src/main.ts"], {
      cwd: path.resolve(params.engineDir),
      env: { ...baseEnv, DATABASE_POOL_MAX: String(params.workerPoolMax ?? 8) },
      stdio: ["ignore", workerFd, workerFd],
    });
    closeSync(workerFd);
    this.workerProc.once("exit", () => {
      this.workerProc = null;
    });
  }

  async stopAll(): Promise<void> {
    for (const proc of [this.workerProc, this.apiProc]) {
      if (!proc || proc.killed) continue;
      proc.kill("SIGTERM");
    }
    this.workerProc = null;
    this.apiProc = null;
  }
}
