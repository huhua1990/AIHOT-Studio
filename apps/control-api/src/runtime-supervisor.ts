import { execFile, spawn, type ChildProcess } from "node:child_process";
import { closeSync, existsSync, openSync } from "node:fs";
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const SIDECAR_ENTRY = path.join(REPO_ROOT, "apps", "sidecar", "src", "main.ts");

export function deriveSceneDbName(sceneId: string): string {
  const safe = sceneId.toLowerCase().replace(/[^a-z0-9_]/g, "_");
  return `aihot_${safe || "scene"}`;
}

export function allocateScenePort(usedPorts: Iterable<number>, startPort = 3001): number {
  const used = new Set<number>();
  for (const p of usedPorts) {
    if (Number.isInteger(p) && p > 0) used.add(p);
  }
  let candidate = Number.isInteger(startPort) && startPort > 0 ? startPort : 3001;
  while (used.has(candidate) && candidate < 65535) {
    candidate += 1;
  }
  return candidate;
}

export function buildSceneDatabaseUrl(pgAdminUrl: string, dbName: string): string {
  const url = new URL(pgAdminUrl);
  url.pathname = `/${dbName}`;
  url.search = "";
  return url.toString();
}

async function runPsql(pgAdminUrl: string, args: string[], pgContainer?: string): Promise<string> {
  if (pgContainer?.trim()) {
    const containerUrl = pgAdminUrl.replace("@localhost:", "@127.0.0.1:");
    const { stdout } = await execFileAsync("docker", ["exec", pgContainer.trim(), "psql", containerUrl, ...args]);
    return stdout;
  }
  const { stdout } = await execFileAsync("psql", [pgAdminUrl, ...args]);
  return stdout;
}

export async function ensureSceneDatabase(
  dbName: string,
  pgAdminUrl: string,
  pgContainer?: string,
): Promise<string> {
  const adminUrl = new URL(pgAdminUrl);
  if (!adminUrl.pathname || adminUrl.pathname === "/") {
    adminUrl.pathname = "/postgres";
  }
  const adminStr = adminUrl.toString();
  const safeDb = dbName.replace(/[^a-z0-9_]/g, "");
  if (!safeDb) throw new Error(`Invalid database name: ${dbName}`);

  const existsOut = await runPsql(
    adminStr,
    ["-tA", "-c", `SELECT 1 FROM pg_database WHERE datname = '${safeDb}';`],
    pgContainer,
  );
  if (existsOut.trim() !== "1") {
    const owner = adminUrl.username ? ` OWNER "${adminUrl.username.replace(/"/g, '""')}"` : "";
    await runPsql(adminStr, ["-v", "ON_ERROR_STOP=1", "-c", `CREATE DATABASE "${safeDb}"${owner};`], pgContainer);
  }
  return buildSceneDatabaseUrl(adminStr, safeDb);
}

export async function ensureLocalSceneDir(params: {
  sceneId: string;
  sceneDir: string;
  engineRepoPath: string;
  engineRef: string;
  databaseUrl: string | null;
}): Promise<{ engineDir: string }> {
  const sceneDir = path.resolve(params.sceneDir);
  const engineRepoPath = path.resolve(params.engineRepoPath);
  const engineDir = path.join(sceneDir, "engine");

  if (!existsSync(engineRepoPath)) {
    throw new Error(`找不到 AIHOT 引擎仓库路径：${engineRepoPath}`);
  }

  await mkdir(path.join(sceneDir, "data"), { recursive: true });
  await mkdir(path.join(sceneDir, "logs"), { recursive: true });
  await mkdir(path.join(sceneDir, "pids"), { recursive: true });

  if (!existsSync(engineDir)) {
    await execFileAsync("git", ["-C", engineRepoPath, "worktree", "add", "--detach", engineDir, params.engineRef]);
  }

  const nodeModulesDir = path.join(engineDir, "node_modules");
  if (!existsSync(nodeModulesDir)) {
    await execFileAsync("npm", ["install", "--prefer-offline", "--no-audit", "--no-fund"], {
      cwd: engineDir,
      maxBuffer: 20 * 1024 * 1024,
    });
  }

  const envDst = path.join(sceneDir, ".env");
  if (!existsSync(envDst)) {
    const srcEnv = path.join(engineRepoPath, ".env");
    const srcExample = path.join(engineRepoPath, ".env.example");
    if (existsSync(srcEnv)) {
      await copyFile(srcEnv, envDst);
    } else if (existsSync(srcExample)) {
      await copyFile(srcExample, envDst);
    } else {
      await writeFile(envDst, "", "utf8");
    }
  }

  if (params.databaseUrl) {
    let text = await readFile(envDst, "utf8");
    const line = `DATABASE_URL=${params.databaseUrl}`;
    if (/^DATABASE_URL=/m.test(text)) {
      text = text.replace(/^DATABASE_URL=.*$/m, line);
    } else {
      text = `${text.trimEnd()}\n${line}\n`;
    }
    await writeFile(envDst, text, "utf8");
  }

  return { engineDir };
}

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitForExit(pid: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!isPidAlive(pid)) return true;
    await new Promise((r) => setTimeout(r, 120));
  }
  return !isPidAlive(pid);
}

export interface ManagedSceneEntry {
  sceneId: string;
  sceneDir: string;
  apiPort: number;
  workerEnabled: boolean;
  proc: ChildProcess;
  startedAt: string;
}

export interface StartLocalSceneParams {
  sceneId: string;
  sidecarToken: string;
  controlPlaneUrl: string;
  scenesRoot: string;
  engineRepoPath: string;
  engineRef: string;
  pgAdminUrl?: string;
  pgContainer?: string;
  apiPort: number;
  workerEnabled: boolean;
}

