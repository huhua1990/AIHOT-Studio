import type { SourceDef } from "@aihot-studio/bundle-schema";

export type SourceHealthStatus = "healthy" | "degraded" | "failed" | "skipped";

export interface SourceHealthResult {
  id: string;
  name: string;
  kind: string;
  status: SourceHealthStatus;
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

function decodeXmlText(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseFeedItems(xml: string): { count: number; sampleTitles: string[] } {
  const blocks = xml.match(/<(item|entry)(?:\s[^>]*)?>[\s\S]*?<\/\1>/gi) ?? [];
  const sampleTitles: string[] = [];
  for (const block of blocks.slice(0, 3)) {
    const m = block.match(/<title(?:\s[^>]*)?>([\s\S]*?)<\/title>/i);
    if (m) {
      const title = decodeXmlText(m[1]);
      if (title) sampleTitles.push(title.slice(0, 120));
    }
  }
  return { count: blocks.length, sampleTitles };
}

function extractSourceUrl(source: SourceDef): string | null {
  const cfg = (source.config ?? {}) as Record<string, unknown>;
  for (const key of ["feedUrl", "url", "listUrl", "endpoint"]) {
    const val = cfg[key];
    if (typeof val === "string" && /^https?:\/\//i.test(val.trim())) {
      return val.trim();
    }
  }
  return null;
}

async function checkSingleSource(
  source: SourceDef,
  timeoutMs: number,
  fetchFn: typeof fetch,
): Promise<SourceHealthResult> {
  if (!["rss", "web_list", "json_list"].includes(source.kind)) {
    return {
      id: source.id,
      name: source.name,
      kind: source.kind,
      status: "skipped",
      url: extractSourceUrl(source),
      httpStatus: null,
      latencyMs: null,
      itemCount: null,
      sampleTitles: [],
      message: `类型 ${source.kind} 需专有凭证或内部推送，已跳过连通检测`,
    };
  }

  const url = extractSourceUrl(source);
  if (!url) {
    return {
      id: source.id,
      name: source.name,
      kind: source.kind,
      status: "failed",
      url: null,
      httpStatus: null,
      latencyMs: null,
      itemCount: null,
      sampleTitles: [],
      message: "缺少有效的 http/https 抓取地址",
    };
  }

  const start = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  timer.unref?.();

  try {
    const res = await fetchFn(url, {
      method: "GET",
      headers: {
        "User-Agent": "AIHOT-Studio-HealthCheck/1.0",
        Accept: source.kind === "json_list" ? "application/json,*/*" : "application/rss+xml,application/atom+xml,text/xml,text/html,*/*",
      },
      redirect: "follow",
      signal: controller.signal,
    });
    const latencyMs = Date.now() - start;

    if (!res.ok) {
      return {
        id: source.id,
        name: source.name,
        kind: source.kind,
        status: "failed",
        url,
        httpStatus: res.status,
        latencyMs,
        itemCount: null,
        sampleTitles: [],
        message: `HTTP ${res.status} ${res.statusText || ""}`.trim(),
      };
    }

    const body = await res.text();
    if (source.kind === "rss") {
      const parsed = parseFeedItems(body);
      if (parsed.count === 0) {
        return {
          id: source.id,
          name: source.name,
          kind: source.kind,
          status: "degraded",
          url,
          httpStatus: res.status,
          latencyMs,
          itemCount: 0,
          sampleTitles: [],
          message: "接口可连通，但未解析到 RSS/Atom 条目",
        };
      }
      return {
        id: source.id,
        name: source.name,
        kind: source.kind,
        status: "healthy",
        url,
        httpStatus: res.status,
        latencyMs,
        itemCount: parsed.count,
        sampleTitles: parsed.sampleTitles,
        message: `正常（解析到 ${parsed.count} 条）`,
      };
    }

    if (source.kind === "json_list") {
      try {
        const json = JSON.parse(body) as unknown;
        const count = Array.isArray(json)
          ? json.length
          : json && typeof json === "object"
            ? Object.keys(json as Record<string, unknown>).length
            : 0;
        return {
          id: source.id,
          name: source.name,
          kind: source.kind,
          status: count > 0 ? "healthy" : "degraded",
          url,
          httpStatus: res.status,
          latencyMs,
          itemCount: count,
          sampleTitles: [],
          message: count > 0 ? `JSON 正常（${count} 项）` : "JSON 可解析但内容为空",
        };
      } catch {
        return {
          id: source.id,
          name: source.name,
          kind: source.kind,
          status: "degraded",
          url,
          httpStatus: res.status,
          latencyMs,
          itemCount: null,
          sampleTitles: [],
          message: "HTTP 200 但响应非有效 JSON",
        };
      }
    }

    // web_list
    return {
      id: source.id,
      name: source.name,
      kind: source.kind,
      status: body.trim().length > 0 ? "healthy" : "degraded",
      url,
      httpStatus: res.status,
      latencyMs,
      itemCount: null,
      sampleTitles: [],
      message: body.trim().length > 0 ? `网页可访问（${(body.length / 1024).toFixed(1)} KB）` : "网页响应为空",
    };
  } catch (err) {
    const latencyMs = Date.now() - start;
    const msg =
      err instanceof Error && err.name === "AbortError"
        ? `请求超时（>${timeoutMs}ms）`
        : err instanceof Error
          ? err.message
          : String(err);
    return {
      id: source.id,
      name: source.name,
      kind: source.kind,
      status: "failed",
      url,
      httpStatus: null,
      latencyMs,
      itemCount: null,
      sampleTitles: [],
      message: msg,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function checkSourcesHealth(
  sources: SourceDef[],
  options: { concurrency?: number; timeoutMs?: number; fetchImpl?: typeof fetch } = {},
): Promise<SourceHealthReport> {
  const concurrency = Math.max(1, Math.min(12, options.concurrency ?? 6));
  const timeoutMs = Math.max(1000, options.timeoutMs ?? 8000);
  const fetchFn = options.fetchImpl ?? fetch;

  const results: SourceHealthResult[] = new Array(sources.length);
  let cursor = 0;

  async function worker() {
    while (cursor < sources.length) {
      const idx = cursor++;
      results[idx] = await checkSingleSource(sources[idx], timeoutMs, fetchFn);
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, sources.length || 1) }, () => worker()));

  let healthy = 0;
  let degraded = 0;
  let failed = 0;
  let skipped = 0;
  for (const r of results) {
    if (r.status === "healthy") healthy += 1;
    else if (r.status === "degraded") degraded += 1;
    else if (r.status === "failed") failed += 1;
    else skipped += 1;
  }

  return {
    checkedAt: new Date().toISOString(),
    total: results.length,
    healthy,
    degraded,
    failed,
    skipped,
    results,
  };
}
