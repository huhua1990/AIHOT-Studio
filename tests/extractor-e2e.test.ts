import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import { loadBundleFromDir, loadModuleRegistry } from "@aihot-studio/bundle-schema";
import { compileBundle } from "@aihot-studio/compiler";
import { extractFromAihotRepo } from "@aihot-studio/extractor";
import { validateBundle } from "@aihot-studio/validator";

const AIHOT_REPO = "/Users/huhua/study/ai/AIHOT";
const REGISTRY_DIR = path.resolve(import.meta.dirname, "..", "registry", "modules");

describe("extractor e2e against AIHOT branches", { skip: !existsSync(path.join(AIHOT_REPO, ".git")) }, () => {
  it("extracts, validates, and deterministically compiles dev branch", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "aihot-studio-e2e-dev-"));
    try {
      const registry = await loadModuleRegistry(REGISTRY_DIR);
      const bundleDir = path.join(tmp, "bundle");
      const outA = path.join(tmp, "out-a");
      const outB = path.join(tmp, "out-b");

      await extractFromAihotRepo({
        repoPath: AIHOT_REPO,
        ref: "dev",
        sceneId: "ai",
        domain: "ai.example.com",
        engineVersion: "1.0.0",
        outDir: bundleDir,
      });

      const loaded = await loadBundleFromDir(bundleDir);
      assert.deepEqual(loaded.manifest.enabledModules, ["leaderboard", "reset-monitor"]);
      assert.ok(Object.keys(loaded.prompts).length >= 20);
      assert.ok(loaded.sources.sources.length > 0);

      const report = validateBundle(loaded, registry);
      assert.equal(report.ok, true, `validation errors: ${JSON.stringify(report.errors)}`);

      const metaA = await compileBundle(loaded, outA, { registry });
      const metaB = await compileBundle(loaded, outB, { registry });
      assert.equal(metaA.manifestHash, metaB.manifestHash);

      const compiledSite = await import(pathToFileURL(path.join(outA, "site/site.ts")).href);
      assert.equal(compiledSite.SITE.subject, "AI");
      assert.equal(typeof compiledSite.SEO_TITLES.latestReport, "function");
      assert.match(compiledSite.SEO_TITLES.latestReport("daily", "12月19日"), /12月19日/);

      const compiledTax = await import(pathToFileURL(path.join(outA, "industry/taxonomy.ts")).href);
      assert.ok(compiledTax.CATEGORIES.length > 0);
      assert.ok(compiledTax.IDENTITY_LEXICON.length > 0);
      assert.ok(compiledTax.GROUPING_PACK.entities.length > 0);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it("extracts, validates, and deterministically compiles nba branch", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "aihot-studio-e2e-nba-"));
    try {
      const bundleDir = path.join(tmp, "bundle");
      const outA = path.join(tmp, "out-a");

      await extractFromAihotRepo({
        repoPath: AIHOT_REPO,
        ref: "nba",
        sceneId: "nba",
        domain: "nba.example.com",
        engineVersion: "1.0.0",
        outDir: bundleDir,
      });

      const loaded = await loadBundleFromDir(bundleDir);
      assert.equal(loaded.site.SITE.subject, "NBA");
      assert.ok(Object.keys(loaded.prompts).length >= 20);

      // Validate without nba-specific modules registered (checks core bundle validity;
      // verify any errors are strictly UNKNOWN_MODULE for nba's branch-local modules).
      const report = validateBundle(loaded, {});
      const nonModuleErrors = report.errors.filter((e) => e.code !== "UNKNOWN_MODULE");
      assert.equal(nonModuleErrors.length, 0, `unexpected errors: ${JSON.stringify(nonModuleErrors)}`);

      // Build a temporary minimal registry stub to verify compilation works end-to-end.
      const stubRegistry = Object.fromEntries(
        loaded.manifest.enabledModules.map((name) => [
          name,
          {
            name,
            packageName: `@aihot/${name}`,
            version: "1.0.0",
            displayName: name,
            description: "stub",
            engineCompat: ">=1.0.0",
            entries: { module: `@aihot/${name}/module` },
            exports: { module: `${name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())}Module` },
            envKeys: [],
            configSchema: { type: "object" as const },
          },
        ]),
      );

      const meta = await compileBundle(loaded, outA, { registry: stubRegistry });
      assert.ok(meta.manifestHash.startsWith("sha256:"));

      const compiledSite = await import(pathToFileURL(path.join(outA, "site/site.ts")).href);
      assert.equal(compiledSite.SITE.subject, "NBA");
      assert.match(compiledSite.SEO_TITLES.latestReport("daily", "12月19日"), /NBA/);
      assert.match(compiledSite.SEO_TITLES.latestReport("daily", "12月19日"), /早报/);
      assert.match(compiledSite.SEO_TITLES.topic("湖人", "company", null), /战报/);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });
});
