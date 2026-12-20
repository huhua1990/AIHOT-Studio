import type { SourceDef } from "@aihot-studio/bundle-schema";
import { checkSourcesHealth, type SourceHealthResult } from "./source-health.ts";

export interface CatalogCandidate {
  id: string;
  name: string;
  url: string;
  tier: "T1" | "T1_5" | "T2";
  tags: string[];
  reason: string;
  domains: string[];
}

export interface DiscoveredSourceCandidate {
  origin: "llm" | "catalog";
  reason: string;
  source: SourceDef;
  health?: SourceHealthResult;
}

export interface SourceDiscoveryReport {
  mode: "llm" | "catalog";
  topic: string;
  discoveredAt: string;
  candidates: DiscoveredSourceCandidate[];
}

const CURATED_CATALOG: CatalogCandidate[] = [
  // AI / 大模型
  {
    id: "rss-openai-news",
    name: "OpenAI News",
    url: "https://openai.com/news/rss.xml",
    tier: "T1",
    tags: ["ai", "official", "models"],
    reason: "OpenAI 官方一手产品与研究动态",
    domains: ["ai", "人工智能", "大模型", "llm", "agent", "机器学习", "智讯"],
  },
  {
    id: "rss-huggingface-blog",
    name: "Hugging Face Blog",
    url: "https://huggingface.co/blog/feed.xml",
    tier: "T1_5",
    tags: ["ai", "opensource", "models"],
    reason: "开源模型发布、评测与工程实践权威阵地",
    domains: ["ai", "人工智能", "大模型", "llm", "开源", "open source", "开发者"],
  },
  {
    id: "rss-google-ai-blog",
    name: "Google Research Blog",
    url: "https://research.google/blog/rss/",
    tier: "T1",
    tags: ["ai", "research"],
    reason: "Google 官方前沿 AI 研究论文与系统动态",
    domains: ["ai", "人工智能", "大模型", "论文", "研究", "llm"],
  },
  {
    id: "rss-simon-willison",
    name: "Simon Willison's Weblog",
    url: "https://simonwillison.net/atom/everything/",
    tier: "T2",
    tags: ["ai", "engineering", "opensource"],
    reason: "高质量独立 AI 工程评论与工具速递",
    domains: ["ai", "人工智能", "agent", "开源", "开发者", "软件"],
  },
  {
    id: "rss-the-decoder",
    name: "The Decoder",
    url: "https://the-decoder.com/feed/",
    tier: "T2",
    tags: ["ai", "media"],
    reason: "聚焦全球 AI 行业与大模型新闻的专业媒体",
    domains: ["ai", "人工智能", "大模型", "科技"],
  },
  {
    id: "rss-mit-tech-review-ai",
    name: "MIT Technology Review · AI",
    url: "https://www.technologyreview.com/topic/artificial-intelligence/feed",
    tier: "T1_5",
    tags: ["ai", "analysis"],
    reason: "深度科技产业分析与政策趋势",
    domains: ["ai", "人工智能", "科技", "产业", "法律", "合规"],
  },

  // 半导体 / 芯片 / 硬件
  {
    id: "rss-semiengineering",
    name: "Semiconductor Engineering",
    url: "https://semiengineering.com/feed/",
    tier: "T1_5",
    tags: ["chips", "hardware"],
    reason: "半导体制造、封装、EDA 与芯片架构专业源",
    domains: ["芯片", "半导体", "硬件", "gpu", "chip", "semiconductor", "芯闻"],
  },
  {
    id: "rss-tomshardware",
    name: "Tom's Hardware",
    url: "https://www.tomshardware.com/feeds/all",
    tier: "T2",
    tags: ["hardware", "gpu", "chips"],
    reason: "CPU/GPU 与消费级硬件评测和供应链新闻",
    domains: ["芯片", "半导体", "硬件", "gpu", "chip", "semiconductor", "科技"],
  },
  {
    id: "rss-servethehome",
    name: "ServeTheHome",
    url: "https://www.servethehome.com/feed/",
    tier: "T2",
    tags: ["hardware", "datacenter", "gpu"],
    reason: "数据中心、AI 算力服务器与网络硬件深度评测",
    domains: ["芯片", "半导体", "硬件", "算力", "服务器", "gpu", "ai"],
  },
  {
    id: "rss-ieee-spectrum",
    name: "IEEE Spectrum",
    url: "https://spectrum.ieee.org/feeds/feed.rss",
    tier: "T1_5",
    tags: ["hardware", "engineering", "ai"],
    reason: "IEEE 官方工程与半导体前沿报道",
    domains: ["芯片", "半导体", "硬件", "机器人", "工程", "科技"],
  },

  // 开源 / 开发者
  {
    id: "rss-github-blog",
    name: "GitHub Blog",
    url: "https://github.blog/feed/",
    tier: "T1",
    tags: ["opensource", "devtools"],
    reason: "GitHub 官方工程博客与开发者生态动态",
    domains: ["开源", "开发者", "工程", "git", "open source", "oss", "软件", "科技"],
  },
  {
    id: "rss-hacker-news-best",
    name: "Hacker News Frontpage",
    url: "https://hnrss.org/frontpage",
    tier: "T2",
    tags: ["opensource", "tech", "ai"],
    reason: "全球极客社区高热度技术与开源项目精选",
    domains: ["开源", "开发者", "ai", "科技", "创业", "oss", "open source"],
  },
  {
    id: "rss-cloudflare-blog",
    name: "Cloudflare Blog",
    url: "https://blog.cloudflare.com/rss/",
    tier: "T1",
    tags: ["infra", "security", "engineering"],
    reason: "高质量边缘计算、网络安全与系统架构文章",
    domains: ["开源", "开发者", "安全", "云原生", "工程", "infra"],
  },
  {
    id: "rss-changelog-news",
    name: "Changelog News",
    url: "https://changelog.com/news/feed",
    tier: "T2",
    tags: ["opensource", "podcast"],
    reason: "每周精选开源与软件工程重要动态",
    domains: ["开源", "开发者", "oss", "open source", "软件"],
  },

  // 金融 / 财研
  {
    id: "rss-cnbc-top",
    name: "CNBC Top News",
    url: "https://www.cnbc.com/id/100003114/device/rss/rss.html",
    tier: "T1_5",
    tags: ["finance", "market"],
    reason: "全球宏观市场、美股财报与央行政策快讯",
    domains: ["金融", "财研", "财经", "股市", "宏观", "finance", "投资"],
  },
  {
    id: "rss-ft-world",
    name: "Financial Times · World",
    url: "https://www.ft.com/rss/home",
    tier: "T1_5",
    tags: ["finance", "macro"],
    reason: "全球商业与宏观金融权威分析",
    domains: ["金融", "财研", "财经", "宏观", "finance", "商业"],
  },
  {
    id: "rss-fed-press",
    name: "Federal Reserve Press Releases",
    url: "https://www.federalreserve.gov/feeds/press_all.xml",
    tier: "T1",
    tags: ["finance", "policy", "official"],
    reason: "美联储官方一手货币政策与利率决议公告",
    domains: ["金融", "财研", "宏观", "利率", "policy", "finance"],
  },

  // 法律 / 合规
  {
    id: "rss-iapp-news",
    name: "IAPP Privacy News",
    url: "https://iapp.org/news/rss/",
    tier: "T1_5",
    tags: ["law", "privacy", "compliance"],
    reason: "全球数据隐私与 AI 合规治理专业媒体",
    domains: ["法律", "合规", "隐私", "监管", "law", "compliance", "ai"],
  },
  {
    id: "rss-eff-updates",
    name: "EFF Updates",
    url: "https://www.eff.org/rss/updates.xml",
    tier: "T1_5",
    tags: ["law", "policy", "tech"],
    reason: "数字权利、版权与科技立法前沿追踪",
    domains: ["法律", "合规", "政策", "隐私", "law", "开源"],
  },
  {
    id: "rss-scotusblog",
    name: "SCOTUSblog",
    url: "https://www.scotusblog.com/feed/",
    tier: "T1_5",
    tags: ["law", "court"],
    reason: "权威判例分析与重大司法动向解读",
    domains: ["法律", "合规", "判例", "司法", "law"],
  },

  // NBA / 体育
  {
    id: "rss-espn-nba",
    name: "ESPN NBA News",
    url: "https://www.espn.com/espn/rss/nba/news",
    tier: "T1_5",
    tags: ["nba", "sports"],
    reason: "ESPN 官方 NBA 赛况、交易与伤病快讯",
    domains: ["nba", "篮球", "体育", "sports", "场边"],
  },
  {
    id: "rss-cbssports-nba",
    name: "CBS Sports NBA",
    url: "https://www.cbssports.com/rss/headlines/nba/",
    tier: "T2",
    tags: ["nba", "sports"],
    reason: "NBA 比赛综述、球员表现与交易传闻",
    domains: ["nba", "篮球", "体育", "sports", "场边"],
  },
  {
    id: "rss-yahoo-nba",
    name: "Yahoo Sports NBA",
    url: "https://sports.yahoo.com/nba/rss.xml",
    tier: "T2",
    tags: ["nba", "sports"],
    reason: "主流体育媒体 NBA 即时新闻源",
    domains: ["nba", "篮球", "体育", "sports", "场边"],
  },

  // 科技综合
  {
    id: "rss-arstechnica",
    name: "Ars Technica",
    url: "https://feeds.arstechnica.com/arstechnica/index",
    tier: "T2",
    tags: ["tech", "science"],
    reason: "深度科技、软件、硬件与政策报道",
    domains: ["科技", "硬件", "ai", "芯片", "法律", "开源"],
  },
  {
    id: "rss-theverge",
    name: "The Verge",
    url: "https://www.theverge.com/rss/index.xml",
    tier: "T2",
    tags: ["tech", "product"],
    reason: "全球消费科技与重要产品发布快讯",
    domains: ["科技", "ai", "硬件", "产品"],
  },
];

