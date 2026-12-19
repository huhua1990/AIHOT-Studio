import path from "node:path";

export type RuntimeMode = "docker" | "local";

export interface SidecarConfig {
  runtimeMode: RuntimeMode;
  sceneId: string;
  controlPlaneUrl: string;
  sidecarToken: string;
  sceneDir: string;
  composeFile: string;
  engineDir: string | null;
  apiHost: string;
  apiPort: number;
  siteUrl: string;
  runWorker: boolean;
  skipWebBuild: boolean;
  workerStopTimeoutMs: number;
  pollIntervalMs: number;
  keepReleases: number;
  caddyContainer: string | null;
  databaseUrl: string | null;
  pgContainer: string | null;
  engineRepoUrl: string | null;
}

function requiredEnv(env: NodeJS.ProcessEnv, key: string): string {
  const val = env[key]?.trim();
  if (!val) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return val;
}

function parseBool(val: string | undefined, defaultValue: boolean): boolean {
  if (val === undefined || val.trim() === "") return defaultValue;
  const normalized = val.trim().toLowerCase();
  if (normalized === "false" || normalized === "0" || normalized === "no") return false;
  if (normalized === "true" || normalized === "1" || normalized === "yes") return true;
  return defaultValue;
}

export function loadSidecarConfig(env: NodeJS.ProcessEnv = process.env): SidecarConfig {
  const modeRaw = (env.RUNTIME_MODE?.trim().toLowerCase() || "docker") as string;
  if (modeRaw !== "docker" && modeRaw !== "local") {
    throw new Error(`Invalid RUNTIME_MODE "${modeRaw}": expected "docker" or "local"`);
  }
  const runtimeMode: RuntimeMode = modeRaw;

  const sceneDir = path.resolve(requiredEnv(env, "SCENE_DIR"));
  const engineDirRaw = env.ENGINE_DIR?.trim();
  if (runtimeMode === "local" && !engineDirRaw) {
    throw new Error("Missing required environment variable: ENGINE_DIR (required when RUNTIME_MODE=local)");
  }

  const pollRaw = env.POLL_INTERVAL_MS ? Number(env.POLL_INTERVAL_MS) : 30_000;
  const keepRaw = env.KEEP_RELEASES ? Number(env.KEEP_RELEASES) : 5;
  const portRaw = env.API_PORT ? Number(env.API_PORT) : 3000;
  const apiPort = Number.isFinite(portRaw) && portRaw > 0 && portRaw <= 65535 ? Math.floor(portRaw) : 3000;
  const workerStopRaw = env.WORKER_STOP_TIMEOUT_MS ? Number(env.WORKER_STOP_TIMEOUT_MS) : 515_000;

  return {
    runtimeMode,
    sceneId: requiredEnv(env, "SCENE_ID"),
    controlPlaneUrl: requiredEnv(env, "CONTROL_PLANE_URL").replace(/\/+$/, ""),
    sidecarToken: requiredEnv(env, "SIDECAR_TOKEN"),
    sceneDir,
    composeFile: path.resolve(env.COMPOSE_FILE ?? path.join(sceneDir, "docker-compose.yml")),
    engineDir: engineDirRaw ? path.resolve(engineDirRaw) : null,
    apiHost: env.API_HOST?.trim() || "127.0.0.1",
    apiPort,
    siteUrl: (env.SITE_URL?.trim() || `http://localhost:${apiPort}`).replace(/\/+$/, ""),
    runWorker: parseBool(env.RUN_WORKER, true),
    skipWebBuild: parseBool(env.SKIP_WEB_BUILD, false),
    workerStopTimeoutMs: Number.isFinite(workerStopRaw) && workerStopRaw >= 1000 ? Math.floor(workerStopRaw) : 515_000,
    pollIntervalMs: Number.isFinite(pollRaw) && pollRaw >= 1000 ? pollRaw : 30_000,
    keepReleases: Number.isFinite(keepRaw) && keepRaw >= 2 ? Math.floor(keepRaw) : 5,
    caddyContainer: env.CADDY_CONTAINER?.trim() || null,
    databaseUrl: env.DATABASE_URL?.trim() || null,
    pgContainer: env.PG_CONTAINER?.trim() || null,
    engineRepoUrl: env.ENGINE_REPO_URL?.trim() || null,
  };
}
