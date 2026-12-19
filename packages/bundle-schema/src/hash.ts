import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

/** Normalize objects recursively by sorting keys so JSON output is byte-deterministic. */
export function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => sortKeysDeep(item));
  }
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      const v = record[key];
      if (v !== undefined) {
        sorted[key] = sortKeysDeep(v);
      }
    }
    return sorted;
  }
  return value;
}

/** Deterministic JSON serialization (sorted keys, 2-space indent, LF trailing newline). */
export function stableStringify(value: unknown): string {
  return `${JSON.stringify(sortKeysDeep(value), null, 2)}\n`;
}

export function sha256Buffer(data: Buffer | string): string {
  return createHash("sha256").update(data).digest("hex");
}

async function walkFiles(root: string, current: string, acc: string[]): Promise<void> {
  const entries = await readdir(current, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(current, entry.name);
    if (entry.isDirectory()) {
      await walkFiles(root, full, acc);
    } else if (entry.isFile()) {
      acc.push(path.relative(root, full).split(path.sep).join("/"));
    }
  }
}

/** Compute sorted map of relative POSIX file path → SHA-256 hex digest. */
export async function computeDirHashes(dir: string, exclude: Set<string> = new Set()): Promise<Record<string, string>> {
  const relPaths: string[] = [];
  await walkFiles(dir, dir, relPaths);
  const hashes: Record<string, string> = {};
  for (const rel of relPaths.sort()) {
    if (exclude.has(rel)) continue;
    const buf = await readFile(path.join(dir, rel));
    hashes[rel] = sha256Buffer(buf);
  }
  return hashes;
}

/** Compute deterministic aggregate manifest hash from per-file hashes. */
export function computeManifestHash(fileHashes: Record<string, string>): string {
  const hash = createHash("sha256");
  for (const key of Object.keys(fileHashes).sort()) {
    hash.update(`${key}:${fileHashes[key]}\n`);
  }
  return `sha256:${hash.digest("hex")}`;
}
