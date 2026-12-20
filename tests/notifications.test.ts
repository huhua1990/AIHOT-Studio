import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  buildChannelRequest,
  buildDigestQuerySql,
  collectSceneDigest,
  evaluateOperationalAlerts,
  maskChannelTarget,
  type NotificationMessage,
} from "../apps/control-api/src/notifications.ts";
import { createControlServer } from "../apps/control-api/src/server.ts";
import type { SceneCockpitMetrics } from "../apps/control-api/src/cockpit.ts";
import type { AlertRulesConfig, SceneRecord } from "../apps/control-api/src/store/types.ts";

const sampleMessage: NotificationMessage = {
  event: "scene.digest.digest",
  category: "digest",
  severity: "info",
  title: "AI 行业动态 · 日报 2026-12-20",
  summary: "今日精选 2 条重要动态。",
  sceneId: "ai",
  sceneName: "AI 行业动态",
  siteUrl: "http://127.0.0.1:3001",
  items: [
    { title: "模型 A <发布> & 开源", url: "https://example.com/a", score: 88, summary: "性能大幅提升" },
    { title: "新基准测试上线", url: "https://example.com/b", score: 79 },
  ],
  timestamp: "2026-12-20T09:00:00.000Z",
};

test("buildChannelRequest formats all 5 platforms with signatures", () => {
  const nowMs = 1_700_000_000_000;

  // Feishu card + sign
  const feishu = buildChannelRequest("feishu", "https://open.feishu.cn/open-apis/bot/v2/hook/abc", sampleMessage, {
    secret: "fs-secret",
    nowMs,
  });
  const feishuBody = JSON.parse(feishu.body) as Record<string, unknown>;
  assert.equal(feishuBody.msg_type, "interactive");
  const expectedTsSec = String(Math.floor(nowMs / 1000));
  assert.equal(feishuBody.timestamp, expectedTsSec);
  assert.equal(
    feishuBody.sign,
    createHmac("sha256", `${expectedTsSec}\nfs-secret`).update("").digest("base64"),
  );

  // DingTalk markdown + URL query sign
  const ding = buildChannelRequest("dingtalk", "https://oapi.dingtalk.com/robot/send?access_token=xyz", sampleMessage, {
    secret: "dt-secret",
    nowMs,
  });
  const expectedDtSign = encodeURIComponent(
    createHmac("sha256", "dt-secret").update(`${nowMs}\ndt-secret`).digest("base64"),
  );
  assert.ok(ding.url.includes(`timestamp=${nowMs}`));
  assert.ok(ding.url.includes(`sign=${expectedDtSign}`));
  const dingBody = JSON.parse(ding.body) as { msgtype: string; markdown: { title: string; text: string } };
  assert.equal(dingBody.msgtype, "markdown");
  assert.equal(dingBody.markdown.title, sampleMessage.title);
  assert.ok(dingBody.markdown.text.includes("88分"));

  // WeCom markdown
  const wecom = buildChannelRequest("wecom", "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=123", sampleMessage);
  const wecomBody = JSON.parse(wecom.body) as { msgtype: string; markdown: { content: string } };
  assert.equal(wecomBody.msgtype, "markdown");
  assert.ok(wecomBody.markdown.content.includes("[打开站点](http://127.0.0.1:3001)"));

  // Telegram HTML escaping
  const tg = buildChannelRequest("telegram", "123:TOKEN", sampleMessage, { chatId: "-100999" });
  assert.equal(tg.url, "https://api.telegram.org/bot123:TOKEN/sendMessage");
  const tgBody = JSON.parse(tg.body) as { chat_id: string; parse_mode: string; text: string };
  assert.equal(tgBody.chat_id, "-100999");
  assert.equal(tgBody.parse_mode, "HTML");
  assert.ok(tgBody.text.includes("模型 A &lt;发布&gt; &amp; 开源"));

  // Generic Webhook + HMAC-SHA256 header
  const wh = buildChannelRequest("webhook", "https://hooks.example.com/aihot", sampleMessage, { secret: "wh-secret" });
  assert.equal(
    wh.headers["X-AIHOT-Signature-256"],
    `sha256=${createHmac("sha256", "wh-secret").update(wh.body).digest("hex")}`,
  );
  const whBody = JSON.parse(wh.body) as { items: unknown[]; event: string };
  assert.equal(whBody.event, "scene.digest.digest");
  assert.equal(whBody.items.length, 2);
});

test("maskChannelTarget hides webhook secrets and telegram tokens", () => {
  const maskedUrl = maskChannelTarget("feishu", "https://open.feishu.cn/open-apis/bot/v2/hook/1234567890abcdef");
  assert.ok(maskedUrl.startsWith("https://open.feishu.cn/open-apis/bot/v2/hook/"));
  assert.ok(!maskedUrl.includes("1234567890abcdef"));
  assert.ok(maskedUrl.includes("••••"));

  const maskedTg = maskChannelTarget("telegram", "123456:ABC-DEF-GHI");
  assert.ok(!maskedTg.includes("ABC-DEF"));
  assert.ok(maskedTg.includes("••••"));
});