/**
 * Supervises local non-Docker Sidecar child processes directly from control-api,
 * automating DB creation, git worktree checkout, dependency installation, and lifecycle control.
 */
export class LocalRuntimeSupervisor {
  private readonly managed = new Map<string, ManagedSceneEntry>();
  private readonly starting = new Set<string>();

  getManagedState(sceneId: string): "running" | "starting" | "stopped" {
    if (this.starting.has(sceneId)) return "starting";
    const entry = this.managed.get(sceneId);
    if (entry && entry.proc.exitCode === null && entry.proc.signalCode === null) {
      return "running";
    }
    return "stopped";
  }

  async startScene(params: StartLocalSceneParams): Promise<{ sceneDir: string; engineDir: string; databaseUrl: string | null }> {
    if (this.starting.has(params.sceneId)) {
      throw new Error(`场景「${params.sceneId}」正在启动中，请稍候`);
    }
    this.starting.add(params.sceneId);
    const sceneDir = path.join(path.resolve(params.scenesRoot), params.sceneId);

    try {
      // Stop any existing managed sidecar or lingering pids for this scene before re-starting.
      await this.stopScene(params.sceneId, sceneDir);

      let databaseUrl: string | null = null;
      if (params.pgAdminUrl?.trim()) {
        const dbName = deriveSceneDbName(params.sceneId);
        databaseUrl = await ensureSceneDatabase(dbName, params.pgAdminUrl.trim(), params.pgContainer);
      }

      const { engineDir } = await ensureLocalSceneDir({
        sceneId: params.sceneId,
        sceneDir,
        engineRepoPath: params.engineRepoPath,
        engineRef: params.engineRef || "dev",
        databaseUrl,
      });

      // Remove state.json so the newly spawned Sidecar applies the active release cleanly (reusing .ready cache).
      await rm(path.join(sceneDir, "state.json"), { force: true });

      const logPath = path.join(sceneDir, "logs", "sidecar.log");
      await mkdir(path.dirname(logPath), { recursive: true });
      const fd = openSync(logPath, "a");

      const env: NodeJS.ProcessEnv = {
        ...process.env,
        RUNTIME_MODE: "local",
        SCENE_ID: params.sceneId,
        CONTROL_PLANE_URL: params.controlPlaneUrl,
        SIDECAR_TOKEN: params.sidecarToken,
        SCENE_DIR: sceneDir,
        ENGINE_DIR: engineDir,
        API_PORT: String(params.apiPort),
        SITE_URL: `http://localhost:${params.apiPort}`,
        RUN_WORKER: params.workerEnabled ? "true" : "false",
        WORKER_STOP_TIMEOUT_MS: "15000",
        POLL_INTERVAL_MS: "15000",
      };
      if (databaseUrl) env.DATABASE_URL = databaseUrl;
      if (params.pgContainer?.trim()) env.PG_CONTAINER = params.pgContainer.trim();

      let child: ChildProcess;
      try {
        child = spawn(process.execPath, [SIDECAR_ENTRY], {
          cwd: REPO_ROOT,
          env,
          stdio: ["ignore", fd, fd],
        });
      } finally {
        closeSync(fd);
      }

      const entry: ManagedSceneEntry = {
        sceneId: params.sceneId,
        sceneDir,
        apiPort: params.apiPort,
        workerEnabled: params.workerEnabled,
        proc: child,
        startedAt: new Date().toISOString(),
      };
      this.managed.set(params.sceneId, entry);

      child.once("exit", () => {
        if (this.managed.get(params.sceneId) === entry) {
          this.managed.delete(params.sceneId);
        }
      });

      return { sceneDir, engineDir, databaseUrl };
    } finally {
      this.starting.delete(params.sceneId);
    }
  }

  async stopScene(sceneId: string, sceneDir?: string): Promise<void> {
    const entry = this.managed.get(sceneId);
    if (entry) {
      this.managed.delete(sceneId);
      const proc = entry.proc;
      if (proc.pid && proc.exitCode === null && proc.signalCode === null) {
        const exited = new Promise<void>((resolve) => {
          proc.once("exit", () => resolve());
        });
        try {
          proc.kill("SIGTERM");
        } catch {
          // Already exited.
        }
        const timer = setTimeout(() => {
          if (proc.exitCode === null && proc.signalCode === null) {
            try {
              proc.kill("SIGKILL");
            } catch {
              // Ignore.
            }
          }
        }, 10_000);
        timer.unref?.();
        await exited;
        clearTimeout(timer);
      }
    }

    const targetDir = sceneDir ?? entry?.sceneDir;
    if (targetDir) {
      for (const role of ["api", "worker"] as const) {
        const pidFile = path.join(targetDir, "pids", `${role}.pid`);
        if (!existsSync(pidFile)) continue;
        const pid = Number((await readFile(pidFile, "utf8")).trim());
        if (Number.isInteger(pid) && pid > 0 && isPidAlive(pid)) {
          try {
            process.kill(pid, "SIGTERM");
          } catch {
            // Already exited.
          }
          const stopped = await waitForExit(pid, 5000);
          if (!stopped) {
            try {
              process.kill(pid, "SIGKILL");
            } catch {
              // Ignore.
            }
            await waitForExit(pid, 2000);
          }
        }
        await rm(pidFile, { force: true });
      }
    }
  }

  async stopAll(): Promise<void> {
    const ids = [...this.managed.keys()];
    await Promise.all(ids.map((id) => this.stopScene(id)));
  }
}