function slugifyId(input: string): string {
  const clean = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36);
  return clean ? (clean.startsWith("rss-") ? clean : `rss-${clean}`) : `rss-src-${Date.now().toString(36)}`;
}

function normalizeUrl(url: string): string {
  return url.trim().replace(/\/+$/, "").toLowerCase();
}

function toSourceDef(c: {
  id: string;
  name: string;
  url: string;
  tier: "T1" | "T1_5" | "T2";
  tags: string[];
}): SourceDef {
  return {
    id: c.id,
    name: c.name,
    kind: "rss",
    config: { feedUrl: c.url },
    tier: c.tier,
    owner_entity_id: null,
    participation_mode: "editorial",
    interval_minutes: c.tier === "T1" ? 30 : 60,
    tags: c.tags,
    site_fulltext: false,
    syndicate_fulltext: false,
    enabled: true,
  };
}

function extractExistingKeys(existing: SourceDef[]): { ids: Set<string>; urls: Set<string> } {
  const ids = new Set<string>();
  const urls = new Set<string>();
  for (const s of existing) {
    ids.add(s.id.toLowerCase());
    const cfg = (s.config ?? {}) as Record<string, unknown>;
    for (const k of ["feedUrl", "url", "listUrl", "endpoint"]) {
      const val = cfg[k];
      if (typeof val === "string" && val.trim()) {
        urls.add(normalizeUrl(val));
      }
    }
  }
  return { ids, urls };
}

