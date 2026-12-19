import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import { loadModuleRegistry, type SceneBundle } from "@aihot-studio/bundle-schema";
import { compileBundle } from "@aihot-studio/compiler";

const REGISTRY_DIR = path.resolve(import.meta.dirname, "..", "registry", "modules");

function makeBundle(enabledModules: Record<string, Record<string, unknown>>): SceneBundle {
  return {
    manifest: {
      sceneId: "compiler-test",
      domain: "test.example.com",
      engineVersion: "1.0.0",
      enabledModules: Object.keys(enabledModules).sort(),
    },
    site: {
      ENGLISH: null,
      EDITION_TIMES: { daily: "08:00", weekly: "10:00", monthly: "10:30" },
      SITE: {
        name: "TestHOT",
        subject: "AI",
        homeTitle: "TestHOT — AI",
        topicsTitle: "AI Topics",
        description: "desc",
        tagline: "tag",
        locale: "zh-CN",
        defaultUrl: "http://localhost:3000",
        mcpPrefix: "testhot",
        interfaceVersion: "4.0.0",
        organization: { name: "TestHOT", founder: null },
        crawlerName: "TestHOTBot/1.0",
      },
      POLICY: {},
      NAV: { hidden: [] },
      ITEM_COPY: { reasonLabel: "推荐理由", showScore: true },
      ABOUT: {},
      AGENT: {},
      REPORTS: {},
      ALERTS: {},
      SOURCE_DEFAULTS: { siteFulltext: false },
      COMMUNITY_FEEDS: { dev: [], hn: [] },
      CARDS: {},
      ACCESS: { ratePerMinute: null, userAgent: null },
      DEPLOYMENT: {},
      FEED_COPY: { allLeavesOut: [] },
      PUBLIC_CATEGORIES: { merge: {}, feedLabels: {} },
      SEO_TITLES: {
        hot: "AI 热点榜",
        all: "最新 AI 动态",
        agent: "AI 资讯 API",
        about: "关于 TestHOT",
        templates: {
          latestReport: {
            daily: "AI 日报：{date}",
            weekly: "AI 周报：{date}",
            monthly: "AI 月报：{date}",
          },
          topic: {
            company: "{name} 最新消息",
            other: "{name} 最新动态",
            updatedSuffix: "（{updated}更新）",
          },
        },
      },
    },
    models: { PRESETS: {}, DEFAULTS: {} },
    changelog: { latestVersion: "2026-01-01T08:00", releases: [] },
    taxonomy: {
      CATEGORIES: [{ key: "ai-models", tagColor: "indigo", label: "模型", section: "模型", guide: "g" }],
      RELEASE: { category: "ai-models", tag: "模型发布", unit: "个新模型" },
      PLAIN_TERMS: ["ai"],
      ITEM_TYPES: ["model_release"],
      CATEGORY_TAGS: ["模型发布"],
      TOPIC_TAGS: ["Agent"],
      ENTITY_TAGS: ["OpenAI"],
      TAG_SYNONYMS: { 模型: "模型发布" },
      TAG_DISPLAY: {},
      ENTITIES: { openai: { name: "OpenAI", displayTag: "OpenAI", aliases: ["OpenAI"] } },
      IDENTITY_LEXICON: [{ id: "openai", name: "OpenAI", patterns: [{ source: "openai|chatgpt", flags: "i" }] }],
      PUBLISHER_DOMAINS: [{ entityId: "openai", domains: ["openai.com"] }],
      IDENTITY_CONTEXT_ALIASES: [{ entityId: "openai", pattern: { source: "@OpenAI\\b", flags: "i" } }],
      GROUPING_PACK: {
        entities: [{ id: "openai", pattern: { source: "openai\\/gpt", flags: "i" } }],
        productFamilies: ["gpt"],
        hostSurfaces: [{ source: "\\bcodex\\b", flags: "gi" }],
        benchmarks: [{ id: "swe-bench", pattern: { source: "\\bswe-bench\\b", flags: "i" } }],
        researchOrgs: ["gartner"],
        rollingUrlPrefixes: ["https://platform.openai.com/docs/changelog"],
      },
    },
    english: {
      CATEGORY_EN: { "ai-models": { label: "Models", feedLabel: "AI Models", section: "Models" } },
      TAG_EN: { 模型发布: "Model releases" },
      TOPIC_EN: {},
      TOPIC_GROUP_EN: {},
      RELEASE_UNIT_EN: { one: "new model", many: "new models" },
    },
    topics: { groups: [], topics: [] },
    sources: { sources: [] },
    selection: { thresholds: { T1: 60, T1_5: 65, T2: 76 }, classes: {}, understandFloor: 50, browseFloor: 40 },
    wording: {
      rules: [{ pattern: { source: "重磅|炸裂", flags: "u" }, instruction: "不用夸张词" }],
    },
    modules: { enabled: enabledModules },
    prompts: { prefilter: "Prefilter for {{siteName}}" },
    pages: { "terms.md": "# Terms\n" },
    publicFiles: { "robots.txt": Buffer.from("User-agent: *\n") },
    brandFiles: { "logo.svg": Buffer.from("<svg></svg>\n") },
  };
}

