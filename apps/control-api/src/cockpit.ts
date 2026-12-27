import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface SceneCockpitMetrics {
  sceneId: string;
  available: boolean;
  error?: string;
  articlesTotal: number;
  articles24h: number;
  selectedTotal: number;
  selected24h: number;
  storiesTotal: number;
  enabledSources: number;
  failingSources: number;
  latestDailyKey: string | null;
  latestDailyAt: string | null;
  llmCalls24h: number;
  llmCost24h: number;
  llmCurrency: string;
}

export interface CockpitTotals {
  sceneCount: number;
  onlineScenes: number;
  articlesTotal: number;
  articles24h: number;
  selectedTotal: number;
  selected24h: number;
  selectRate24h: number;
  storiesTotal: number;
  enabledSources: number;
  failingSources: number;
  llmCalls24h: number;
  llmCost24h: number;
  llmCurrency: string;
}

export interface CockpitReport {
  generatedAt: string;
  totals: CockpitTotals;
  scenes: SceneCockpitMetrics[];
}

export type CockpitQueryRunner = (databaseUrl: string, sql: string, pgContainer?: string) => Promise<string>;

export function buildCockpitQuerySql(schema?: string): string {
  const prefix = schema && /^[a-z_][a-z0-9_]*$/.test(schema) ? `SET search_path TO "${schema}", public; ` : "";
  return `${prefix}SELECT json_build_object(
  'articlesTotal', (SELECT count(*) FROM articles),
  'articles24h', (SELECT count(*) FROM articles WHERE discovered_at >= now() - interval '24 hours'),
  'selectedTotal', (SELECT count(*) FROM selected_state WHERE in_set),
  'selected24h', (SELECT count(*) FROM selected_state s JOIN articles a ON a.id = s.article_id WHERE s.in_set AND a.discovered_at >= now() - interval '24 hours'),
  'storiesTotal', (SELECT count(*) FROM stories),
  'enabledSources', (SELECT count(*) FROM sources WHERE enabled),
  'failingSources', (SELECT count(*) FROM sources WHERE enabled AND fail_count > 0),
  'latestDailyKey', (SELECT key FROM reports WHERE kind = 'daily' ORDER BY generated_at DESC NULLS LAST, key DESC LIMIT 1),
  'latestDailyAt', (SELECT generated_at::text FROM reports WHERE kind = 'daily' ORDER BY generated_at DESC NULLS LAST, key DESC LIMIT 1),
  'llmCalls24h', (SELECT count(*) FROM receipts WHERE created_at >= now() - interval '24 hours'),
  'llmCost24h', (SELECT COALESCE(SUM(NULLIF(cost::text, '')::numeric), 0) FROM receipts WHERE created_at >= now() - interval '24 hours'),
  'llmCurrency', COALESCE((SELECT currency FROM receipts WHERE currency IS NOT NULL AND currency <> '' ORDER BY created_at DESC LIMIT 1), 'USD')
)::text;`;
}

export async function defaultQueryRunner(databaseUrl: string, sql: string, pgContainer?: string): Promise<string> {
  if (pgContainer?.trim()) {
    const containerUrl = databaseUrl.replace("@localhost:", "@127.0.0.1:");
    const { stdout } = await execFileAsync("docker", ["exec", pgContainer.trim(), "psql", containerUrl, "-tA", "-c", sql]);
    return stdout;
  }
  const { stdout } = await execFileAsync("psql", [databaseUrl, "-tA", "-c", sql]);
  return stdout;
}

function emptyMetrics(sceneId: string, error: string): SceneCockpitMetrics {
  return {
    sceneId,
    available: false,
    error,
    articlesTotal: 0,
    articles24h: 0,
    selectedTotal: 0,
    selected24h: 0,
    storiesTotal: 0,
    enabledSources: 0,
    failingSources: 0,
    latestDailyKey: null,
    latestDailyAt: null,
    llmCalls24h: 0,
    llmCost24h: 0,
    llmCurrency: "USD",
  };
}

export async function collectSceneMetrics(
  sceneId: string,
  databaseUrl: string | null,
  pgContainer?: string,
  runner: CockpitQueryRunner = defaultQueryRunner,
  schema?: string,
): Promise<SceneCockpitMetrics> {
  if (!databaseUrl) {
    return emptyMetrics(sceneId, "未配置数据库连接");
  }
  try {
    const stdout = await runner(databaseUrl, buildCockpitQuerySql(schema), pgContainer);
    const jsonLine = stdout.trim().split(/\r?\n/).pop() ?? "";
    const parsed = JSON.parse(jsonLine) as Partial<SceneCockpitMetrics>;
    return {
      sceneId,
      available: true,
      articlesTotal: Number(parsed.articlesTotal ?? 0),
      articles24h: Number(parsed.articles24h ?? 0),
      selectedTotal: Number(parsed.selectedTotal ?? 0),
      selected24h: Number(parsed.selected24h ?? 0),
      storiesTotal: Number(parsed.storiesTotal ?? 0),
      enabledSources: Number(parsed.enabledSources ?? 0),
      failingSources: Number(parsed.failingSources ?? 0),
      latestDailyKey: parsed.latestDailyKey ?? null,
      latestDailyAt: parsed.latestDailyAt ?? null,
      llmCalls24h: Number(parsed.llmCalls24h ?? 0),
      llmCost24h: Number(parsed.llmCost24h ?? 0),
      llmCurrency: parsed.llmCurrency || "USD",
    };
  } catch (err) {
    return emptyMetrics(sceneId, err instanceof Error ? err.message.slice(0, 160) : String(err));
  }
}

export function aggregateCockpitTotals(items: SceneCockpitMetrics[], onlineScenes: number): CockpitTotals {
  let articlesTotal = 0;
  let articles24h = 0;
  let selectedTotal = 0;
  let selected24h = 0;
  let storiesTotal = 0;
  let enabledSources = 0;
  let failingSources = 0;
  let llmCalls24h = 0;
  let llmCost24h = 0;
  let llmCurrency = "USD";

  for (const m of items) {
    if (!m.available) continue;
    articlesTotal += m.articlesTotal;
    articles24h += m.articles24h;
    selectedTotal += m.selectedTotal;
    selected24h += m.selected24h;
    storiesTotal += m.storiesTotal;
    enabledSources += m.enabledSources;
    failingSources += m.failingSources;
    llmCalls24h += m.llmCalls24h;
    llmCost24h += m.llmCost24h;
    if (m.llmCurrency) llmCurrency = m.llmCurrency;
  }

  const selectRate24h = articles24h > 0 ? Number(((selected24h / articles24h) * 100).toFixed(1)) : 0;

  return {
    sceneCount: items.length,
    onlineScenes,
    articlesTotal,
    articles24h,
    selectedTotal,
    selected24h,
    selectRate24h,
    storiesTotal,
    enabledSources,
    failingSources,
    llmCalls24h,
    llmCost24h: Number(llmCost24h.toFixed(4)),
    llmCurrency,
  };
}
