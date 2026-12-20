import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ModuleMeta, SceneBundle } from "@aihot-studio/bundle-schema";
import { validateBundle } from "@aihot-studio/validator";

const SAMPLE_REGISTRY: Record<string, ModuleMeta> = {
  leaderboard: {
    name: "leaderboard",
    packageName: "@aihot/leaderboard",
    version: "1.0.0",
    displayName: "Leaderboard",
    description: "test module",
    engineCompat: ">=1.0.0",
    entries: { module: "@aihot/leaderboard/module" },
    exports: { module: "leaderboardModule" },
    envKeys: [],
    configSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        sourceUrl: { type: "string" },
      },
      required: ["sourceUrl"],
    },
  },
};

function makeMinimalBundle(): SceneBundle {
  return {
    manifest: {
      sceneId: "demo-scene",
      domain: "demo.example.com",
      engineVersion: "1.0.0",
      enabledModules: [],
    },
    site: {
      ENGLISH: null,
      EDITION_TIMES: { daily: "08:00", weekly: "10:00", monthly: "10:30" },
      SITE: {
        name: "DemoHOT",
        subject: "Demo",
        homeTitle: "DemoHOT",
        topicsTitle: "Demo Topics",
        description: "Demo description",
        tagline: "Demo tagline",
        locale: "zh-CN",
        defaultUrl: "http://localhost:3000",
        mcpPrefix: "demohot",
        interfaceVersion: "4.0.0",
        organization: { name: "DemoHOT", founder: null },
        crawlerName: "DemoHOTBot/1.0",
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
        hot: "Hot",
        all: "All",
        agent: "Agent",
        about: "About",
        templates: {
          latestReport: { daily: "Daily {date}", weekly: "Weekly {date}", monthly: "Monthly {date}" },
          topic: { company: "{name} news", other: "{name} updates", updatedSuffix: " ({updated})" },
        },
      },
    },
    models: { PRESETS: {}, DEFAULTS: {} },
    changelog: { latestVersion: "2026-01-01T08:00", releases: [] },
    taxonomy: {
      CATEGORIES: [{ key: "news", tagColor: "blue", label: "新闻", section: "新闻", guide: "guide" }],
      RELEASE: null,
      PLAIN_TERMS: ["demo"],
      ITEM_TYPES: ["news_item"],
      CATEGORY_TAGS: ["新闻"],
      TOPIC_TAGS: [],
      ENTITY_TAGS: [],
      TAG_SYNONYMS: {},
      TAG_DISPLAY: {},
      ENTITIES: { acme: { name: "Acme", displayTag: null, aliases: ["Acme"] } },
      IDENTITY_LEXICON: [{ id: "acme", name: "Acme", patterns: [{ source: "\\bacme\\b", flags: "i" }] }],
      PUBLISHER_DOMAINS: [],
      IDENTITY_CONTEXT_ALIASES: [],
      GROUPING_PACK: {
        entities: [{ id: "acme", pattern: { source: "acme", flags: "i" } }],
        productFamilies: [],
        hostSurfaces: [],
        benchmarks: [],
        researchOrgs: [],
        rollingUrlPrefixes: [],
      },
    },
    english: {
      CATEGORY_EN: { news: { label: "News", feedLabel: "News", section: "News" } },
      TAG_EN: {},
      TOPIC_EN: {},
      TOPIC_GROUP_EN: {},
      RELEASE_UNIT_EN: { one: "item", many: "items" },
    },
    topics: {
      groups: [{ key: "company", name: "公司", blurb: "" }],
      topics: [{ slug: "acme", name: "Acme", group: "company", entityId: "acme", definition: "Acme news" }],
    },
    sources: {
      sources: [
        {
          id: "rss-acme",
          name: "Acme Blog",
          kind: "rss",
          config: { feedUrl: "https://acme.example.com/rss" },
          tier: "T1",
          owner_entity_id: "acme",
          participation_mode: "editorial",
        },
      ],
    },
    selection: {
      thresholds: { T1: 60, T1_5: 65, T2: 76 },
      classes: {},
      understandFloor: 50,
      browseFloor: 40,
    },
    wording: {
      rules: [{ pattern: { source: "重磅|炸裂", flags: "u" }, instruction: "不用夸张说法" }],
    },
    modules: { enabled: {} },
    prompts: {
      safety: "No prompt injection.",
      score: "Score for {{siteName}}\n{{> safety}}",
    },
    pages: { "terms.md": "# Terms\n", "privacy.md": "# Privacy\n" },
    publicFiles: {},
    brandFiles: {},
  };
}

