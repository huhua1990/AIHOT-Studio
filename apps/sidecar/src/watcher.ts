import type {
  ReleaseTarget,
  SidecarEvent,
  SidecarStatusReport,
  TargetResponse,
} from "@aihot-studio/protocol";
import type { ReleaseApplier } from "./apply.ts";

export interface ControlPlaneClientOptions {
  baseUrl: string;
  sceneId: string;
  token: string;
  fetchImpl?: typeof fetch;
}

export class ControlPlaneClient {
  private readonly baseUrl: string;
  private readonly sceneId: string;
  private readonly token: string;
  private readonly fetchFn: typeof fetch;

  constructor(options: ControlPlaneClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.sceneId = options.sceneId;
    this.token = options.token;
    this.fetchFn = options.fetchImpl ?? fetch;
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return {
      Authorization: `Bearer ${this.token}`,
      ...extra,
    };
  }

  async fetchTarget(signal?: AbortSignal): Promise<ReleaseTarget | null> {
    const res = await this.fetchFn(`${this.baseUrl}/api/sidecar/v1/scenes/${encodeURIComponent(this.sceneId)}/target`, {
      headers: this.headers({ Accept: "application/json" }),
      signal,
    });
    if (!res.ok) {
      throw new Error(`fetchTarget failed: HTTP ${res.status}`);
    }
    const body = (await res.json()) as TargetResponse;
    return body.target ?? null;
  }

  async downloadBundle(target: ReleaseTarget, signal?: AbortSignal): Promise<Buffer> {
    const url = /^https?:\/\//.test(target.bundleUrl)
      ? target.bundleUrl
      : `${this.baseUrl}${target.bundleUrl.startsWith("/") ? "" : "/"}${target.bundleUrl}`;
    const res = await this.fetchFn(url, {
      headers: this.headers(),
      signal,
    });
    if (!res.ok) {
      throw new Error(`downloadBundle failed: HTTP ${res.status}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    return buf;
  }

  async reportStatus(report: SidecarStatusReport): Promise<void> {
    const res = await this.fetchFn(`${this.baseUrl}/api/sidecar/v1/scenes/${encodeURIComponent(this.sceneId)}/status`, {
      method: "POST",
      headers: this.headers({ "Content-Type": "application/json" }),
      body: JSON.stringify(report),
    });
    if (!res.ok) {
      throw new Error(`reportStatus failed: HTTP ${res.status}`);
    }
  }

  /** Stream SSE events from control plane, calling `onEvent` for each parsed JSON data frame. */
  async streamEvents(
    onEvent: (event: SidecarEvent) => void | Promise<void>,
    signal: AbortSignal,
  ): Promise<void> {
    const url = `${this.baseUrl}/api/sidecar/v1/scenes/${encodeURIComponent(this.sceneId)}/events`;
    const res = await this.fetchFn(url, {
      headers: this.headers({ Accept: "text/event-stream" }),
      signal,
    });
    if (!res.ok || !res.body) {
      throw new Error(`streamEvents failed: HTTP ${res.status}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let dataLines: string[] = [];

    try {
      while (!signal.aborted) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let newlineIdx: number;
        while ((newlineIdx = buffer.indexOf("\n")) !== -1) {
          const line = buffer.slice(0, newlineIdx).replace(/\r$/, "");
          buffer = buffer.slice(newlineIdx + 1);

          if (line === "") {
            if (dataLines.length > 0) {
              const raw = dataLines.join("\n");
              dataLines = [];
              const parsed = JSON.parse(raw) as SidecarEvent;
              await onEvent(parsed);
            }
          } else if (line.startsWith(":")) {
            // Heartbeat comment; ignore.
          } else if (line.startsWith("data:")) {
            dataLines.push(line.slice(5).trimStart());
          }
        }
      }
    } finally {
      reader.releaseLock();
    }
  }
}

export interface SidecarWatcherOptions {
  client: ControlPlaneClient;
  applier: ReleaseApplier;
  pollIntervalMs: number;
  reconnectDelayMs?: number;
  onError?: (err: unknown) => void;
}

export class SidecarWatcher {
  private readonly client: ControlPlaneClient;
  private readonly applier: ReleaseApplier;
  private readonly pollIntervalMs: number;
  private readonly reconnectDelayMs: number;
  private readonly onError: (err: unknown) => void;
  private abortController: AbortController | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private sseLoop: Promise<void> | null = null;

  constructor(options: SidecarWatcherOptions) {
    this.client = options.client;
    this.applier = options.applier;
    this.pollIntervalMs = options.pollIntervalMs;
    this.reconnectDelayMs = options.reconnectDelayMs ?? 3_000;
    this.onError = options.onError ?? (() => {});
  }

  async pollOnce(): Promise<void> {
    const signal = this.abortController?.signal;
    const target = await this.client.fetchTarget(signal);
    if (target) {
      await this.applier.enqueue(target);
    }
  }

  start(): void {
    if (this.abortController) return;
    this.abortController = new AbortController();
    const { signal } = this.abortController;

    // Initial poll immediately.
    void this.pollOnce().catch((err) => this.onError(err));

    // Periodic fallback poll.
    this.pollTimer = setInterval(() => {
      if (signal.aborted) return;
      void this.pollOnce().catch((err) => this.onError(err));
    }, this.pollIntervalMs);
    this.pollTimer.unref?.();

    // SSE push loop with reconnect backoff.
    this.sseLoop = this.runSseLoop(signal);
  }

  private async runSseLoop(signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      try {
        await this.client.streamEvents(async (event) => {
          if (event.type === "release.published" || event.type === "release.rollback") {
            if (event.target) {
              await this.applier.enqueue(event.target);
            } else {
              await this.pollOnce();
            }
          } else if (event.type === "scene.restart") {
            await this.applier.restartRuntime();
          }
        }, signal);
      } catch (err) {
        if (signal.aborted) break;
        this.onError(err);
      }
      if (signal.aborted) break;
      await sleepAbortable(this.reconnectDelayMs, signal);
    }
  }

  async stop(): Promise<void> {
    if (!this.abortController) return;
    this.abortController.abort();
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.sseLoop) {
      await this.sseLoop;
      this.sseLoop = null;
    }
    this.abortController = null;
  }
}

function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    timer.unref?.();
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}