test("evaluateOperationalAlerts covers 3 rules and cooldown suppression", () => {
  const now = new Date("2026-12-20T12:00:00.000Z");
  const rules: AlertRulesConfig = {
    enabled: true,
    channelIds: ["ch_1"],
    cooldownMinutes: 30,
    onInstanceFailed: true,
    failingSourcesThreshold: 2,
    dailyCostLimitUsd: 1.5,
    updatedAt: now.toISOString(),
  };
  const scene: SceneRecord = {
    id: "ai",
    displayName: "AI 动态",
    subject: "AI",
    domain: "ai.example.com",
    engineVersion: "1.0.0",
    sidecarToken: "sc_test",
    activeReleaseId: "rel_1",
    latestVersion: 1,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
  const metrics: SceneCockpitMetrics = {
    sceneId: "ai",
    available: true,
    articlesTotal: 100,
    articles24h: 20,
    selectedTotal: 15,
    selected24h: 4,
    storiesTotal: 10,
    enabledSources: 8,
    failingSources: 3,
    latestDailyKey: "2026-12-20",
    latestDailyAt: now.toISOString(),
    llmCalls24h: 120,
    llmCost24h: 2.34,
    llmCurrency: "USD",
  };
  const metricsMap = new Map([["ai", metrics]]);
  const heartbeat = {
    sceneId: "ai",
    appliedReleaseId: "rel_1",
    appliedVersion: 1,
    appliedManifestHash: "abc",
    phase: "failed" as const,
    message: "process exited",
    lastSeenAt: now.toISOString(),
  };

  const first = evaluateOperationalAlerts({
    rules,
    scenes: [{ scene, heartbeat }],
    metricsMap,
    cooldowns: {},
    now,
  });
  assert.equal(first.length, 3);
  assert.deepEqual(
    first.map((a) => a.kind),
    ["instance_failed", "failing_sources", "cost_limit"],
  );

  // Within cooldown window: suppress instance_failed only
  const cooled = evaluateOperationalAlerts({
    rules,
    scenes: [{ scene, heartbeat }],
    metricsMap,
    cooldowns: {
      "alert:failed:ai": "2026-12-20T11:45:00.000Z",
      "alert:sources:ai": "2026-12-20T11:00:00.000Z",
    },
    now,
  });
  assert.deepEqual(
    cooled.map((a) => a.kind),
    ["failing_sources", "cost_limit"],
  );
});

test("collectSceneDigest parses SQL JSON output and handles analyses join", async () => {
  const sql = buildDigestQuerySql(5);
  assert.ok(sql.includes("FROM selected_state s"));
  assert.ok(sql.includes("LEFT JOIN LATERAL"));
  assert.ok(sql.includes("FROM analyses"));
  assert.ok(sql.includes("LIMIT 5"));

  const digest = await collectSceneDigest(
    { id: "ai", displayName: "AI 行业动态", domain: "ai.example.com" },
    "postgres://aihot:aihot@127.0.0.1:5432/aihot_ai",
    "aihot-dev-db",
    { mode: "digest", maxItems: 5, siteUrl: "http://127.0.0.1:3001" },
    async () =>
      JSON.stringify({
        dailyKey: "2026-12-20",
        dailyAt: "2026-12-20 08:00:00+00",
        dailyContent: {
          lead: {
            title: "今日头条",
            leadParagraph: "Andon Labs 推出新版 Vending-Bench 3。",
          },
          highlights: ["tdfglr8pfbn59bcz2izn5k913", "s9fzavx5j9phee8bbu9qm6mm8"],
          picks: [
            { title: "Mistral 发布开放权重模型", sourceUrl: "https://example.com/m", score: 70, summary: "双模型发布" },
          ],
        },
        items: [
          { title: "开源模型 X 发布", url: "https://example.com/x", score: "86.5", category: "ai-models", summary: "开源发布" },
        ],
      }),
  );
  assert.equal(digest.dailyKey, "2026-12-20");
  assert.equal(digest.items.length, 1);
  assert.equal(digest.items[0].score, 86.5);
  assert.ok(digest.message.title.includes("2026-12-20"));
  assert.equal(digest.message.summary, "Andon Labs 推出新版 Vending-Bench 3。");

  const dailyOnly = await collectSceneDigest(
    { id: "ai", displayName: "AI 行业动态", domain: "ai.example.com" },
    "postgres://aihot:aihot@127.0.0.1:5432/aihot_ai",
    "aihot-dev-db",
    { mode: "daily", maxItems: 5 },
    async () =>
      JSON.stringify({
        dailyKey: "2026-12-20",
        dailyContent: {
          highlights: ["tdfglr8pfbn59bcz2izn5k913", "s9fzavx5j9phee8bbu9qm6mm8"],
          picks: [
            { title: "Mistral 发布开放权重模型", sourceUrl: "https://example.com/m", score: 70, summary: "双模型发布" },
          ],
        },
        items: [],
      }),
  );
  assert.ok(!dailyOnly.message.summary.includes("tdfglr8pfbn59bcz2izn5k913"));
  assert.ok(dailyOnly.message.summary.includes("Mistral 发布开放权重模型"));
  assert.equal(dailyOnly.items.length, 1);
  assert.equal(dailyOnly.items[0].url, "https://example.com/m");
});

test("Control API supports channel CRUD, masking, test delivery, alerts, and scene delivery config", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "aihot-studio-notify-"));
  const captured: Array<{ url: string; body: string }> = [];
  const mockFetch: typeof fetch = async (input, init) => {
    captured.push({ url: String(input), body: String(init?.body ?? "") });
    return new Response(JSON.stringify({ code: 0, msg: "ok" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  const { app } = await createControlServer({
    dataDir: tmpDir,
    registryDir: path.resolve("registry/modules"),
    disableScheduler: true,
    notificationFetch: mockFetch,
  });

  try {
    // 1. Create a scene
    const sceneRes = await app.inject({
      method: "POST",
      url: "/api/studio/v1/scenes",
      payload: { mode: "template", sceneId: "demo-news", domain: "demo.example.com", name: "测试早报" },
    });
    assert.equal(sceneRes.statusCode, 201);

    // 2. Create a Feishu channel
    const chRes = await app.inject({
      method: "POST",
      url: "/api/studio/v1/channels",
      payload: {
        name: "测试飞书群",
        kind: "feishu",
        target: "https://open.feishu.cn/open-apis/bot/v2/hook/secret-token-123456",
        secret: "my-sign-secret",
      },
    });
    assert.equal(chRes.statusCode, 201);
    const ch = (chRes.json() as { channel: { id: string; maskedTarget: string; hasSecret: boolean } }).channel;
    assert.equal(ch.hasSecret, true);
    assert.ok(!JSON.stringify(chRes.json()).includes("secret-token-123456"));
    assert.ok(!JSON.stringify(chRes.json()).includes("my-sign-secret"));

    // 3. Test channel delivery
    const testRes = await app.inject({ method: "POST", url: `/api/studio/v1/channels/${ch.id}/test` });
    assert.equal(testRes.statusCode, 200);
    assert.equal((testRes.json() as { ok: boolean }).ok, true);
    assert.equal(captured.length, 1);

    // 4. Save alert rules & trigger manual check
    const ruleRes = await app.inject({
      method: "PUT",
      url: "/api/studio/v1/alerts/rules",
      payload: { enabled: true, channelIds: [ch.id], cooldownMinutes: 15, onInstanceFailed: true },
    });
    assert.equal(ruleRes.statusCode, 200);
    const checkRes = await app.inject({
      method: "POST",
      url: "/api/studio/v1/alerts/check",
      payload: { ignoreCooldown: true },
    });
    assert.equal(checkRes.statusCode, 200);
    assert.equal((checkRes.json() as { checkedScenes: number }).checkedScenes, 1);

    // 5. Save scene delivery config
    const delRes = await app.inject({
      method: "PUT",
      url: "/api/studio/v1/scenes/demo-news/delivery",
      payload: { enabled: true, channelIds: [ch.id], mode: "stories", maxItems: 6, scheduleEnabled: true, scheduleTime: "08:30" },
    });
    assert.equal(delRes.statusCode, 200);
    const savedCfg = (delRes.json() as { config: { mode: string; maxItems: number; scheduleTime: string } }).config;
    assert.equal(savedCfg.mode, "stories");
    assert.equal(savedCfg.maxItems, 6);
    assert.equal(savedCfg.scheduleTime, "08:30");

    // 6. Verify delivery log recorded test message
    const logsRes = await app.inject({ method: "GET", url: "/api/studio/v1/delivery/logs" });
    assert.equal(logsRes.statusCode, 200);
    const logs = (logsRes.json() as { logs: Array<{ category: string; status: string }> }).logs;
    assert.ok(logs.length >= 1);
    assert.equal(logs[0].category, "test");
    assert.equal(logs[0].status, "ok");

    // 7. Delete channel
    const delCh = await app.inject({ method: "DELETE", url: `/api/studio/v1/channels/${ch.id}` });
    assert.equal(delCh.statusCode, 200);
  } finally {
    await app.close();
    await rm(tmpDir, { recursive: true, force: true });
  }
});