describe("compileBundle", () => {
  it("produces byte-deterministic output and identical manifestHash across runs", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "aihot-studio-compile-"));
    try {
      const registry = await loadModuleRegistry(REGISTRY_DIR);
      const bundle = makeBundle({});
      const outA = path.join(tmp, "a");
      const outB = path.join(tmp, "b");
      const metaA = await compileBundle(bundle, outA, { registry });
      const metaB = await compileBundle(bundle, outB, { registry });

      assert.equal(metaA.manifestHash, metaB.manifestHash);
      assert.deepEqual(metaA.files, metaB.files);

      // Verify empty modules emit empty arrays
      const modIdx = await readFile(path.join(outA, "site/modules/index.ts"), "utf8");
      assert.match(modIdx, /MODULES: readonly ModuleDeclaration\[\] = \[\];/);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it("wires enabled public modules and round-trips RegExp & SEO functions", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "aihot-studio-compile-mod-"));
    try {
      const registry = await loadModuleRegistry(REGISTRY_DIR);
      const bundle = makeBundle({
        leaderboard: { title: "AI 榜", sourceUrl: "https://example.com/lb" },
        "reset-monitor": { title: "重置监控" },
      });
      await compileBundle(bundle, tmp, { registry });

      const modIdx = await readFile(path.join(tmp, "site/modules/index.ts"), "utf8");
      const modSrv = await readFile(path.join(tmp, "site/modules/server.ts"), "utf8");
      const modWeb = await readFile(path.join(tmp, "site/modules/web.ts"), "utf8");
      const sitePkg = JSON.parse(await readFile(path.join(tmp, "site/package.json"), "utf8"));

      assert.match(modIdx, /@aihot\/leaderboard\/module/);
      assert.match(modIdx, /@aihot\/reset-monitor\/module/);
      assert.match(modSrv, /leaderboardServerModule/);
      assert.match(modWeb, /resetMonitorWebModule/);
      assert.equal(sitePkg.dependencies["@aihot/leaderboard"], "*");
      assert.equal(sitePkg.dependencies["@aihot/reset-monitor"], "*");

      // Dynamic import compiled TS modules directly in Node 24
      const siteMod = await import(pathToFileURL(path.join(tmp, "site/site.ts")).href);
      assert.equal(siteMod.withSubject("日报"), "AI 日报");
      assert.equal(siteMod.SEO_TITLES.latestReport("daily", "12月19日"), "AI 日报：12月19日");
      assert.equal(siteMod.SEO_TITLES.topic("OpenAI", "company", "12月19日"), "OpenAI 最新消息（12月19日更新）");
      assert.equal(siteMod.SEO_TITLES.topic("Agent", "field", null), "Agent 最新动态");

      const taxMod = await import(pathToFileURL(path.join(tmp, "industry/taxonomy.ts")).href);
      assert.ok(taxMod.GROUPING_PACK.entities[0].pattern instanceof RegExp);
      assert.equal(taxMod.GROUPING_PACK.entities[0].pattern.test("openai/gpt-5"), true);

      const wordingMod = await import(pathToFileURL(path.join(tmp, "industry/wording.ts")).href);
      assert.equal(wordingMod.READER_WORDING.length, 1);
      assert.equal(wordingMod.READER_WORDING[0][0].test("重磅消息"), true);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });
});