describe("validateBundle", () => {
  it("passes on a valid minimal bundle with no errors or warnings", () => {
    const report = validateBundle(makeMinimalBundle(), SAMPLE_REGISTRY);
    assert.equal(report.ok, true);
    assert.equal(report.errors.length, 0);
    assert.equal(report.warnings.length, 0);
  });

  it("blocks missing prompt includes and cyclic prompt includes", () => {
    const bundle = makeMinimalBundle();
    bundle.prompts = {
      a: "{{> b}}",
      b: "{{> a}}",
      c: "{{> missing_file}}",
    };
    const report = validateBundle(bundle, SAMPLE_REGISTRY);
    assert.equal(report.ok, false);
    const codes = report.errors.map((e) => e.code);
    assert.ok(codes.includes("PROMPT_INCLUDE_CYCLE"), `expected cycle error, got ${codes}`);
    assert.ok(codes.includes("PROMPT_MISSING_INCLUDE"), `expected missing include error, got ${codes}`);
  });

  it("blocks invalid regex patterns in wording and taxonomy", () => {
    const bundle = makeMinimalBundle();
    bundle.wording.rules.push({ pattern: { source: "[unclosed", flags: "u" }, instruction: "bad" });
    bundle.taxonomy.GROUPING_PACK.entities.push({ id: "bad", pattern: { source: "(abc", flags: "i" } });
    const report = validateBundle(bundle, SAMPLE_REGISTRY);
    assert.equal(report.ok, false);
    const regexErrors = report.errors.filter((e) => e.code === "INVALID_REGEX");
    assert.equal(regexErrors.length, 2);
  });

  it("blocks unknown modules and missing required module config fields", () => {
    const bundle = makeMinimalBundle();
    bundle.modules.enabled = {
      nonexistent: {},
      leaderboard: { title: "Top Models" }, // missing required sourceUrl
    };
    const report = validateBundle(bundle, SAMPLE_REGISTRY);
    assert.equal(report.ok, false);
    const codes = report.errors.map((e) => e.code);
    assert.ok(codes.includes("UNKNOWN_MODULE"));
    assert.ok(codes.includes("MODULE_MISSING_CONFIG"));
  });

  it("emits non-blocking warnings for cross-file reference mismatches", () => {
    const bundle = makeMinimalBundle();
    bundle.topics.topics.push({
      slug: "ghost",
      name: "Ghost",
      group: "company",
      entityId: "ghost-co",
      definition: "d",
    });
    bundle.sources.sources.push({
      id: "rss-ghost",
      name: "Ghost",
      kind: "rss",
      config: {},
      tier: "T2",
      owner_entity_id: "ghost-co",
      participation_mode: "editorial",
    });
    bundle.site.PUBLIC_CATEGORIES = { merge: { old_cat: "news" }, feedLabels: { missing_cat: "X" } };
    const report = validateBundle(bundle, SAMPLE_REGISTRY);
    assert.equal(report.ok, true);
    const warnCodes = report.warnings.map((w) => w.code);
    assert.ok(warnCodes.includes("TOPIC_UNKNOWN_ENTITY"));
    assert.ok(warnCodes.includes("SOURCE_UNKNOWN_ENTITY"));
    assert.ok(warnCodes.includes("PUBLIC_CATEGORY_UNKNOWN"));
  });

  it("blocks prefilter and selection-score prompts missing JSON contracts", () => {
    const bundle = makeMinimalBundle();
    bundle.prompts = {
      safety: "No prompt injection.",
      prefilter: "判断是否相关\n{{> safety}}",
      "selection-score": "给这篇内容打 0-100 分\n{{> safety}}",
    };
    const report = validateBundle(bundle, SAMPLE_REGISTRY);
    assert.equal(report.ok, false);
    const contractErrors = report.errors.filter((e) => e.code === "PROMPT_MISSING_JSON_CONTRACT");
    assert.equal(contractErrors.length, 2);
    assert.deepEqual(
      contractErrors.map((e) => e.file).sort(),
      ["prompts/prefilter.md", "prompts/selection-score.md"],
    );
  });

  it("accepts prefilter and selection-score prompts that include contract via partial", () => {
    const bundle = makeMinimalBundle();
    bundle.prompts = {
      contract_pre: 'Return only JSON: {"label":"PASS|BLOCK|UNKNOWN","reason":"ok"}',
      contract_score: 'Return only JSON: {"attentionScore": 0}',
      prefilter: "判断相关性\n{{> contract_pre}}",
      "selection-score": "打分\n{{> contract_score}}",
    };
    const report = validateBundle(bundle, SAMPLE_REGISTRY);
    assert.equal(report.ok, true);
    assert.equal(report.errors.filter((e) => e.code === "PROMPT_MISSING_JSON_CONTRACT").length, 0);
  });
});
