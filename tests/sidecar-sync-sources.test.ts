import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SourceDef } from "@aihot-studio/bundle-schema";
import { buildSourceSyncSql, planSourceSync, type ExistingSourceRow } from "../apps/sidecar/src/sync-sources.ts";

function existing(overrides: Partial<ExistingSourceRow> & { id: string }): ExistingSourceRow {
  return {
    name: overrides.id,
    kind: "rss",
    config: { feedUrl: `https://example.com/${overrides.id}.xml` },
    tier: "T1",
    owner_entity_id: null,
    participation_mode: "editorial",
    interval_minutes: 60,
    tags: [],
    site_fulltext: false,
    syndicate_fulltext: false,
    enabled: true,
    ...overrides,
  };
}

function desired(overrides: Partial<SourceDef> & { id: string }): SourceDef {
  return {
    name: overrides.id,
    kind: "rss",
    config: { feedUrl: `https://example.com/${overrides.id}.xml` },
    tier: "T1",
    owner_entity_id: null,
    participation_mode: "editorial",
    interval_minutes: 60,
    tags: [],
    site_fulltext: false,
    syndicate_fulltext: false,
    ...overrides,
  };
}

describe("planSourceSync", () => {
  it("plans insert, update, pause, and unchanged idempotently", () => {
    const existingRows = [
      existing({ id: "keep-same", config: { b: 2, a: 1 } }),
      existing({ id: "to-update", name: "Old Name" }),
      existing({ id: "to-pause", enabled: true }),
      existing({ id: "already-paused", enabled: false }),
      existing({ id: "to-restore", enabled: false }),
    ];

    const desiredSources = [
      desired({ id: "keep-same", config: { a: 1, b: 2 } }),
      desired({ id: "to-update", name: "New's Name" }),
      desired({ id: "to-restore" }), // defaults enabled: true
      desired({ id: "brand-new" }),
    ];

    const plan = planSourceSync(desiredSources, existingRows);
    assert.deepEqual(plan.unchanged, ["keep-same"]);
    assert.deepEqual(plan.toInsert.map((s) => s.id), ["brand-new"]);
    assert.deepEqual(plan.toUpdate.map((s) => s.id), ["to-update", "to-restore"]);
    assert.deepEqual(plan.toPause, ["to-pause"]);

    const sql = buildSourceSyncSql(plan);
    assert.match(sql, /^BEGIN;/);
    assert.match(sql, /COMMIT;$/m);
    assert.match(sql, /INSERT INTO sources .*'brand-new'/);
    assert.match(sql, /'New''s Name'/); // properly escaped single quote
    assert.match(sql, /UPDATE sources SET enabled = false WHERE id = 'to-pause';/);
    assert.doesNotMatch(sql, /DELETE FROM sources/);
  });
});
