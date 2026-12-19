import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { classifyFileLevel, computeReleaseDiff, type ReleaseSnapshotMeta } from "@aihot-studio/protocol";

function makeSnap(overrides: Partial<ReleaseSnapshotMeta> = {}): ReleaseSnapshotMeta {
  return {
    engineVersion: "1.0.0",
    domain: "ai.example.com",
    enabledModules: ["leaderboard"],
    files: {
      "site/site.ts": "h-site",
      "site/models.ts": "h-models",
      "industry/taxonomy.ts": "h-tax",
      "industry/sources.json": "h-src",
      "industry/prompts/selection-score.md": "h-prompt",
    },
    ...overrides,
  };
}

describe("protocol diff classification", () => {
  it("classifies individual file paths into L1 / L2 / L3", () => {
    assert.equal(classifyFileLevel("industry/sources.json"), "L1");
    assert.equal(classifyFileLevel("industry/prompts/selection-score.md"), "L2");
    assert.equal(classifyFileLevel("industry/selection.ts"), "L2");
    assert.equal(classifyFileLevel("industry/wording.ts"), "L2");
    assert.equal(classifyFileLevel("industry/topics.json"), "L2");
    assert.equal(classifyFileLevel("site/models.ts"), "L2");
    assert.equal(classifyFileLevel("site/public/robots.txt"), "L2");
    assert.equal(classifyFileLevel("site/site.ts"), "L3");
    assert.equal(classifyFileLevel("site/brand/logo.svg"), "L3");
    assert.equal(classifyFileLevel("site/modules/index.ts"), "L3");
    assert.equal(classifyFileLevel("industry/taxonomy.ts"), "L3");
    assert.equal(classifyFileLevel("unknown/new-file.ts"), "L3");
  });

  it("treats initial deploy (prev=null) as L3 with nameplates and migrate", () => {
    const diff = computeReleaseDiff(null, makeSnap());
    assert.equal(diff.level, "L3");
    assert.equal(diff.requiresNameplates, true);
    assert.equal(diff.requiresMigrate, true);
    assert.equal(diff.hasSourceChanges, true);
    assert.equal(diff.domainChanged, true);
  });

  it("returns none when snapshots are identical", () => {
    const prev = makeSnap();
    const diff = computeReleaseDiff(prev, makeSnap());
    assert.equal(diff.level, "none");
    assert.deepEqual(diff.changedFiles, []);
    assert.equal(diff.hasSourceChanges, false);
    assert.equal(diff.requiresMigrate, false);
    assert.equal(diff.requiresNameplates, false);
  });

  it("classifies sources-only change as L1", () => {
    const prev = makeSnap();
    const next = makeSnap({ files: { ...prev.files, "industry/sources.json": "h-src-2" } });
    const diff = computeReleaseDiff(prev, next);
    assert.equal(diff.level, "L1");
    assert.equal(diff.hasSourceChanges, true);
    assert.equal(diff.requiresMigrate, false);
    assert.equal(diff.requiresNameplates, false);
  });

  it("classifies prompt + source changes as L2 (highest wins)", () => {
    const prev = makeSnap();
    const next = makeSnap({
      files: {
        ...prev.files,
        "industry/sources.json": "h-src-2",
        "industry/prompts/selection-score.md": "h-prompt-2",
      },
    });
    const diff = computeReleaseDiff(prev, next);
    assert.equal(diff.level, "L2");
    assert.equal(diff.hasSourceChanges, true);
    assert.equal(diff.requiresNameplates, false);
  });

  it("triggers L3 + migrate when a module is added or engineVersion changes", () => {
    const prev = makeSnap();
    const addedMod = computeReleaseDiff(prev, makeSnap({ enabledModules: ["leaderboard", "reset-monitor"] }));
    assert.equal(addedMod.requiresMigrate, true);

    const engineBump = computeReleaseDiff(prev, makeSnap({ engineVersion: "1.1.0" }));
    assert.equal(engineBump.level, "L3");
    assert.equal(engineBump.requiresMigrate, true);

    const siteEdit = computeReleaseDiff(prev, makeSnap({ files: { ...prev.files, "site/site.ts": "h-site-2" } }));
    assert.equal(siteEdit.level, "L3");
    assert.equal(siteEdit.requiresNameplates, true);
  });
});
