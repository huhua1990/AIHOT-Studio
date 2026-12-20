import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { loadModuleRegistry } from "@aihot-studio/bundle-schema";
import { compileBundle } from "@aihot-studio/compiler";
import {
  createHostAdapter,
  evaluateSelectionThresholds,
  generateSceneBundleWithAi,
  parseGoldJsonl,
  runCompatibilityAudit,
  shellQuote,
  type HostConfig,
} from "@aihot-studio/orchestrator";
import { validateBundle } from "@aihot-studio/validator";
import { createControlServer } from "../apps/control-api/src/server.ts";

const REGISTRY_DIR = path.resolve(import.meta.dirname, "..", "registry", "modules");

describe("Phase 4 orchestrator", () => {
  it("shell-quotes arguments safely and builds local & SSH commands", async () => {
    assert.equal(shellQuote("a'b; rm -rf /"), "'a'\\''b; rm -rf /'");

    const calls: Array<{ file: string; args: string[] }> = [];
    const runner = async (file: string, args: string[]) => {
      calls.push({ file, args });
      return { stdout: "ok", stderr: "" };
    };

    const localCfg: HostConfig = {
      id: "local",
      label: "Local",
      kind: "local",
      scenesRoot: "/srv/scenes",
      createdAt: "2026-01-01T00:00:00Z",
    };
    const localAdapter = createHostAdapter(localCfg, runner);
    await localAdapter.runCompose("/srv/scenes/ai/docker-compose.yml", ["ps"]);
    assert.equal(calls[0].file, "docker");
    assert.deepEqual(calls[0].args, ["compose", "-f", "/srv/scenes/ai/docker-compose.yml", "ps"]);

    const sshCfg: HostConfig = {
      id: "hk-1",
      label: "HK",
      kind: "ssh",
      sshHost: "10.0.0.9",
      sshUser: "ops",
      sshPort: 2222,
      scenesRoot: "/srv/scenes",
      createdAt: "2026-01-01T00:00:00Z",
    };
    const sshAdapter = createHostAdapter(sshCfg, runner);
    await sshAdapter.reloadCaddy("caddy-edge");
    assert.equal(calls[1].file, "ssh");
    assert.ok(calls[1].args.includes("ops@10.0.0.9"));
    assert.ok(calls[1].args.includes("2222"));
    assert.match(calls[1].args.at(-1) ?? "", /^'docker' 'exec' 'caddy-edge'/);
  });

  it("generates valid compilable bundles via heuristic fallback and OpenAI-compatible LLM", async () => {
    const registry = await loadModuleRegistry(REGISTRY_DIR);
    const tmp = await mkdtemp(path.join(os.tmpdir(), "aihot-studio-ai-"));
    try {
      // 1. Offline heuristic mode
      const heur = await generateSceneBundleWithAi({
        sceneId: "law",
        domain: "law.example.com",
        industryPrompt: "打造法律合规热点站，追踪新法规与重大处罚，过滤营销软文。",
        llm: null,
      });
      const expectedItemTypes = [
        "model_release",
        "product_launch",
        "tool_or_prompt",
        "research_paper",
        "industry_event",
        "opinion_analysis",
        "tutorial_explainer",
      ];
      assert.equal(heur.mode, "heuristic");
      assert.ok(heur.bundle.prompts.prefilter.includes("PASS"));
      assert.ok(heur.bundle.prompts["selection-score"].includes("attentionScore"));
      assert.deepEqual(heur.bundle.taxonomy.ITEM_TYPES, expectedItemTypes);
      assert.equal(validateBundle(heur.bundle, registry).ok, true);
      const meta = await compileBundle(heur.bundle, path.join(tmp, "heur"), { registry });
      assert.ok(meta.manifestHash.startsWith("sha256:"));

      // 2. Mock OpenAI-compatible LLM mode
      const mockFetch: typeof fetch = async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    name: "法脉HOT",
                    subject: "法律",
                    tagline: "每日合规与司法要点",
                    categories: [
                      { key: "regulation", tagColor: "orange", label: "法规", section: "新规与监管", guide: "正式发布法规" },
                    ],
                    prefilterPrompt: "判断是否与法律合规相关",
                    selectionScorePrompt: "按法律影响面打分 {{siteName}}",
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );

      const llmRes = await generateSceneBundleWithAi({
        sceneId: "law-llm",
        domain: "law2.example.com",
        industryPrompt: "法律合规",
        llm: { baseUrl: "http://mock.local/v1", apiKey: "k", model: "mock-model", fetchImpl: mockFetch },
      });
      assert.equal(llmRes.mode, "llm");
      assert.equal(llmRes.bundle.site.SITE.name, "法脉HOT");
      assert.equal(llmRes.bundle.taxonomy.CATEGORIES[0].key, "regulation");
      assert.ok(llmRes.bundle.prompts.prefilter.includes("{{> safety}}"));
      assert.ok(llmRes.bundle.prompts.prefilter.includes("PASS"));
      assert.ok(llmRes.bundle.prompts["selection-score"].includes("{{> safety}}"));
      assert.ok(llmRes.bundle.prompts["selection-score"].includes("attentionScore"));
      assert.equal(validateBundle(llmRes.bundle, registry).ok, true);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it("evaluates SelectBench gold JSONL and recommends optimal thresholds", () => {
    const jsonl = [
      JSON.stringify({ id: "a", title: "Hit 1", tier: "T2", expectedSelected: true, score1: 72, score2: 72 }), // avg 72
      JSON.stringify({ id: "b", title: "Hit 2", tier: "T2", expectedSelected: true, score1: 80, score2: 76 }), // avg 78
      JSON.stringify({ id: "c", title: "Noise", tier: "T2", expectedSelected: false, score1: 40, score2: 42 }), // avg 41
    ].join("\n");
    const samples = parseGoldJsonl(jsonl);
    const report = evaluateSelectionThresholds(samples, {
      thresholds: { T1: 60, T1_5: 65, T2: 76 },
      classes: {},
      understandFloor: 50,
      browseFloor: 40,
    });
    assert.equal(report.overall.tp, 1);
    assert.equal(report.overall.fn, 1);
    assert.equal(report.overall.tn, 1);
    assert.equal(report.misclassified.length, 1);
    assert.equal(report.misclassified[0].id, "a");
    assert.ok(report.recommendedThresholds.T2 <= 72 && report.recommendedThresholds.T2 >= 42);
  });

  it("runs compatibility dry-run audit and exposes Phase 4 control-api routes", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "aihot-studio-p4-api-"));
    const { app } = await createControlServer({ dataDir: path.join(tmp, "data"), registryDir: REGISTRY_DIR });
    await app.listen({ host: "127.0.0.1", port: 0 });
    const addr = app.server.address();
    assert.ok(addr && typeof addr === "object");
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      // 1. Create scene via AI mode (heuristic fallback without LLM_API_KEY)
      const aiRes = await fetch(`${baseUrl}/api/studio/v1/scenes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "ai",
          sceneId: "finance",
          domain: "fin.example.com",
          industryPrompt: "打造金融市场热点站，追踪央行政策与财报。",
        }),
      });
      assert.equal(aiRes.status, 201);
      const aiBody = (await aiRes.json()) as { generation: { mode: string }; validation: { ok: boolean } };
      assert.equal(aiBody.generation.mode, "heuristic");
      assert.equal(aiBody.validation.ok, true);

      // 2. SelectBench endpoint
      const evalRes = await fetch(`${baseUrl}/api/studio/v1/scenes/finance/eval-selection`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          goldJsonl: JSON.stringify({ id: "x", title: "央行降息", tier: "T1", expectedSelected: true, score1: 80, score2: 82 }),
        }),
      });
      assert.equal(evalRes.status, 200);
      const evalBody = (await evalRes.json()) as { report: { overall: { accuracy: number } } };
      assert.equal(evalBody.report.overall.accuracy, 1);

      // 3. Compatibility audit endpoint
      const auditRes = await fetch(`${baseUrl}/api/studio/v1/audit/compatibility`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetEngineVersion: "2.0.0" }),
      });
      assert.equal(auditRes.status, 200);
      const auditBody = (await auditRes.json()) as { report: { total: number; passed: number; failed: number } };
      assert.equal(auditBody.report.total, 1);
      assert.equal(auditBody.report.passed, 1);
      assert.equal(auditBody.report.failed, 0);

      // 4. Multi-host CRUD
      const hList1 = await (await fetch(`${baseUrl}/api/studio/v1/hosts`)).json() as { hosts: HostConfig[] };
      assert.equal(hList1.hosts[0].id, "local");

      const hCreate = await fetch(`${baseUrl}/api/studio/v1/hosts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: "node-02", label: "Node 02", kind: "ssh", sshHost: "10.0.0.2", sshUser: "deploy" }),
      });
      assert.equal(hCreate.status, 201);

      const hDelLocal = await fetch(`${baseUrl}/api/studio/v1/hosts/local`, { method: "DELETE" });
      assert.equal(hDelLocal.status, 400);

      const hDel2 = await fetch(`${baseUrl}/api/studio/v1/hosts/node-02`, { method: "DELETE" });
      assert.equal(hDel2.status, 200);

      // Direct unit check of runCompatibilityAudit with empty list
      const registry = await loadModuleRegistry(REGISTRY_DIR);
      const emptyAudit = await runCompatibilityAudit([], "2.0.0", registry);
      assert.equal(emptyAudit.total, 0);
    } finally {
      await app.close();
      await rm(tmp, { recursive: true, force: true });
    }
  });
});
