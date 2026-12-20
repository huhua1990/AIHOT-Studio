import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { SourceDef } from "@aihot-studio/bundle-schema";
import { comparePromptVariants } from "../apps/control-api/src/prompt-playground.ts";
import { createControlServer } from "../apps/control-api/src/server.ts";
import { discoverSourcesForScene } from "../apps/control-api/src/source-discovery.ts";

const SAMPLE_RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>Sample</title>
<item><title>AI 行业重磅更新</title><link>https://example.com/1</link></item>
<item><title>开源工具新版本发布</title><link>https://example.com/2</link></item>
</channel></rss>`;

test("comparePromptVariants computes token delta and outputs for A/B prompts", async () => {
  const res = await comparePromptVariants({
    promptName: "selection-score",
    prompts: {
      "shared-rule": "请严格评估新闻一手程度。",
      "selection-score": "基准指令：{{> shared-rule}}",
    },
    baselineContent: "基准指令：{{> shared-rule}}",
    candidateContent: "候选指令：请从权威性、时效性、技术突破三个维度逐条打分，并给出中文理由。{{> shared-rule}}",
    siteName: "AI 日报",
    subject: "AI",
    thresholds: { T1: 60, T1_5: 65, T2: 75 },
    sampleTitle: "官方正式发布新一代开源模型",
    sampleBody: "今日官方开源新模型，附带技术报告。",
    sampleTier: "T1",
  });

  assert.equal(res.baseline.mode, "preview");
  assert.equal(res.candidate.mode, "preview");
  assert.ok(res.delta.tokensDelta > 0);
  assert.equal(res.delta.scoreDelta, 0);
  assert.equal(res.delta.decisionChanged, false);
});

test("discoverSourcesForScene filters duplicates, ranks by topic, probes health, and supports LLM mode", async () => {
  const existing: SourceDef[] = [
    {
      id: "rss-openai-news",
      name: "OpenAI News",
      kind: "rss",
      config: { feedUrl: "https://openai.com/news/rss.xml" },
      tier: "T1",
      owner_entity_id: null,
      participation_mode: "editorial",
      interval_minutes: 30,
      tags: ["ai"],
      site_fulltext: false,
      syndicate_fulltext: false,
      enabled: true,
    },
  ];

  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes("chat/completions")) {
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  sources: [
                    {
                      name: "Custom AI Feed",
                      url: "https://custom-ai.example.com/rss.xml",
                      tier: "T1",
                      tags: ["ai"],
                      reason: "大模型推荐的权威源",
                    },
                  ],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (url.includes("the-decoder.com")) {
      return new Response("Not Found", { status: 404 });
    }
    return new Response(SAMPLE_RSS, { status: 200, headers: { "Content-Type": "application/xml" } });
  };

  // Catalog mode deduplicates OpenAI News and sorts healthy before failed
  const catalogReport = await discoverSourcesForScene({
    topic: "AI 大模型",
    existingSources: existing,
    probeHealth: true,
    limit: 5,
    fetchImpl: mockFetch,
  });
  assert.equal(catalogReport.mode, "catalog");
  assert.ok(catalogReport.candidates.length === 5);
  assert.ok(!catalogReport.candidates.some((c) => c.source.id === "rss-openai-news"));
  assert.equal(catalogReport.candidates[0].health?.status, "healthy");

  // LLM mode includes AI-recommended feed at the top
  const llmReport = await discoverSourcesForScene({
    topic: "AI 大模型",
    existingSources: existing,
    probeHealth: true,
    limit: 4,
    llm: { apiKey: "sk-test", baseUrl: "https://llm.example.com/v1", model: "gpt-test" },
    fetchImpl: mockFetch,
  });
  assert.equal(llmReport.mode, "llm");
  assert.ok(llmReport.candidates.some((c) => c.origin === "llm" && c.source.name === "Custom AI Feed"));
});

test("Control API supports /prompts/compare, /sources/discover, and patrol auto-quarantine", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "aihot-studio-copilot-"));
  const mockSourceFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes("dead.example.com")) {
      return new Response("Not Found", { status: 404 });
    }
    return new Response(SAMPLE_RSS, { status: 200, headers: { "Content-Type": "application/xml" } });
  };

  const { app, store } = await createControlServer({
    dataDir: tmpDir,
    registryDir: path.resolve("registry/modules"),
    disableScheduler: true,
    sourceFetch: mockSourceFetch,
  });

  try {
    // 1. Create scene with 1 healthy + 1 dead source
    const createRes = await app.inject({
      method: "POST",
      url: "/api/studio/v1/scenes",
      payload: { mode: "template", sceneId: "copilot-demo", domain: "copilot.example.com", name: "副驾驶测试站", subject: "AI" },
    });
    assert.equal(createRes.statusCode, 201);

    const draft = await store.getDraft("copilot-demo");
    assert.ok(draft);
    await store.saveDraft({
      ...draft,
      revision: draft.revision + 1,
      bundle: {
        ...draft.bundle,
        sources: {
          ...draft.bundle.sources,
          sources: [
            {
              id: "src-alive",
              name: "Alive RSS",
              kind: "rss",
              config: { feedUrl: "https://alive.example.com/rss.xml" },
              tier: "T1",
              owner_entity_id: null,
              participation_mode: "editorial",
              interval_minutes: 60,
              tags: [],
              site_fulltext: false,
              syndicate_fulltext: false,
              enabled: true,
            },
            {
              id: "src-dead",
              name: "Dead RSS",
              kind: "rss",
              config: { feedUrl: "https://dead.example.com/rss.xml" },
              tier: "T2",
              owner_entity_id: null,
              participation_mode: "editorial",
              interval_minutes: 60,
              tags: [],
              site_fulltext: false,
              syndicate_fulltext: false,
              enabled: true,
            },
          ],
        },
      },
      updatedAt: new Date().toISOString(),
    });

    // 2. A/B prompt compare
    const promptNames = Object.keys(draft.bundle.prompts);
    const abRes = await app.inject({
      method: "POST",
      url: "/api/studio/v1/scenes/copilot-demo/prompts/compare",
      payload: {
        promptName: promptNames[0],
        baselineContent: "原版提示词",
        candidateContent: "新版提示词，增加了更加详细的评估维度与结构化输出要求。",
        sampleTitle: "官方发布新开源框架",
        sampleBody: "全面支持多场景部署。",
      },
    });
    assert.equal(abRes.statusCode, 200);
    const abJson = abRes.json() as { comparison: { delta: { tokensDelta: number } } };
    assert.ok(abJson.comparison.delta.tokensDelta > 0);

    // 3. AI source discovery
    const discRes = await app.inject({
      method: "POST",
      url: "/api/studio/v1/scenes/copilot-demo/sources/discover",
      payload: { topic: "AI", probeHealth: true, limit: 4 },
    });
    assert.equal(discRes.statusCode, 200);
    const discJson = discRes.json() as { report: { candidates: Array<{ health?: { status: string } }> } };
    assert.equal(discJson.report.candidates.length, 4);
    assert.equal(discJson.report.candidates[0].health?.status, "healthy");

    // 4. Configure auto-patrol with failThreshold = 2 and verify quarantine after 2nd failure
    const putPatrol = await app.inject({
      method: "PUT",
      url: "/api/studio/v1/scenes/copilot-demo/sources/patrol",
      payload: { enabled: true, intervalHours: 4, failThreshold: 2, autoQuarantine: true },
    });
    assert.equal(putPatrol.statusCode, 200);

    const run1 = await app.inject({
      method: "POST",
      url: "/api/studio/v1/scenes/copilot-demo/sources/patrol/run",
      payload: {},
    });
    assert.equal(run1.statusCode, 200);
    assert.deepEqual((run1.json() as { quarantinedIds: string[] }).quarantinedIds, []);

    const run2 = await app.inject({
      method: "POST",
      url: "/api/studio/v1/scenes/copilot-demo/sources/patrol/run",
      payload: {},
    });
    assert.equal(run2.statusCode, 200);
    assert.deepEqual((run2.json() as { quarantinedIds: string[] }).quarantinedIds, ["src-dead"]);

    // Confirm dead source is disabled in draft while alive source remains enabled
    const afterDraft = await store.getDraft("copilot-demo");
    const deadSrc = afterDraft?.bundle.sources.sources.find((s) => s.id === "src-dead");
    const aliveSrc = afterDraft?.bundle.sources.sources.find((s) => s.id === "src-alive");
    assert.equal(deadSrc?.enabled, false);
    assert.equal(aliveSrc?.enabled, true);
  } finally {
    await app.close();
    await rm(tmpDir, { recursive: true, force: true });
  }
});
