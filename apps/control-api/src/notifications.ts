import { createHmac } from "node:crypto";
import { defaultQueryRunner, type CockpitQueryRunner, type SceneCockpitMetrics } from "./cockpit.ts";
import { decryptSecret, maskSecret } from "./crypto.ts";
import type {
  AlertRulesConfig,
  ChannelKind,
  DeliveryMode,
  HeartbeatRecord,
  NotificationChannelRecord,
  SceneRecord,
} from "./store/types.ts";

export interface NotificationItem {
  title: string;
  url?: string;
  summary?: string;
  score?: number | null;
  category?: string | null;
}

export interface NotificationMessage {
  event: string;
  category: "digest" | "alert" | "test";
  severity: "info" | "warning" | "critical";
  title: string;
  summary: string;
  sceneId?: string;
  sceneName?: string;
  siteUrl?: string;
  items?: NotificationItem[];
  timestamp?: string;
}

export interface BuiltChannelRequest {
  url: string;
  method: "POST";
  headers: Record<string, string>;
  body: string;
}

export interface SendNotificationResult {
  ok: boolean;
  statusCode?: number;
  error?: string;
}

export interface EvaluatedAlert {
  dedupeKey: string;
  sceneId: string;
  sceneName: string;
  kind: "instance_failed" | "failing_sources" | "cost_limit";
  message: NotificationMessage;
}

export interface DigestPreview {
  sceneId: string;
  sceneName: string;
  mode: DeliveryMode;
  dailyKey: string | null;
  dailyAt: string | null;
  dailySummary: string;
  items: NotificationItem[];
  message: NotificationMessage;
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function truncate(input: string, maxLen: number): string {
  const clean = input.trim().replace(/\s+/g, " ");
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(0, maxLen - 1))}…`;
}

function formatMarkdownLines(msg: NotificationMessage, includeHeading = true): string {
  const lines: string[] = [];
  if (includeHeading) {
    lines.push(`### ${msg.title}`);
  }
  if (msg.summary) {
    lines.push(msg.summary);
  }
  if (msg.items && msg.items.length > 0) {
    lines.push("");
    msg.items.forEach((item, idx) => {
      const scoreBadge = item.score != null && Number.isFinite(item.score) ? ` \`${Math.round(item.score)}分\`` : "";
      const titlePart = item.url ? `[${item.title}](${item.url})` : item.title;
      lines.push(`${idx + 1}. ${titlePart}${scoreBadge}`);
      if (item.summary) {
        lines.push(`   ${truncate(item.summary, 90)}`);
      }
    });
  }
  if (msg.siteUrl) {
    lines.push("");
    lines.push(`[打开站点](${msg.siteUrl})`);
  }
  return lines.join("\n");
}

function formatFeishuMarkdown(msg: NotificationMessage): string {
  const lines: string[] = [];
  if (msg.summary) {
    lines.push(msg.summary);
  }
  if (msg.items && msg.items.length > 0) {
    lines.push("");
    msg.items.forEach((item, idx) => {
      const scoreBadge = item.score != null && Number.isFinite(item.score) ? ` · **${Math.round(item.score)}分**` : "";
      const titlePart = item.url ? `[${item.title}](${item.url})` : `**${item.title}**`;
      lines.push(`${idx + 1}. ${titlePart}${scoreBadge}`);
      if (item.summary) {
        lines.push(`<font color='grey'>${truncate(item.summary, 90)}</font>`);
      }
    });
  }
  return lines.join("\n");
}

function formatTelegramHtml(msg: NotificationMessage): string {
  const lines: string[] = [];
  lines.push(`<b>${escapeHtml(msg.title)}</b>`);
  if (msg.summary) {
    lines.push(escapeHtml(msg.summary));
  }
  if (msg.items && msg.items.length > 0) {
    lines.push("");
    msg.items.forEach((item, idx) => {
      const scoreBadge = item.score != null && Number.isFinite(item.score) ? ` (${Math.round(item.score)}分)` : "";
      const safeTitle = escapeHtml(item.title);
      const titlePart = item.url ? `<a href="${escapeHtml(item.url)}">${safeTitle}</a>` : safeTitle;
      lines.push(`${idx + 1}. ${titlePart}${scoreBadge}`);
      if (item.summary) {
        lines.push(`<i>${escapeHtml(truncate(item.summary, 90))}</i>`);
      }
    });
  }
  if (msg.siteUrl) {
    lines.push("");
    lines.push(`<a href="${escapeHtml(msg.siteUrl)}">打开站点</a>`);
  }
  return lines.join("\n");
}

