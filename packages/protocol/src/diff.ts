import type { DiffLevel, DiffResult, ReleaseSnapshotMeta } from "./types.ts";

const LEVEL_RANK: Record<DiffLevel, number> = {
  none: 0,
  L1: 1,
  L2: 2,
  L3: 3,
};

function maxLevel(a: DiffLevel, b: DiffLevel): DiffLevel {
  return LEVEL_RANK[a] >= LEVEL_RANK[b] ? a : b;
}

/**
 * Classify a single compiled file path into its minimum required activation level:
 * - L1: runtime sources synced via DB / Admin API (0 restart, 0 build)
 * - L2: backend/prompt/config changes loaded by Node 24 directly (restart only, 0 build)
 * - L3: frontend-bundled or structural changes requiring incremental web build
 */
export function classifyFileLevel(relPath: string): DiffLevel {
  if (relPath === "industry/sources.json") {
    return "L1";
  }
  if (
    relPath.startsWith("industry/prompts/") ||
    relPath === "industry/selection.ts" ||
    relPath === "industry/wording.ts" ||
    relPath === "industry/topics.json" ||
    relPath === "site/models.ts" ||
    relPath.startsWith("site/public/")
  ) {
    return "L2";
  }
  if (
    relPath === "site/site.ts" ||
    relPath === "site/changelog.json" ||
    relPath === "site/package.json" ||
    relPath.startsWith("site/pages/") ||
    relPath.startsWith("site/brand/") ||
    relPath.startsWith("site/modules/") ||
    relPath === "industry/taxonomy.ts" ||
    relPath === "industry/english.ts"
  ) {
    return "L3";
  }
  // Conservative default for unknown structural files.
  return "L3";
}

export function computeReleaseDiff(prev: ReleaseSnapshotMeta | null, next: ReleaseSnapshotMeta): DiffResult {
  if (!prev) {
    const allFiles = Object.keys(next.files).sort();
    return {
      level: "L3",
      changedFiles: allFiles,
      requiresNameplates: true,
      requiresMigrate: true,
      hasSourceChanges: allFiles.includes("industry/sources.json"),
      domainChanged: true,
    };
  }

  const allKeys = new Set([...Object.keys(prev.files), ...Object.keys(next.files)]);
  const changedFiles: string[] = [];
  for (const key of [...allKeys].sort()) {
    if (prev.files[key] !== next.files[key]) {
      changedFiles.push(key);
    }
  }

  let level: DiffLevel = "none";
  for (const file of changedFiles) {
    level = maxLevel(level, classifyFileLevel(file));
  }

  const engineChanged = prev.engineVersion !== next.engineVersion;
  const domainChanged = prev.domain !== next.domain;
  if (engineChanged || domainChanged) {
    level = maxLevel(level, "L3");
  }

  const prevMods = new Set(prev.enabledModules);
  const moduleAdded = next.enabledModules.some((m) => !prevMods.has(m));
  const requiresNameplates = changedFiles.includes("site/site.ts");
  const requiresMigrate = engineChanged || moduleAdded;
  const hasSourceChanges = changedFiles.includes("industry/sources.json");

  return {
    level,
    changedFiles,
    requiresNameplates,
    requiresMigrate,
    hasSourceChanges,
    domainChanged,
  };
}
