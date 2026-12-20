import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { loadModuleRegistry } from "@aihot-studio/bundle-schema";
import { compileBundle } from "@aihot-studio/compiler";
import { validateBundle } from "@aihot-studio/validator";
import { createBundleFromBlueprint, listBlueprints } from "../apps/control-api/src/blueprints.ts";
import { createControlServer } from "../apps/control-api/src/server.ts";
import { createDefaultBundle } from "../apps/control-api/src/template.ts";

describe("industry blueprints", () => {
  it("validates and compiles all 14 built-in blueprints cleanly", async () => {
    const registry = await loadModuleRegistry(path.resolve("registry/modules"));
    const blueprints = listBlueprints();
    assert.equal(blueprints.length, 14);
    const sectors = new Set(blueprints.map((b) => b.sector));
    assert.deepEqual([...sectors].sort(), ["business", "culture", "industry", "tech"]);

    const defaultBundle = createDefaultBundle({
      sceneId: "default-demo",
      domain: "default.example.com",
      name: "默认站点",
      subject: "科技",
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

    const defaultValidation = validateBundle(defaultBundle, registry);
    assert.equal(defaultValidation.ok, true, `Default bundle failed validation: ${JSON.stringify(defaultValidation.errors)}`);
    assert.equal(defaultValidation.errors.length, 0);
    assert.deepEqual(defaultBundle.taxonomy.ITEM_TYPES, expectedItemTypes);

    for (const bp of blueprints) {
      const bundle = createBundleFromBlueprint(bp.id, {
        sceneId: bp.defaultSceneId,
        domain: `${bp.defaultSceneId}.example.com`,
      });
      const validation = validateBundle(bundle, registry);
      assert.equal(validation.ok, true, `Blueprint ${bp.id} failed validation: ${JSON.stringify(validation.errors)}`);
      assert.equal(validation.errors.length, 0);
      assert.deepEqual(bundle.taxonomy.ITEM_TYPES, expectedItemTypes);
      for (const src of bundle.sources.sources) {
        if (src.kind === "rss") {
          const feedUrl = String(src.config?.feedUrl ?? "");
          assert.match(feedUrl, /^https:\/\/.+/);
          assert.doesNotMatch(feedUrl, /example\.com/i, `Blueprint ${bp.id} source ${src.id} uses placeholder URL: ${feedUrl}`);
        }
      }

      const outDir = await mkdtemp(path.join(os.tmpdir(), `aihot-bp-${bp.id}-`));
      try {
        const meta = await compileBundle(bundle, outDir, { registry });
        assert.ok(meta.manifestHash.startsWith("sha256:"));
        assert.ok(bundle.sources.sources.length >= 4);
      } finally {
        await rm(outDir, { recursive: true, force: true });
      }
    }
  });

  it("supports blueprint listing, creation, export, and import round-trip via control-api", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "aihot-studio-bp-api-"));
    const registryDir = path.resolve("registry/modules");
    const { app } = await createControlServer({ dataDir: tmp, registryDir });
    try {
      const listRes = await app.inject({ method: "GET", url: "/api/studio/v1/blueprints" });
      assert.equal(listRes.statusCode, 200);
      assert.equal(listRes.json().blueprints.length, 14);

      const createRes = await app.inject({
        method: "POST",
        url: "/api/studio/v1/scenes",
        payload: {
          mode: "blueprint",
          blueprintId: "law-compliance",
          sceneId: "law-demo",
          domain: "law.example.com",
        },
      });
      assert.equal(createRes.statusCode, 201);
      assert.equal(createRes.json().validation.ok, true);
      assert.equal(createRes.json().scene.displayName, "律界热点");

      const exportRes = await app.inject({ method: "GET", url: "/api/studio/v1/scenes/law-demo/export" });
      assert.equal(exportRes.statusCode, 200);
      const exported = exportRes.json();

      const importRes = await app.inject({
        method: "POST",
        url: "/api/studio/v1/scenes",
        payload: {
          mode: "import",
          sceneId: "law-copy",
          domain: "law-copy.example.com",
          name: "律界副本",
          bundle: exported,
        },
      });
      assert.equal(importRes.statusCode, 201);
      assert.equal(importRes.json().validation.ok, true);
      assert.equal(importRes.json().scene.displayName, "律界副本");
      assert.equal(importRes.json().scene.domain, "law-copy.example.com");
    } finally {
      await app.close();
      await rm(tmp, { recursive: true, force: true });
    }
  });
});
