import { execFile } from "node:child_process";
import { mkdir, cp } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface BuildContext {
  releaseDir: string;
  engineVersion: string;
  requiresNameplates: boolean;
}

export interface RuntimeExecutor {
  runWebBuild(ctx: BuildContext): Promise<void>;
  runMigrate(releaseDir: string): Promise<void>;
  restartApi(): Promise<void>;
  drainRestartWorker(): Promise<void>;
  reloadCaddy(domain: string): Promise<void>;
}

export interface DockerComposeExecutorOptions {
  composeFile: string;
  caddyContainer: string | null;
  baseImagePrefix?: string;
}

/**
 * RuntimeExecutor backed by Docker Compose.
 * Honors AIHOT's `stop_grace_period: 515s` on `worker` so in-flight paid LLM calls drain safely.
 */
export class DockerComposeExecutor implements RuntimeExecutor {
  private readonly composeFile: string;
  private readonly caddyContainer: string | null;
  private readonly baseImagePrefix: string;

  constructor(options: DockerComposeExecutorOptions) {
    this.composeFile = options.composeFile;
    this.caddyContainer = options.caddyContainer;
    this.baseImagePrefix = options.baseImagePrefix ?? "aihot-base";
  }

  async runWebBuild(ctx: BuildContext): Promise<void> {
    const image = `${this.baseImagePrefix}:${ctx.engineVersion}`;
    const webBuildOut = path.join(ctx.releaseDir, "web-build");
    await mkdir(webBuildOut, { recursive: true });

    const steps: string[] = [];
    if (ctx.requiresNameplates) {
      // Regenerate report nameplates when industry subject changed (if font package cached in image).
      steps.push(
        "if [ -d /opt/fontsource-noto-sans-sc/package ]; then node scripts/nameplates.ts /opt/fontsource-noto-sans-sc/package; fi",
      );
    }
    steps.push("npm run build -w @aihot/web");
    steps.push("cp -r apps/web/build/. /out/");

    const siteMount = `${path.join(ctx.releaseDir, "site")}:/app/site`;
    const industryMount = `${path.join(ctx.releaseDir, "industry")}:/app/industry:ro`;
    const outMount = `${webBuildOut}:/out`;

    await execFileAsync("docker", [
      "run",
      "--rm",
      "-v",
      siteMount,
      "-v",
      industryMount,
      "-v",
      outMount,
      image,
      "sh",
      "-ec",
      steps.join(" && "),
    ]);
  }

  async runMigrate(releaseDir: string): Promise<void> {
    // Run migrations using the staged release mounted before switching `current`.
    await execFileAsync("docker", [
      "compose",
      "-f",
      this.composeFile,
      "run",
      "--rm",
      "--no-deps",
      "-v",
      `${path.join(releaseDir, "site")}:/app/site:ro`,
      "-v",
      `${path.join(releaseDir, "industry")}:/app/industry:ro`,
      "setup",
      "node",
      "scripts/migrate.ts",
    ]);
  }

  async restartApi(): Promise<void> {
    await execFileAsync("docker", [
      "compose",
      "-f",
      this.composeFile,
      "up",
      "-d",
      "--no-deps",
      "--force-recreate",
      "api",
    ]);
  }

  async drainRestartWorker(): Promise<void> {
    // Do NOT pass a short --timeout; Docker Compose respects stop_grace_period: 515s from compose file.
    await execFileAsync("docker", [
      "compose",
      "-f",
      this.composeFile,
      "up",
      "-d",
      "--no-deps",
      "--force-recreate",
      "worker",
    ]);
  }

  async reloadCaddy(_domain: string): Promise<void> {
    if (!this.caddyContainer) return;
    await execFileAsync("docker", [
      "exec",
      this.caddyContainer,
      "caddy",
      "reload",
      "--config",
      "/etc/caddy/Caddyfile",
    ]);
  }
}

/** Utility for copying a pre-built web-build dir into a release dir (used in local PoC / tests). */
export async function copyWebBuild(src: string, destReleaseDir: string): Promise<void> {
  await cp(src, path.join(destReleaseDir, "web-build"), { recursive: true });
}
