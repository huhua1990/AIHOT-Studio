import { sortKeysDeep, type SerializedRegExp } from "@aihot-studio/bundle-schema";

/** Format a SerializedRegExp as a safe, deterministic TypeScript expression. */
export function formatRegExp(rx: SerializedRegExp): string {
  // Validate regex syntax eagerly during compilation.
  new RegExp(rx.source, rx.flags);
  return `new RegExp(${JSON.stringify(rx.source)}, ${JSON.stringify(rx.flags)})`;
}

/** Deterministic TypeScript literal printer supporting nested arrays, plain objects, and RegExp markers. */
export function formatTsValue(value: unknown, indent = 0): string {
  if (value === null) return "null";
  if (value === undefined) return "undefined";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    const pad = "  ".repeat(indent + 1);
    const closePad = "  ".repeat(indent);
    const items = value.map((item) => `${pad}${formatTsValue(item, indent + 1)}`);
    return `[\n${items.join(",\n")},\n${closePad}]`;
  }
  if (typeof value === "object") {
    const sorted = sortKeysDeep(value) as Record<string, unknown>;
    const keys = Object.keys(sorted);
    if (keys.length === 0) return "{}";
    const pad = "  ".repeat(indent + 1);
    const closePad = "  ".repeat(indent);
    const entries = keys.map((k) => {
      const keyExpr = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k) ? k : JSON.stringify(k);
      return `${pad}${keyExpr}: ${formatTsValue(sorted[k], indent + 1)}`;
    });
    return `{\n${entries.join(",\n")},\n${closePad}}`;
  }
  return JSON.stringify(value);
}

export const GENERATED_HEADER = "// Generated deterministically by @aihot-studio/compiler. Do not edit manually.\n";
