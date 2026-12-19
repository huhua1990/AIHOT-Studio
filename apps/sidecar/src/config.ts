import path from "node:path";

export interface SidecarConfig {
  sceneId: string;
  controlPlaneUrl: string;
  sidecarToken: string;
  sceneDir: string;
  composeFile: string;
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

export function loadSidecarConfig(env: NodeJS.ProcessEnv = process.env): SidecarConfig {
  const sceneDir = path.resolve(requiredEnv(env, "SCENE_DIR"));
  const pollRaw = env.POLL_INTERVAL_MS ? Number(env.POLL_INTERVAL_MS) : 30_000;
  const keepRaw = env.KEEP_RELEASES ? Number(env.KEEP_RELEASES) : 5;

  return {
    sceneId: requiredEnv(env, "SCENE_ID"),
    controlPlaneUrl: requiredEnv(env, "CONTROL_PLANE_URL").replace(/\/+$/, ""),
    sidecarToken: requiredEnv(env, "SIDECAR_TOKEN"),
    sceneDir,
    composeFile: path.resolve(env.COMPOSE_FILE ?? path.join(sceneDir, "docker-compose.yml")),
    pollIntervalMs: Number.isFinite(pollRaw) && pollRaw >= 1000 ? pollRaw : 30_000,
    keepReleases: Number.isFinite(keepRaw) && keepRaw >= 2 ? Math.floor(keepRaw) : 5,
    caddyContainer: env.CADDY_CONTAINER?.trim() || null,
    databaseUrl: env.DATABASE_URL?.trim() || null,
    pgContainer: env.PG_CONTAINER?.trim() || null,
    engineRepoUrl: env.ENGINE_REPO_URL?.trim() || null,
  };
}
