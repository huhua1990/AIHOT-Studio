import { execFile, spawn, type ChildProcess } from "node:child_process";
import { existsSync, openSync, closeSync } from "node:fs";
import { copyFile, cp, lstat, mkdir, readdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { BuildContext, RuntimeExecutor } from "./docker.ts";
import { currentLinkPath } from "./storage.ts";

const execFileAsync = promisify(execFile);

export interface LocalProcessExecutorOptions {
  sceneDir: string;
  engineDir: string;
  apiHost?: string;
  apiPort?: number;
  siteUrl?: string;
  databaseUrl?: string | null;
  runWorker?: boolean;
  skipWebBuild?: boolean;
  apiStopTimeoutMs?: number;
  workerStopTimeoutMs?: number;
  nodeBin?: string;
  apiCommand?: [string, string[]];
  workerCommand?: [string, string[]];
  webBuildCommand?: [string, string[]];
  migrateCommand?: [string, string[]];
}

function parseDotEnv(content: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const stripped = line.startsWith("export ") ? line.slice(7).trim() : line;
    const eq = stripped.indexOf("=");
    if (eq <= 0) continue;
    const key = stripped.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let val = stripped.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

async function backfillMissingFiles(destDir: string, fallbackDir: string): Promise<void> {
  if (!existsSync(fallbackDir)) return;
  await mkdir(destDir, { recursive: true });
  const entries = await readdir(fallbackDir, { withFileTypes: true });
  for (const entry of entries) {
    const src = path.join(fallbackDir, entry.name);
    const dst = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      await backfillMissingFiles(dst, src);
    } else if (entry.isFile() && !existsSync(dst)) {
      await copyFile(src, dst);
    }
  }
}

async function syncDirectory(destDir: string, srcDir: string): Promise<void> {
  await mkdir(path.dirname(destDir), { recursive: true });
  const absSrc = await realpath(srcDir);

  const tmpDir = `${destDir}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
  await cp(absSrc, tmpDir, { recursive: true });

  let existingIsDir = false;
  try {
    const st = await lstat(destDir);
    if (!st.isSymbolicLink() && st.isDirectory()) {
      existingIsDir = true;
    }
  } catch {
    // Path does not exist yet.
  }

  try {
    if (existingIsDir) {
      const backup = `${destDir}.orig`;
      if (!existsSync(backup)) {
        await rename(destDir, backup);
      } else {
        await rm(destDir, { recursive: true, force: true });
      }
    } else {
      await rm(destDir, { recursive: true, force: true });
    }
    await rename(tmpDir, destDir);
  } catch (err) {
    await rm(tmpDir, { recursive: true, force: true });
    throw err;
  }
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitForPidExit(pid: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!isProcessAlive(pid)) return true;
    await new Promise((r) => setTimeout(r, 120));
  }
  return !isProcessAlive(pid);
}

/**
 * RuntimeExecutor that runs AIHOT directly on the local host without Docker.
 * Symlinks `site/`, `industry/`, and `apps/web/build/` inside an isolated `engineDir`
 * (e.g. a git worktree) to the active release under `sceneDir/current`, and manages
 * local `api` and `worker` child processes with graceful SIGTERM draining.
 */
export class LocalProcessExecutor implements RuntimeExecutor {
  private readonly sceneDir: string;
  private readonly engineDir: string;
  private readonly apiHost: string;
  private readonly apiPort: number;
  private readonly siteUrl: string;
  private readonly databaseUrl: string | null;
  private readonly runWorker: boolean;
  private readonly skipWebBuild: boolean;
  private readonly apiStopTimeoutMs: number;
  private readonly workerStopTimeoutMs: number;
  private readonly nodeBin: string;
  private readonly apiCommand: [string, string[]];
  private readonly workerCommand: [string, string[]];
  private readonly webBuildCommand: [string, string[]];
  private readonly migrateCommand: [string, string[]];

  private apiProc: ChildProcess | null = null;
  private workerProc: ChildProcess | null = null;

  constructor(options: LocalProcessExecutorOptions) {
    this.sceneDir = path.resolve(options.sceneDir);
    this.engineDir = path.resolve(options.engineDir);
    this.apiHost = options.apiHost ?? "127.0.0.1";
    this.apiPort = options.apiPort ?? 3000;
    this.siteUrl = (options.siteUrl ?? `http://localhost:${this.apiPort}`).replace(/\/+$/, "");
    this.databaseUrl = options.databaseUrl ?? null;
    this.runWorker = options.runWorker ?? true;
    this.skipWebBuild = options.skipWebBuild ?? false;
    this.apiStopTimeoutMs = options.apiStopTimeoutMs ?? 15_000;
    this.workerStopTimeoutMs = options.workerStopTimeoutMs ?? 515_000;
    this.nodeBin = options.nodeBin ?? process.execPath;

    this.apiCommand = options.apiCommand ?? [this.nodeBin, ["apps/api/src/main.ts"]];
    this.workerCommand = options.workerCommand ?? [this.nodeBin, ["apps/worker/src/main.ts"]];
    this.webBuildCommand = options.webBuildCommand ?? ["npm", ["run", "build", "-w", "@aihot/web"]];
    this.migrateCommand = options.migrateCommand ?? [this.nodeBin, ["--env-file-if-exists=.env", "scripts/migrate.ts"]];
  }

  private logsDir(): string {
    return path.join(this.sceneDir, "logs");
  }

  private pidsDir(): string {
    return path.join(this.sceneDir, "pids");
  }

  private dataDir(): string {
    return path.join(this.sceneDir, "data");
  }

  private pidFile(role: "api" | "worker"): string {
    return path.join(this.pidsDir(), `${role}.pid`);
  }

  private logFile(role: "api" | "worker"): string {
    return path.join(this.logsDir(), `${role}.log`);
  }

  private async buildEnv(): Promise<NodeJS.ProcessEnv> {
    const envFilePath = path.join(this.sceneDir, ".env");
    let dotEnv: Record<string, string> = {};
    if (existsSync(envFilePath)) {
      dotEnv = parseDotEnv(await readFile(envFilePath, "utf8"));
    }

    const merged: NodeJS.ProcessEnv = {
      ...process.env,
      ...dotEnv,
      NODE_ENV: dotEnv.NODE_ENV ?? "development",
      API_HOST: this.apiHost,
      API_PORT: String(this.apiPort),
      SITE_URL: this.siteUrl,
      AIHOT_DATA_DIR: this.dataDir(),
    };
    if (this.databaseUrl) {
      merged.DATABASE_URL = this.databaseUrl;
    }
    return merged;
  }

  async ensureEngineLinks(targetBaseDir: string, options: { includeWebBuild?: boolean } = {}): Promise<void> {
    const includeWebBuild = options.includeWebBuild ?? true;

    const siteTarget = path.join(targetBaseDir, "site");
    if (existsSync(siteTarget)) {
      await syncDirectory(path.join(this.engineDir, "site"), siteTarget);
      await backfillMissingFiles(
        path.join(this.engineDir, "site", "public"),
        path.join(this.engineDir, "site.orig", "public"),
      );
      await backfillMissingFiles(
        path.join(this.engineDir, "site", "brand"),
        path.join(this.engineDir, "site.orig", "brand"),
      );
    }

    const industryTarget = path.join(targetBaseDir, "industry");
    if (existsSync(industryTarget)) {
      await syncDirectory(path.join(this.engineDir, "industry"), industryTarget);
      await backfillMissingFiles(
        path.join(this.engineDir, "industry", "prompts"),
        path.join(this.engineDir, "industry.orig", "prompts"),
      );
    }

    if (includeWebBuild) {
      const webBuildTarget = path.join(targetBaseDir, "web-build");
      if (existsSync(webBuildTarget)) {
        await syncDirectory(path.join(this.engineDir, "apps", "web", "build"), webBuildTarget);
      }
    }
  }

  async restoreCurrentLinks(): Promise<void> {
    const current = currentLinkPath(this.sceneDir);
    if (!existsSync(current)) return;
    await this.ensureEngineLinks(current);
  }

  async runWebBuild(ctx: BuildContext): Promise<void> {
    const webBuildOut = path.join(ctx.releaseDir, "web-build");
    await mkdir(webBuildOut, { recursive: true });

    if (this.skipWebBuild) {
      return;
    }

    const env = await this.buildEnv();
    await this.ensureEngineLinks(ctx.releaseDir, { includeWebBuild: false });
    try {
      const [cmd, args] = this.webBuildCommand;
      await execFileAsync(cmd, args, { cwd: this.engineDir, env, maxBuffer: 10 * 1024 * 1024 });

      const builtDir = path.join(this.engineDir, "apps", "web", "build");
      if (existsSync(builtDir)) {
        const realBuilt = await realpath(builtDir);
        const realOut = await realpath(webBuildOut);
        if (realBuilt !== realOut) {
          await rm(realOut, { recursive: true, force: true });
          await cp(realBuilt, realOut, { recursive: true });
        }
      }
    } finally {
      await this.restoreCurrentLinks();
    }
  }

  async runMigrate(releaseDir: string): Promise<void> {
    const env = await this.buildEnv();
    await this.ensureEngineLinks(releaseDir);
    try {
      const [cmd, args] = this.migrateCommand;
      await execFileAsync(cmd, args, { cwd: this.engineDir, env, maxBuffer: 10 * 1024 * 1024 });
    } finally {
      await this.restoreCurrentLinks();
    }
  }

  private async stopRole(role: "api" | "worker", timeoutMs: number): Promise<void> {
    const tracked = role === "api" ? this.apiProc : this.workerProc;
    if (role === "api") this.apiProc = null;
    else this.workerProc = null;

    if (tracked && tracked.pid && tracked.exitCode === null && tracked.signalCode === null) {
      const exited = new Promise<void>((resolve) => {
        tracked.once("exit", () => resolve());
      });
      try {
        tracked.kill("SIGTERM");
      } catch {
        // Already exited.
      }
      const timer = setTimeout(() => {
        if (tracked.exitCode === null && tracked.signalCode === null) {
          try {
            tracked.kill("SIGKILL");
          } catch {
            // Ignore.
          }
        }
      }, timeoutMs);
      timer.unref?.();
      await exited;
      clearTimeout(timer);
    } else {
      const pidPath = this.pidFile(role);
      if (existsSync(pidPath)) {
        const raw = (await readFile(pidPath, "utf8")).trim();
        const pid = Number(raw);
        if (Number.isInteger(pid) && pid > 0 && isProcessAlive(pid)) {
          try {
            process.kill(pid, "SIGTERM");
          } catch {
            // Already exited.
          }
          const stopped = await waitForPidExit(pid, timeoutMs);
          if (!stopped) {
            try {
              process.kill(pid, "SIGKILL");
            } catch {
              // Ignore.
            }
            await waitForPidExit(pid, 3000);
          }
        }
      }
    }

    await rm(this.pidFile(role), { force: true });
  }

  private async startRole(role: "api" | "worker"): Promise<ChildProcess> {
    await mkdir(this.logsDir(), { recursive: true });
    await mkdir(this.pidsDir(), { recursive: true });
    await mkdir(this.dataDir(), { recursive: true });
    await this.restoreCurrentLinks();

    const env = await this.buildEnv();
    const [cmd, args] = role === "api" ? this.apiCommand : this.workerCommand;
    const fd = openSync(this.logFile(role), "a");
    let child: ChildProcess;
    try {
      child = spawn(cmd, args, {
        cwd: this.engineDir,
        env,
        stdio: ["ignore", fd, fd],
      });
    } finally {
      closeSync(fd);
    }

    if (child.pid) {
      await writeFile(this.pidFile(role), `${child.pid}\n`, "utf8");
    }

    child.once("exit", () => {
      if (role === "api" && this.apiProc === child) this.apiProc = null;
      if (role === "worker" && this.workerProc === child) this.workerProc = null;
    });

    if (role === "api") this.apiProc = child;
    else this.workerProc = child;

    return child;
  }

  async restartApi(): Promise<void> {
    await this.stopRole("api", this.apiStopTimeoutMs);
    await this.startRole("api");
  }

  async drainRestartWorker(): Promise<void> {
    if (!this.runWorker) {
      console.log("[sidecar:local] RUN_WORKER=false, skipping worker restart");
      return;
    }
    await this.stopRole("worker", this.workerStopTimeoutMs);
    await this.startRole("worker");
  }

  async reloadCaddy(_domain: string): Promise<void> {
    // No Caddy container in local non-Docker mode.
  }

  async stopAll(): Promise<void> {
    await this.stopRole("api", this.apiStopTimeoutMs);
    await this.stopRole("worker", this.workerStopTimeoutMs);
  }
}