function scoreCatalogItem(item: CatalogCandidate, tokens: string[]): number {
  const haystack = `${item.name} ${item.reason} ${item.tags.join(" ")} ${item.domains.join(" ")}`.toLowerCase();
  let score = 0;
  for (const tok of tokens) {
    if (!tok) continue;
    if (item.domains.some((d) => d.toLowerCase().includes(tok) || tok.includes(d.toLowerCase()))) score += 4;
    else if (haystack.includes(tok)) score += 2;
  }
  if (item.tier === "T1") score += 0.3;
  else if (item.tier === "T1_5") score += 0.15;
  return score;
}

async function recommendWithLlm(
  topic: string,
  keywords: string,
  limit: number,
  llm: { apiKey: string; baseUrl: string; model: string },
  fetchFn: typeof fetch,
): Promise<Array<{ id: string; name: string; url: string; tier: "T1" | "T1_5" | "T2"; tags: string[]; reason: string }>> {
  const endpoint = `${llm.baseUrl.replace(/\/+$/, "")}/chat/completions`;
  const sysPrompt = [
    "你是一个专业的新闻情报信源顾问。",
    "请根据用户给出的行业主题，推荐真实存在、长期维护的官方或权威 RSS/Atom 订阅源。",
    "严格返回 JSON 对象：{\"sources\": [{\"name\": \"...\", \"url\": \"https://...\", \"tier\": \"T1|T1_5|T2\", \"tags\": [\"...\"], \"reason\": \"一句话推荐理由\"}]}",
    "不要返回 markdown 代码块或额外解释。",
  ].join("\n");
  const userPrompt = `行业主题：${topic}\n补充关键词：${keywords || "无"}\n推荐数量：最多 ${limit} 个。`;

  const res = await fetchFn(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${llm.apiKey}`,
    },
    body: JSON.stringify({
      model: llm.model,
      temperature: 0.2,
      messages: [
        { role: "system", content: sysPrompt },
        { role: "user", content: userPrompt },
      ],
    }),
  });
  if (!res.ok) {
    throw new Error(`LLM discovery HTTP ${res.status}`);
  }
  const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const raw = (data.choices?.[0]?.message?.content ?? "").trim();
  const stripped = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  const parsed = JSON.parse(stripped) as { sources?: unknown[] };
  if (!Array.isArray(parsed.sources)) return [];

  const out: Array<{ id: string; name: string; url: string; tier: "T1" | "T1_5" | "T2"; tags: string[]; reason: string }> = [];
  for (const entry of parsed.sources) {
    if (!entry || typeof entry !== "object") continue;
    const obj = entry as Record<string, unknown>;
    const name = typeof obj.name === "string" ? obj.name.trim() : "";
    const url = typeof obj.url === "string" ? obj.url.trim() : "";
    if (!name || !/^https?:\/\//i.test(url)) continue;
    const rawTier = typeof obj.tier === "string" ? obj.tier.trim().toUpperCase() : "T2";
    const tier: "T1" | "T1_5" | "T2" = rawTier === "T1" ? "T1" : rawTier === "T1_5" ? "T1_5" : "T2";
    const tags = Array.isArray(obj.tags) ? obj.tags.filter((t): t is string => typeof t === "string" && t.trim().length > 0).slice(0, 5) : [];
    const reason = typeof obj.reason === "string" && obj.reason.trim() ? obj.reason.trim() : "AI 推荐的高相关行业信源";
    out.push({ id: slugifyId(name), name, url, tier, tags, reason });
  }
  return out;
}

export interface DiscoverSourcesParams {
  topic: string;
  keywords?: string;
  existingSources: SourceDef[];
  probeHealth?: boolean;
  limit?: number;
  llm?: { apiKey: string; baseUrl: string; model: string } | null;
  fetchImpl?: typeof fetch;
  healthTimeoutMs?: number;
}

export async function discoverSourcesForScene(params: DiscoverSourcesParams): Promise<SourceDiscoveryReport> {
  const topic = params.topic.trim() || "科技";
  const keywords = params.keywords?.trim() ?? "";
  const limit = Math.max(1, Math.min(16, Math.floor(params.limit ?? 8)));
  const fetchFn = params.fetchImpl ?? fetch;
  const existing = extractExistingKeys(params.existingSources);

  const tokens = `${topic} ${keywords}`
    .toLowerCase()
    .split(/[\s,，、;/|]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  let mode: "llm" | "catalog" = "catalog";
  const picked: DiscoveredSourceCandidate[] = [];
  const seenIds = new Set(existing.ids);
  const seenUrls = new Set(existing.urls);

  const tryAdd = (origin: "llm" | "catalog", item: { id: string; name: string; url: string; tier: "T1" | "T1_5" | "T2"; tags: string[]; reason: string }) => {
    if (picked.length >= limit) return;
    const normUrl = normalizeUrl(item.url);
    if (seenUrls.has(normUrl)) return;
    let id = item.id;
    let suffix = 2;
    while (seenIds.has(id.toLowerCase())) {
      id = `${item.id}-${suffix++}`;
    }
    seenIds.add(id.toLowerCase());
    seenUrls.add(normUrl);
    picked.push({
      origin,
      reason: item.reason,
      source: toSourceDef({ ...item, id }),
    });
  };

  if (params.llm?.apiKey && params.llm.baseUrl && params.llm.model) {
    try {
      const llmItems = await recommendWithLlm(topic, keywords, limit, params.llm, fetchFn);
      if (llmItems.length > 0) {
        mode = "llm";
        for (const item of llmItems) tryAdd("llm", item);
      }
    } catch {
      // Automatically fall back to curated domain catalog if LLM call fails.
    }
  }

  const rankedCatalog = [...CURATED_CATALOG]
    .map((item) => ({ item, score: scoreCatalogItem(item, tokens) }))
    .sort((a, b) => b.score - a.score);

  const matching = rankedCatalog.filter((entry) => entry.score >= 2);
  const catalogPool = matching.length > 0 ? matching : rankedCatalog;
  for (const entry of catalogPool) {
    tryAdd("catalog", entry.item);
  }

  if (params.probeHealth !== false && picked.length > 0) {
    const report = await checkSourcesHealth(
      picked.map((p) => p.source),
      { concurrency: 6, timeoutMs: params.healthTimeoutMs ?? 6000, fetchImpl: fetchFn },
    );
    const byId = new Map(report.results.map((r) => [r.id, r]));
    for (const candidate of picked) {
      candidate.health = byId.get(candidate.source.id);
    }
    const statusOrder: Record<string, number> = { healthy: 0, degraded: 1, skipped: 2, failed: 3 };
    picked.sort((a, b) => (statusOrder[a.health?.status ?? "skipped"] ?? 2) - (statusOrder[b.health?.status ?? "skipped"] ?? 2));
  }

  return {
    mode,
    topic,
    discoveredAt: new Date().toISOString(),
    candidates: picked,
  };
}
