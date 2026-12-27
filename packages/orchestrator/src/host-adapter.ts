import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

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

export interface ExecResult {
  stdout: string;
  stderr: string;
}

export type ExecRunner = (file: string, args: string[]) => Promise<ExecResult>;

export interface HostAdapter {
  readonly config: HostConfig;
  exec(cmd: string, args: string[]): Promise<ExecResult>;
  runCompose(composeFile: string, args: string[]): Promise<ExecResult>;
  reloadCaddy(container?: string): Promise<ExecResult>;
}

/** Safely single-quote a POSIX shell argument to prevent injection when executing over SSH. */
export function shellQuote(arg: string): string {
  return `'${arg.replaceAll("'", "'\\''")}'`;
}

export class LocalDockerHostAdapter implements HostAdapter {
  readonly config: HostConfig;
  private readonly runner: ExecRunner;

  constructor(config: HostConfig, runner?: ExecRunner) {
    this.config = config;
    this.runner =
      runner ??
      (async (file, args) => {
        const res = await execFileAsync(file, args);
        return { stdout: res.stdout, stderr: res.stderr };
      });
  }

  async exec(cmd: string, args: string[]): Promise<ExecResult> {
    return this.runner(cmd, args);
  }

  async runCompose(composeFile: string, args: string[]): Promise<ExecResult> {
    return this.exec("docker", ["compose", "-f", composeFile, ...args]);
  }

  async reloadCaddy(container?: string): Promise<ExecResult> {
    const target = container ?? this.config.caddyContainer ?? "aihot-caddy-caddy-1";
    return this.exec("docker", ["exec", target, "caddy", "reload", "--config", "/etc/caddy/Caddyfile"]);
  }
}

export class SshDockerHostAdapter implements HostAdapter {
  readonly config: HostConfig;
  private readonly runner: ExecRunner;

  constructor(config: HostConfig, runner?: ExecRunner) {
    if (!config.sshHost || !config.sshUser) {
      throw new Error(`SSH host "${config.id}" requires sshHost and sshUser`);
    }
    this.config = config;
    this.runner =
      runner ??
      (async (file, args) => {
        const res = await execFileAsync(file, args);
        return { stdout: res.stdout, stderr: res.stderr };
      });
  }

  buildSshArgs(cmd: string, args: string[]): string[] {
    const port = this.config.sshPort ?? 22;
    const remoteCmd = [cmd, ...args].map(shellQuote).join(" ");
    return [
      "-o",
      "BatchMode=yes",
      "-o",
      "ConnectTimeout=10",
      "-p",
      String(port),
      `${this.config.sshUser}@${this.config.sshHost}`,
      remoteCmd,
    ];
  }

  async exec(cmd: string, args: string[]): Promise<ExecResult> {
    return this.runner("ssh", this.buildSshArgs(cmd, args));
  }

  async runCompose(composeFile: string, args: string[]): Promise<ExecResult> {
    return this.exec("docker", ["compose", "-f", composeFile, ...args]);
  }

  async reloadCaddy(container?: string): Promise<ExecResult> {
    const target = container ?? this.config.caddyContainer ?? "aihot-caddy-caddy-1";
    return this.exec("docker", ["exec", target, "caddy", "reload", "--config", "/etc/caddy/Caddyfile"]);
  }
}

export function createHostAdapter(config: HostConfig, runner?: ExecRunner): HostAdapter {
  if (config.kind === "ssh") {
    return new SshDockerHostAdapter(config, runner);
  }
  return new LocalDockerHostAdapter(config, runner);
}