export function buildChannelRequest(
  kind: ChannelKind,
  target: string,
  message: NotificationMessage,
  options: { secret?: string; chatId?: string; nowMs?: number } = {},
): BuiltChannelRequest {
  const nowMs = options.nowMs ?? Date.now();
  const timestampIso = message.timestamp ?? new Date(nowMs).toISOString();
  const secret = options.secret?.trim() || "";

  if (kind === "feishu") {
    const elements: Array<Record<string, unknown>> = [
      {
        tag: "div",
        text: {
          tag: "lark_md",
          content: formatFeishuMarkdown(message) || message.title,
        },
      },
    ];
    if (message.siteUrl) {
      elements.push({
        tag: "action",
        actions: [
          {
            tag: "button",
            text: { tag: "plain_text", content: "打开站点" },
            type: "primary",
            url: message.siteUrl,
          },
        ],
      });
    }
    const payload: Record<string, unknown> = {
      msg_type: "interactive",
      card: {
        header: {
          title: { tag: "plain_text", content: message.title },
          template: message.severity === "critical" || message.severity === "warning" ? "red" : "turquoise",
        },
        elements,
      },
    };
    if (secret) {
      const tsSec = String(Math.floor(nowMs / 1000));
      const sign = createHmac("sha256", `${tsSec}\n${secret}`).update("").digest("base64");
      payload.timestamp = tsSec;
      payload.sign = sign;
    }
    return {
      url: target,
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    };
  }

  if (kind === "dingtalk") {
    let url = target;
    if (secret) {
      const tsMs = String(nowMs);
      const sign = createHmac("sha256", secret).update(`${tsMs}\n${secret}`).digest("base64");
      const sep = url.includes("?") ? "&" : "?";
      url = `${url}${sep}timestamp=${encodeURIComponent(tsMs)}&sign=${encodeURIComponent(sign)}`;
    }
    const payload = {
      msgtype: "markdown",
      markdown: {
        title: message.title,
        text: formatMarkdownLines(message, true),
      },
    };
    return {
      url,
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    };
  }

  if (kind === "wecom") {
    const payload = {
      msgtype: "markdown",
      markdown: {
        content: formatMarkdownLines(message, true),
      },
    };
    return {
      url: target,
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    };
  }

  if (kind === "telegram") {
    const chatId = options.chatId?.trim() ?? "";
    if (!chatId) {
      throw new Error("Telegram 通道缺少 Chat ID");
    }
    const cleanToken = target.trim();
    const url = `https://api.telegram.org/bot${cleanToken}/sendMessage`;
    const payload = {
      chat_id: chatId,
      text: formatTelegramHtml(message),
      parse_mode: "HTML",
      disable_web_page_preview: true,
    };
    return {
      url,
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    };
  }

  // Generic Webhook
  const payload = {
    event: message.event,
    category: message.category,
    severity: message.severity,
    title: message.title,
    summary: message.summary,
    sceneId: message.sceneId ?? null,
    sceneName: message.sceneName ?? null,
    siteUrl: message.siteUrl ?? null,
    items: message.items ?? [],
    timestamp: timestampIso,
  };
  const body = JSON.stringify(payload);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-AIHOT-Event": message.event,
  };
  if (secret) {
    const sig = createHmac("sha256", secret).update(body).digest("hex");
    headers["X-AIHOT-Signature-256"] = `sha256=${sig}`;
  }
  return {
    url: target,
    method: "POST",
    headers,
    body,
  };
}

