import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { SourceDef } from "@aihot-studio/bundle-schema";

const execFileAsync = promisify(execFile);

export interface ExistingSourceRow {
  id: string;
  name: string;
  kind: string;
  config: Record<string, unknown>;
  tier: string;
  owner_entity_id: string | null;
  participation_mode: string;
  interval_minutes: number;
  tags: string[];
  site_fulltext: boolean;
  syndicate_fulltext: boolean;
  enabled: boolean;
}

export interface SourceSyncPlan {
  toInsert: SourceDef[];
  toUpdate: SourceDef[];
  toPause: string[];
  unchanged: string[];
}

export interface SourceSyncResult {
  inserted: number;
  updated: number;
  paused: number;
  unchanged: number;
}

export interface SourceSyncExecutor {
  sync(desiredSources: SourceDef[]): Promise<SourceSyncResult>;
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableJson).join(",")}]`;
  }
  if (value !== null && typeof value === "object") {
    const rec = value as Record<string, unknown>;
    const keys = Object.keys(rec).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stableJson(rec[k])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function normalizeSource(s: SourceDef): ExistingSourceRow {
  return {
    id: s.id,
    name: s.name,
    kind: s.kind,
    config: s.config ?? {},
    tier: s.tier ?? "T2",
    owner_entity_id: s.owner_entity_id ?? null,
    participation_mode: s.participation_mode ?? "editorial",
    interval_minutes: s.interval_minutes ?? 60,
    tags: Array.isArray(s.tags) ? [...s.tags] : [],
    site_fulltext: Boolean(s.site_fulltext ?? false),
    syndicate_fulltext: Boolean(s.syndicate_fulltext ?? false),
    enabled: s.enabled === undefined ? true : Boolean(s.enabled),
  };
}

function sourceEquals(desired: SourceDef, existing: ExistingSourceRow): boolean {
  const d = normalizeSource(desired);
  return (
    d.name === existing.name &&
    d.kind === existing.kind &&
    d.tier === existing.tier &&
    d.owner_entity_id === (existing.owner_entity_id ?? null) &&
    d.participation_mode === existing.participation_mode &&
    d.interval_minutes === existing.interval_minutes &&
    d.site_fulltext === existing.site_fulltext &&
    d.syndicate_fulltext === existing.syndicate_fulltext &&
    d.enabled === existing.enabled &&
    stableJson(d.tags) === stableJson(existing.tags ?? []) &&
    stableJson(d.config) === stableJson(existing.config ?? {})
  );
}

/**
 * Compute idempotent L1 source diff against existing DB rows.
 * Removed sources are paused (`enabled = false`), never physically deleted, to preserve historical attribution.
 */
export function planSourceSync(
  desiredSources: SourceDef[],
  existingRows: ExistingSourceRow[],
): SourceSyncPlan {
  const existingMap = new Map(existingRows.map((row) => [row.id, row]));
  const desiredIds = new Set<string>();

  const toInsert: SourceDef[] = [];
  const toUpdate: SourceDef[] = [];
  const unchanged: string[] = [];

  for (const desired of desiredSources) {
    desiredIds.add(desired.id);
    const existing = existingMap.get(desired.id);
    if (!existing) {
      toInsert.push(desired);
    } else if (sourceEquals(desired, existing)) {
      unchanged.push(desired.id);
    } else {
      toUpdate.push(desired);
    }
  }

  const toPause: string[] = [];
  for (const existing of existingRows) {
    if (!desiredIds.has(existing.id) && existing.enabled) {
      toPause.push(existing.id);
    }
  }

  toPause.sort();
  unchanged.sort();
  return { toInsert, toUpdate, toPause, unchanged };
}

function sqlString(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

function sqlNullableString(value: string | null): string {
  return value === null ? "NULL" : sqlString(value);
}

function sqlTextArray(values: string[]): string {
  if (values.length === 0) return "ARRAY[]::text[]";
  return `ARRAY[${values.map(sqlString).join(",")}]::text[]`;
}

/** Build an atomic SQL transaction for applying a SourceSyncPlan against AIHOT's `sources` table. */
export function buildSourceSyncSql(plan: SourceSyncPlan): string {
  const lines: string[] = ["BEGIN;"];

  for (const s of plan.toInsert) {
    const n = normalizeSource(s);
    lines.push(
      `INSERT INTO sources (id, name, kind, config, tier, owner_entity_id, participation_mode, interval_minutes, tags, site_fulltext, syndicate_fulltext, enabled, next_fetch_at) ` +
        `VALUES (${sqlString(n.id)}, ${sqlString(n.name)}, ${sqlString(n.kind)}, ${sqlString(JSON.stringify(n.config))}::jsonb, ` +
        `${sqlString(n.tier)}, ${sqlNullableString(n.owner_entity_id)}, ${sqlString(n.participation_mode)}, ${n.interval_minutes}, ` +
        `${sqlTextArray(n.tags)}, ${n.site_fulltext}, ${n.syndicate_fulltext}, ${n.enabled}, now()) ` +
        `ON CONFLICT (id) DO NOTHING;`,
    );
  }

  for (const s of plan.toUpdate) {
    const n = normalizeSource(s);
    lines.push(
      `UPDATE sources SET name = ${sqlString(n.name)}, kind = ${sqlString(n.kind)}, ` +
        `config = ${sqlString(JSON.stringify(n.config))}::jsonb, tier = ${sqlString(n.tier)}, ` +
        `owner_entity_id = ${sqlNullableString(n.owner_entity_id)}, participation_mode = ${sqlString(n.participation_mode)}, ` +
        `interval_minutes = ${n.interval_minutes}, tags = ${sqlTextArray(n.tags)}, ` +
        `site_fulltext = ${n.site_fulltext}, syndicate_fulltext = ${n.syndicate_fulltext}, ` +
        `enabled = ${n.enabled} WHERE id = ${sqlString(n.id)};`,
    );
  }

  for (const id of plan.toPause) {
    lines.push(`UPDATE sources SET enabled = false WHERE id = ${sqlString(id)};`);
  }

  lines.push("COMMIT;");
  return `${lines.join("\n")}\n`;
}

/** Execute L1 source synchronization using local `psql` or `docker exec <pgContainer> psql`. */
export class PsqlSourceSyncExecutor implements SourceSyncExecutor {
  private readonly databaseUrl: string;
  private readonly pgContainer: string | null;

  constructor(databaseUrl: string, pgContainer: string | null = null) {
    this.databaseUrl = databaseUrl;
    this.pgContainer = pgContainer;
  }

  private async runPsql(args: string[]): Promise<string> {
    if (this.pgContainer) {
      const containerUrl = this.databaseUrl.replace("@localhost:", "@127.0.0.1:");
      const { stdout } = await execFileAsync("docker", ["exec", this.pgContainer, "psql", containerUrl, ...args]);
      return stdout;
    }
    const { stdout } = await execFileAsync("psql", [this.databaseUrl, ...args]);
    return stdout;
  }

  async sync(desiredSources: SourceDef[]): Promise<SourceSyncResult> {
    const querySql =
      "SELECT COALESCE(json_agg(t), '[]'::json) FROM (" +
      "SELECT id, name, kind, config, tier, owner_entity_id, participation_mode, interval_minutes, tags, site_fulltext, syndicate_fulltext, enabled FROM sources ORDER BY id" +
      ") t;";
    const stdout = await this.runPsql(["-tA", "-c", querySql]);
    const existingRows = JSON.parse(stdout.trim() || "[]") as ExistingSourceRow[];
    const plan = planSourceSync(desiredSources, existingRows);

    if (plan.toInsert.length > 0 || plan.toUpdate.length > 0 || plan.toPause.length > 0) {
      const applySql = buildSourceSyncSql(plan);
      await this.runPsql(["-v", "ON_ERROR_STOP=1", "-c", applySql]);
    }

    return {
      inserted: plan.toInsert.length,
      updated: plan.toUpdate.length,
      paused: plan.toPause.length,
      unchanged: plan.unchanged.length,
    };
  }
}