export function maskChannelTarget(kind: ChannelKind, rawTarget: string): string {
  const trimmed = rawTarget.trim();
  if (kind === "telegram") {
    return maskSecret(trimmed);
  }
  try {
    const parsed = new URL(trimmed);
    const segments = parsed.pathname.split("/").filter(Boolean);
    const maskedSegments = segments.map((seg, idx) => {
      if (idx === segments.length - 1) {
        if (seg.length > 8) return `${seg.slice(0, 4)}••••${seg.slice(-4)}`;
        if (seg.length > 4) return `${seg.slice(0, 2)}••••${seg.slice(-2)}`;
        return "••••";
      }
      return seg;
    });
    const pathPart = maskedSegments.length > 0 ? `/${maskedSegments.join("/")}` : "";
    const queryHint = parsed.search ? "?…" : "";
    return `${parsed.origin}${pathPart}${queryHint}`;
  } catch {
    return maskSecret(trimmed);
  }
}

export async function sendNotification(
  channel: NotificationChannelRecord,
  masterKey: Buffer,
  message: NotificationMessage,
  fetchImpl: typeof fetch = fetch,
): Promise<SendNotificationResult> {
  let target: string;
  let secret: string | undefined;
  try {
    target = decryptSecret(channel.targetEncrypted, masterKey);
    if (channel.secretEncrypted) {
      secret = decryptSecret(channel.secretEncrypted, masterKey);
    }
  } catch (err) {
    return { ok: false, error: `解密通道配置失败：${err instanceof Error ? err.message : String(err)}` };
  }

  let built: BuiltChannelRequest;
  try {
    built = buildChannelRequest(channel.kind, target, message, {
      secret,
      chatId: channel.chatId,
    });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  timer.unref?.();

  try {
    const res = await fetchImpl(built.url, {
      method: built.method,
      headers: built.headers,
      body: built.body,
      signal: controller.signal,
    });
    const rawText = await res.text();
    if (!res.ok) {
      return {
        ok: false,
        statusCode: res.status,
        error: `HTTP ${res.status}${rawText ? `: ${truncate(rawText, 120)}` : ""}`,
      };
    }

    if (rawText) {
      try {
        const json = JSON.parse(rawText) as Record<string, unknown>;
        if (channel.kind === "feishu") {
          const code = json.code ?? json.StatusCode;
          if (typeof code === "number" && code !== 0) {
            return { ok: false, statusCode: res.status, error: `飞书返回错误 ${code}: ${String(json.msg ?? json.StatusMessage ?? "")}` };
          }
        } else if (channel.kind === "dingtalk" || channel.kind === "wecom") {
          if (typeof json.errcode === "number" && json.errcode !== 0) {
            return { ok: false, statusCode: res.status, error: `${channel.kind === "dingtalk" ? "钉钉" : "企微"}返回错误 ${json.errcode}: ${String(json.errmsg ?? "")}` };
          }
        } else if (channel.kind === "telegram") {
          if (json.ok === false) {
            return { ok: false, statusCode: res.status, error: `Telegram 返回错误: ${String(json.description ?? "unknown")}` };
          }
        }
      } catch {
        // Non-JSON 2xx responses (common for custom webhooks) are treated as success.
      }
    }

    return { ok: true, statusCode: res.status };
  } catch (err) {
    const msg = err instanceof Error ? (err.name === "AbortError" ? "请求超时（10s）" : err.message) : String(err);
    return { ok: false, error: msg };
  } finally {
    clearTimeout(timer);
  }
}

export function buildDigestQuerySql(maxItems: number): string {
  const limit = Math.max(1, Math.min(30, Math.floor(maxItems || 8)));
  return `SELECT json_build_object(
  'dailyKey', (SELECT key FROM reports WHERE kind = 'daily' ORDER BY generated_at DESC NULLS LAST, key DESC LIMIT 1),
  'dailyAt', (SELECT generated_at::text FROM reports WHERE kind = 'daily' ORDER BY generated_at DESC NULLS LAST, key DESC LIMIT 1),
  'dailyContent', (SELECT content FROM reports WHERE kind = 'daily' ORDER BY generated_at DESC NULLS LAST, key DESC LIMIT 1),
  'items', COALESCE((
    SELECT json_agg(row_to_json(t)) FROM (
      SELECT
        COALESCE(NULLIF(an.title_zh, ''), a.title) AS title,
        a.url AS url,
        an.score AS score,
        an.category AS category,
        left(COALESCE(an.summary_zh, ''), 140) AS summary
      FROM selected_state s
      JOIN articles a ON a.id = s.article_id
      LEFT JOIN LATERAL (
        SELECT title_zh, summary_zh, score, category
        FROM analyses
        WHERE article_id = a.id
        ORDER BY id DESC
        LIMIT 1
      ) an ON true
      WHERE s.in_set
      ORDER BY a.discovered_at DESC
      LIMIT ${limit}
    ) t
  ), '[]'::json)
)::text;`;
}

function looksLikeRawId(text: string): boolean {
  const trimmed = text.trim();
  return /^[a-z0-9_-]{18,40}$/i.test(trimmed) && !/\s/.test(trimmed);
}

function extractDailySummary(content: unknown): string {
  if (!content || typeof content !== "object") return "";
  const obj = content as Record<string, unknown>;

  // Real AIHOT daily report schema: content.lead = { title, leadParagraph }
  if (obj.lead && typeof obj.lead === "object") {
    const leadObj = obj.lead as Record<string, unknown>;
    if (typeof leadObj.leadParagraph === "string" && leadObj.leadParagraph.trim()) {
      return truncate(leadObj.leadParagraph, 220);
    }
    if (typeof leadObj.title === "string" && leadObj.title.trim()) {
      return truncate(leadObj.title, 220);
    }
  }

  for (const key of ["summary", "overview", "lead", "headline", "intro", "digest"]) {
    const val = obj[key];
    if (typeof val === "string" && val.trim() && !looksLikeRawId(val)) return truncate(val, 220);
  }
  if (Array.isArray(obj.picks)) {
    const titles = obj.picks
      .slice(0, 2)
      .map((p) => (p && typeof (p as { title?: unknown }).title === "string" ? String((p as { title: string }).title).trim() : ""))
      .filter((t) => t && !looksLikeRawId(t));
    if (titles.length > 0) return truncate(`今日重点：${titles.join("；")}`, 220);
  }
  if (Array.isArray(obj.highlights)) {
    const firstTexts = obj.highlights
      .slice(0, 3)
      .map((h) => (typeof h === "string" ? h : typeof (h as { title?: unknown })?.title === "string" ? String((h as { title: string }).title) : ""))
      .filter((t) => t && !looksLikeRawId(t));
    if (firstTexts.length > 0) return truncate(firstTexts.join("；"), 220);
  }
  if (Array.isArray(obj.sections)) {
    const labels = obj.sections
      .slice(0, 4)
      .map((s) => {
        const rec = s as { label?: unknown; title?: unknown };
        return typeof rec?.label === "string" ? rec.label : typeof rec?.title === "string" ? rec.title : "";
      })
      .filter(Boolean);
    if (labels.length > 0) return `涵盖板块：${labels.join("、")}`;
  }
  return "";
}

function extractDailyItems(content: unknown, maxItems: number): NotificationItem[] {
  if (!content || typeof content !== "object") return [];
  const obj = content as Record<string, unknown>;
  const out: NotificationItem[] = [];
  const seen = new Set<string>();

  const pushCandidate = (entry: unknown) => {
    if (!entry || typeof entry !== "object" || out.length >= maxItems) return;
    const e = entry as Record<string, unknown>;
    const title = typeof e.title === "string" ? e.title.trim() : typeof e.headline === "string" ? e.headline.trim() : "";
    if (!title || seen.has(title)) return;
    seen.add(title);
    const url =
      typeof e.sourceUrl === "string" && e.sourceUrl.trim()
        ? e.sourceUrl.trim()
        : typeof e.url === "string" && e.url.trim()
          ? e.url.trim()
          : undefined;
    const rawScore = e.score;
    const score = typeof rawScore === "number" ? rawScore : typeof rawScore === "string" && rawScore.trim() ? Number(rawScore) : null;
    out.push({
      title,
      url,
      score: score != null && Number.isFinite(score) ? score : null,
      summary: typeof e.summary === "string" ? truncate(e.summary, 120) : undefined,
    });
  };

  if (Array.isArray(obj.picks)) obj.picks.forEach(pushCandidate);
  if (Array.isArray(obj.sections)) {
    for (const sec of obj.sections) {
      if (sec && typeof sec === "object" && Array.isArray((sec as { items?: unknown[] }).items)) {
        (sec as { items: unknown[] }).items.forEach(pushCandidate);
      }
    }
  }
  if (out.length === 0 && Array.isArray(obj.items)) obj.items.forEach(pushCandidate);
  if (out.length === 0 && Array.isArray(obj.highlights)) obj.highlights.forEach(pushCandidate);
  if (out.length === 0 && Array.isArray(obj.flashes)) obj.flashes.forEach(pushCandidate);
  return out.slice(0, maxItems);
}

export async function collectSceneDigest(
  scene: Pick<SceneRecord, "id" | "displayName" | "domain">,
  databaseUrl: string | null,
  pgContainer: string | undefined,
  opts: { mode: DeliveryMode; maxItems: number; siteUrl?: string },
  runner: CockpitQueryRunner = defaultQueryRunner,
): Promise<DigestPreview> {
  if (!databaseUrl) {
    throw new Error(`场景「${scene.displayName}」未配置数据库连接，无法读取日报与精选`);
  }

  const raw = await runner(databaseUrl, buildDigestQuerySql(opts.maxItems), pgContainer);
  const parsed = JSON.parse(raw.trim()) as {
    dailyKey?: string | null;
    dailyAt?: string | null;
    dailyContent?: unknown;
    items?: Array<{
      title?: string;
      url?: string;
      score?: number | string | null;
      category?: string | null;
      summary?: string | null;
    }>;
  };

  const dailyKey = parsed.dailyKey ?? null;
  const dailyAt = parsed.dailyAt ?? null;
  const dailySummary = extractDailySummary(parsed.dailyContent);
  const selectedItems: NotificationItem[] = (parsed.items ?? [])
    .filter((it) => Boolean(it?.title?.trim()))
    .map((it) => ({
      title: String(it.title).trim(),
      url: it.url || undefined,
      score: it.score != null && it.score !== "" ? Number(it.score) : null,
      category: it.category || null,
      summary: it.summary ? truncate(it.summary, 120) : undefined,
    }));

  const dailyItems = extractDailyItems(parsed.dailyContent, opts.maxItems);
  let items: NotificationItem[];
  let title: string;
  let summary: string;

  if (opts.mode === "daily") {
    items = dailyItems;
    title = dailyKey ? `${scene.displayName} · 日报 ${dailyKey}` : `${scene.displayName} · 日报更新`;
    summary = dailySummary || (dailyKey ? `最新日报期号 ${dailyKey}` : "暂未生成日报，可稍后再试或切换为精选模式。");
  } else if (opts.mode === "stories") {
    items = selectedItems;
    title = `${scene.displayName} · 精选热点（${items.length} 条）`;
    summary = items.length > 0 ? `为你整理最新入库的 ${items.length} 条精选内容。` : "当前暂无入库精选文章。";
  } else {
    items = selectedItems.length > 0 ? selectedItems : dailyItems;
    title = dailyKey
      ? `${scene.displayName} · 日报与精选（${dailyKey}）`
      : `${scene.displayName} · 精选简报（${items.length} 条）`;
    summary =
      dailySummary ||
      (items.length > 0 ? `最新精选共 ${items.length} 条，按发现时间倒序整理。` : "当前暂无可分发的日报或精选内容。");
  }

  const message: NotificationMessage = {
    event: `scene.digest.${opts.mode}`,
    category: "digest",
    severity: "info",
    title,
    summary,
    sceneId: scene.id,
    sceneName: scene.displayName,
    siteUrl: opts.siteUrl,
    items,
    timestamp: new Date().toISOString(),
  };

  return {
    sceneId: scene.id,
    sceneName: scene.displayName,
    mode: opts.mode,
    dailyKey,
    dailyAt,
    dailySummary,
    items,
    message,
  };
}

export function evaluateOperationalAlerts(params: {
  rules: AlertRulesConfig;
  scenes: Array<{ scene: SceneRecord; heartbeat: HeartbeatRecord | null }>;
  metricsMap: Map<string, SceneCockpitMetrics>;
  cooldowns: Record<string, string>;
  now?: Date;
  ignoreCooldown?: boolean;
}): EvaluatedAlert[] {
  const { rules, scenes, metricsMap, cooldowns, ignoreCooldown = false } = params;
  const now = params.now ?? new Date();
  const nowMs = now.getTime();
  const cooldownMs = Math.max(0, rules.cooldownMinutes) * 60_000;
  const alerts: EvaluatedAlert[] = [];

  const inCooldown = (dedupeKey: string): boolean => {
    if (ignoreCooldown || cooldownMs <= 0) return false;
    const lastIso = cooldowns[dedupeKey];
    if (!lastIso) return false;
    const lastMs = Date.parse(lastIso);
    return Number.isFinite(lastMs) && nowMs - lastMs < cooldownMs;
  };

  for (const { scene, heartbeat } of scenes) {
    const siteUrl = heartbeat?.siteUrl;
    const metrics = metricsMap.get(scene.id);

    if (rules.onInstanceFailed && heartbeat?.phase === "failed") {
      const dedupeKey = `alert:failed:${scene.id}`;
      if (!inCooldown(dedupeKey)) {
        alerts.push({
          dedupeKey,
          sceneId: scene.id,
          sceneName: scene.displayName,
          kind: "instance_failed",
          message: {
            event: "ops.instance_failed",
            category: "alert",
            severity: "critical",
            title: `运维告警 · ${scene.displayName} 实例异常`,
            summary: heartbeat.message ? `场景处于异常状态：${heartbeat.message}` : "检测到场景运行状态为异常，请前往驾驶舱查看日志。",
            sceneId: scene.id,
            sceneName: scene.displayName,
            siteUrl,
            timestamp: now.toISOString(),
          },
        });
      }
    }

    if (
      rules.failingSourcesThreshold > 0 &&
      metrics?.available &&
      metrics.failingSources >= rules.failingSourcesThreshold
    ) {
      const dedupeKey = `alert:sources:${scene.id}`;
      if (!inCooldown(dedupeKey)) {
        alerts.push({
          dedupeKey,
          sceneId: scene.id,
          sceneName: scene.displayName,
          kind: "failing_sources",
          message: {
            event: "ops.failing_sources",
            category: "alert",
            severity: "warning",
            title: `运维告警 · ${scene.displayName} 信源异常 (${metrics.failingSources})`,
            summary: `当前启用信源 ${metrics.enabledSources} 个，其中 ${metrics.failingSources} 个连续失败（阈值 ≥ ${rules.failingSourcesThreshold}）。`,
            sceneId: scene.id,
            sceneName: scene.displayName,
            siteUrl,
            timestamp: now.toISOString(),
          },
        });
      }
    }

    if (
      rules.dailyCostLimitUsd > 0 &&
      metrics?.available &&
      metrics.llmCost24h >= rules.dailyCostLimitUsd
    ) {
      const dedupeKey = `alert:cost:${scene.id}`;
      if (!inCooldown(dedupeKey)) {
        alerts.push({
          dedupeKey,
          sceneId: scene.id,
          sceneName: scene.displayName,
          kind: "cost_limit",
          message: {
            event: "ops.cost_limit",
            category: "alert",
            severity: "warning",
            title: `运维告警 · ${scene.displayName} 费用超限`,
            summary: `过去 24h 模型调用 ${metrics.llmCalls24h} 次，费用 ${metrics.llmCurrency} ${metrics.llmCost24h.toFixed(4)}（阈值 ${rules.dailyCostLimitUsd.toFixed(2)}）。`,
            sceneId: scene.id,
            sceneName: scene.displayName,
            siteUrl,
            timestamp: now.toISOString(),
          },
        });
      }
    }
  }

  return alerts;
}
