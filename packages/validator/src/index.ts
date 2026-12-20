import type { ModuleMeta, SceneBundle, SerializedRegExp } from "@aihot-studio/bundle-schema";

export interface ValidationIssue {
  level: "error" | "warning";
  code: string;
  file: string;
  message: string;
}

export interface ValidationReport {
  ok: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

const PROMPT_TOKEN = /\{\{(>\s*)?([A-Za-z][\w.-]*)\s*\}\}/g;
const EDITION_TIME_RE = /^([01]\d|2[0-3]):(00|30)$/;
const SCENE_ID_RE = /^[a-z0-9][a-z0-9-]*$/;

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function checkRegex(
  rx: SerializedRegExp | undefined,
  file: string,
  label: string,
  errors: ValidationIssue[],
): void {
  if (!rx || typeof rx.source !== "string" || typeof rx.flags !== "string") {
    errors.push({
      level: "error",
      code: "INVALID_REGEX",
      file,
      message: `${label}: regex must be { source: string, flags: string }`,
    });
    return;
  }
  try {
    new RegExp(rx.source, rx.flags);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    errors.push({
      level: "error",
      code: "INVALID_REGEX",
      file,
      message: `${label}: invalid regex /${rx.source}/${rx.flags} (${msg})`,
    });
  }
}

function expandPrompt(
  name: string,
  prompts: Record<string, string>,
  visiting = new Set<string>(),
): string {
  const content = prompts[name];
  if (typeof content !== "string" || visiting.has(name)) return "";
  visiting.add(name);
  const expanded = content.replace(PROMPT_TOKEN, (full, isInclude: string | undefined, key: string) => {
    if (!isInclude || !(key in prompts)) return full;
    return expandPrompt(key, prompts, visiting);
  });
  visiting.delete(name);
  return expanded;
}

function checkPromptContracts(prompts: Record<string, string>, errors: ValidationIssue[]): void {
  if (typeof prompts.prefilter === "string") {
    const text = expandPrompt("prefilter", prompts);
    const missing: string[] = [];
    if (!/json/i.test(text)) missing.push("json");
    for (const token of ["label", "PASS", "BLOCK", "UNKNOWN"]) {
      if (!text.includes(token)) missing.push(token);
    }
    if (missing.length > 0) {
      errors.push({
        level: "error",
        code: "PROMPT_MISSING_JSON_CONTRACT",
        file: "prompts/prefilter.md",
        message: `prefilter prompt is missing required JSON output contract tokens: ${missing.join(", ")}`,
      });
    }
  }

  if (typeof prompts["selection-score"] === "string") {
    const text = expandPrompt("selection-score", prompts);
    const missing: string[] = [];
    if (!/json/i.test(text)) missing.push("json");
    if (!text.includes("attentionScore")) missing.push("attentionScore");
    if (missing.length > 0) {
      errors.push({
        level: "error",
        code: "PROMPT_MISSING_JSON_CONTRACT",
        file: "prompts/selection-score.md",
        message: `selection-score prompt is missing required JSON output contract tokens: ${missing.join(", ")}`,
      });
    }
  }
}

function checkPrompts(
  prompts: Record<string, string>,
  errors: ValidationIssue[],
): void {
  const names = Object.keys(prompts).sort();
  if (names.length === 0) {
    errors.push({
      level: "error",
      code: "PROMPTS_EMPTY",
      file: "prompts/",
      message: "At least one prompt file is required",
    });
    return;
  }

  const includes = new Map<string, string[]>();
  for (const name of names) {
    const content = prompts[name];
    const refs: string[] = [];
    PROMPT_TOKEN.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = PROMPT_TOKEN.exec(content)) !== null) {
      const isInclude = Boolean(match[1]);
      const key = match[2];
      if (!isInclude) continue;
      refs.push(key);
      if (!(key in prompts)) {
        errors.push({
          level: "error",
          code: "PROMPT_MISSING_INCLUDE",
          file: `prompts/${name}.md`,
          message: `Missing included prompt "{{> ${key}}}"`,
        });
      }
    }
    includes.set(name, refs);
  }

  // Cycle detection in include graph using DFS coloring (0=unvisited, 1=visiting, 2=done).
  const state = new Map<string, 0 | 1 | 2>();
  const reportedCycles = new Set<string>();

  function dfs(node: string, stack: string[]): void {
    state.set(node, 1);
    for (const next of includes.get(node) ?? []) {
      if (!(next in prompts)) continue;
      const nextState = state.get(next) ?? 0;
      if (nextState === 1) {
        const cycleStart = stack.indexOf(next);
        const cycle = [...stack.slice(cycleStart), next].join(" -> ");
        if (!reportedCycles.has(cycle)) {
          reportedCycles.add(cycle);
          errors.push({
            level: "error",
            code: "PROMPT_INCLUDE_CYCLE",
            file: `prompts/${node}.md`,
            message: `Prompt include cycle detected: ${cycle}`,
          });
        }
      } else if (nextState === 0) {
        dfs(next, [...stack, next]);
      }
    }
    state.set(node, 2);
  }

  for (const name of names) {
    if ((state.get(name) ?? 0) === 0) {
      dfs(name, [name]);
    }
  }

  checkPromptContracts(prompts, errors);
}

export function validateBundle(
  bundle: SceneBundle,
  registry: Record<string, ModuleMeta> = {},
): ValidationReport {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  // 1. manifest.json
  const m = bundle.manifest;
  if (!isObject(m)) {
    errors.push({ level: "error", code: "INVALID_SCHEMA", file: "manifest.json", message: "Must be an object" });
  } else {
    if (!isNonEmptyString(m.sceneId) || !SCENE_ID_RE.test(m.sceneId)) {
      errors.push({
        level: "error",
        code: "INVALID_SCENE_ID",
        file: "manifest.json",
        message: "sceneId must match /^[a-z0-9][a-z0-9-]*$/",
      });
    }
    if (!isNonEmptyString(m.domain)) {
      errors.push({ level: "error", code: "MISSING_FIELD", file: "manifest.json", message: "domain is required" });
    }
    if (!isNonEmptyString(m.engineVersion)) {
      errors.push({
        level: "error",
        code: "MISSING_FIELD",
        file: "manifest.json",
        message: "engineVersion is required",
      });
    }
    if (!Array.isArray(m.enabledModules)) {
      errors.push({
        level: "error",
        code: "INVALID_SCHEMA",
        file: "manifest.json",
        message: "enabledModules must be an array",
      });
    }
  }

  // 2. site.json
  const site = bundle.site;
  if (!isObject(site) || !isObject(site.SITE)) {
    errors.push({ level: "error", code: "MISSING_FIELD", file: "site.json", message: "SITE object is required" });
  } else {
    for (const key of ["name", "subject", "homeTitle", "description", "tagline", "locale", "mcpPrefix", "interfaceVersion", "crawlerName"]) {
      if (!isNonEmptyString(site.SITE[key])) {
        errors.push({
          level: "error",
          code: "MISSING_FIELD",
          file: "site.json",
          message: `SITE.${key} must be a non-empty string`,
        });
      }
    }
    if (!isObject(site.EDITION_TIMES)) {
      errors.push({ level: "error", code: "MISSING_FIELD", file: "site.json", message: "EDITION_TIMES is required" });
    } else {
      for (const k of ["daily", "weekly", "monthly"] as const) {
        const val = site.EDITION_TIMES[k];
        if (typeof val !== "string" || !EDITION_TIME_RE.test(val)) {
          warnings.push({
            level: "warning",
            code: "EDITION_TIME_FORMAT",
            file: "site.json",
            message: `EDITION_TIMES.${k} ("${String(val)}") should be on the hour or half-hour (HH:00 or HH:30)`,
          });
        }
      }
    }
  }

  // 3. models.json
  if (!isObject(bundle.models) || !isObject(bundle.models.PRESETS) || !isObject(bundle.models.DEFAULTS)) {
    errors.push({
      level: "error",
      code: "INVALID_SCHEMA",
      file: "models.json",
      message: "PRESETS and DEFAULTS objects are required",
    });
  }

  // 4. changelog.json
  if (!isObject(bundle.changelog) || !isNonEmptyString(bundle.changelog.latestVersion) || !Array.isArray(bundle.changelog.releases)) {
    errors.push({
      level: "error",
      code: "INVALID_SCHEMA",
      file: "changelog.json",
      message: "latestVersion and releases[] are required",
    });
  }

  // 5. taxonomy.json
  const tax = bundle.taxonomy;
  const categoryKeys = new Set<string>();
  const entityIds = new Set<string>();
  if (!isObject(tax) || !Array.isArray(tax.CATEGORIES) || tax.CATEGORIES.length === 0) {
    errors.push({
      level: "error",
      code: "INVALID_SCHEMA",
      file: "taxonomy.json",
      message: "CATEGORIES must be a non-empty array",
    });
  } else {
    for (const [idx, cat] of tax.CATEGORIES.entries()) {
      if (!isNonEmptyString(cat.key) || !isNonEmptyString(cat.label) || !isNonEmptyString(cat.section)) {
        errors.push({
          level: "error",
          code: "INVALID_CATEGORY",
          file: "taxonomy.json",
          message: `CATEGORIES[${idx}] requires key, label, and section`,
        });
      } else {
        categoryKeys.add(cat.key);
      }
    }
    for (const id of Object.keys(tax.ENTITIES ?? {})) {
      entityIds.add(id);
    }
    for (const [i, entry] of (tax.IDENTITY_LEXICON ?? []).entries()) {
      for (const [j, pat] of (entry.patterns ?? []).entries()) {
        checkRegex(pat, "taxonomy.json", `IDENTITY_LEXICON[${i}].patterns[${j}]`, errors);
      }
    }
    for (const [i, entry] of (tax.IDENTITY_CONTEXT_ALIASES ?? []).entries()) {
      checkRegex(entry.pattern, "taxonomy.json", `IDENTITY_CONTEXT_ALIASES[${i}].pattern`, errors);
    }
    if (tax.GROUPING_PACK) {
      for (const [i, entry] of (tax.GROUPING_PACK.entities ?? []).entries()) {
        checkRegex(entry.pattern, "taxonomy.json", `GROUPING_PACK.entities[${i}].pattern`, errors);
      }
      for (const [i, pat] of (tax.GROUPING_PACK.hostSurfaces ?? []).entries()) {
        checkRegex(pat, "taxonomy.json", `GROUPING_PACK.hostSurfaces[${i}]`, errors);
      }
      for (const [i, entry] of (tax.GROUPING_PACK.benchmarks ?? []).entries()) {
        checkRegex(entry.pattern, "taxonomy.json", `GROUPING_PACK.benchmarks[${i}].pattern`, errors);
      }
    }
  }

  // 6. selection.json
  const sel = bundle.selection;
  if (!isObject(sel) || !isObject(sel.thresholds) || typeof sel.understandFloor !== "number" || typeof sel.browseFloor !== "number") {
    errors.push({
      level: "error",
      code: "INVALID_SCHEMA",
      file: "selection.json",
      message: "thresholds, understandFloor, and browseFloor are required",
    });
  }

  // 7. wording.json
  if (!isObject(bundle.wording) || !Array.isArray(bundle.wording.rules)) {
    errors.push({ level: "error", code: "INVALID_SCHEMA", file: "wording.json", message: "rules[] is required" });
  } else {
    for (const [i, rule] of bundle.wording.rules.entries()) {
      checkRegex(rule.pattern, "wording.json", `rules[${i}].pattern`, errors);
      if (!isNonEmptyString(rule.instruction)) {
        errors.push({
          level: "error",
          code: "INVALID_SCHEMA",
          file: "wording.json",
          message: `rules[${i}].instruction must be a non-empty string`,
        });
      }
    }
  }

  // 8. topics.json
  if (!isObject(bundle.topics) || !Array.isArray(bundle.topics.groups) || !Array.isArray(bundle.topics.topics)) {
    errors.push({
      level: "error",
      code: "INVALID_SCHEMA",
      file: "topics.json",
      message: "groups[] and topics[] are required",
    });
  } else {
    for (const topic of bundle.topics.topics) {
      if (topic.group === "company" && topic.entityId && !entityIds.has(topic.entityId)) {
        warnings.push({
          level: "warning",
          code: "TOPIC_UNKNOWN_ENTITY",
          file: "topics.json",
          message: `Topic "${topic.slug}" references unknown entityId "${topic.entityId}"`,
        });
      }
    }
  }

  // 9. sources.json
  if (!isObject(bundle.sources) || !Array.isArray(bundle.sources.sources)) {
    errors.push({
      level: "error",
      code: "INVALID_SCHEMA",
      file: "sources.json",
      message: "sources[] is required",
    });
  } else {
    const seenIds = new Set<string>();
    for (const [idx, src] of bundle.sources.sources.entries()) {
      if (!isNonEmptyString(src.id) || !isNonEmptyString(src.kind)) {
        errors.push({
          level: "error",
          code: "INVALID_SOURCE",
          file: "sources.json",
          message: `sources[${idx}] requires id and kind`,
        });
      } else if (seenIds.has(src.id)) {
        errors.push({
          level: "error",
          code: "DUPLICATE_SOURCE_ID",
          file: "sources.json",
          message: `Duplicate source id "${src.id}"`,
        });
      } else {
        seenIds.add(src.id);
      }
      if (src.owner_entity_id && !entityIds.has(src.owner_entity_id)) {
        warnings.push({
          level: "warning",
          code: "SOURCE_UNKNOWN_ENTITY",
          file: "sources.json",
          message: `Source "${src.id}" references unknown owner_entity_id "${src.owner_entity_id}"`,
        });
      }
    }
  }

  // 10. PUBLIC_CATEGORIES consistency warnings
  const pubCats = bundle.site?.PUBLIC_CATEGORIES;
  if (pubCats) {
    for (const [from, to] of Object.entries(pubCats.merge ?? {})) {
      if (!categoryKeys.has(from)) {
        warnings.push({
          level: "warning",
          code: "PUBLIC_CATEGORY_UNKNOWN",
          file: "site.json",
          message: `PUBLIC_CATEGORIES.merge references unknown source category "${from}"`,
        });
      }
      if (!categoryKeys.has(to)) {
        warnings.push({
          level: "warning",
          code: "PUBLIC_CATEGORY_UNKNOWN",
          file: "site.json",
          message: `PUBLIC_CATEGORIES.merge references unknown target category "${to}"`,
        });
      }
    }
    for (const key of Object.keys(pubCats.feedLabels ?? {})) {
      if (!categoryKeys.has(key)) {
        warnings.push({
          level: "warning",
          code: "PUBLIC_CATEGORY_UNKNOWN",
          file: "site.json",
          message: `PUBLIC_CATEGORIES.feedLabels references unknown category "${key}"`,
        });
      }
    }
  }

  // 11. prompts/*.md
  checkPrompts(bundle.prompts ?? {}, errors);

  // 12. modules.json vs registry
  const enabledModules = bundle.modules?.enabled;
  if (!isObject(enabledModules)) {
    errors.push({
      level: "error",
      code: "INVALID_SCHEMA",
      file: "modules.json",
      message: "enabled object is required",
    });
  } else {
    for (const [modName, modCfg] of Object.entries(enabledModules)) {
      const meta = registry[modName];
      if (!meta) {
        errors.push({
          level: "error",
          code: "UNKNOWN_MODULE",
          file: "modules.json",
          message: `Module "${modName}" is not registered in module registry`,
        });
        continue;
      }
      if (!isObject(modCfg)) {
        errors.push({
          level: "error",
          code: "INVALID_MODULE_CONFIG",
          file: "modules.json",
          message: `Config for module "${modName}" must be an object`,
        });
        continue;
      }
      for (const req of meta.configSchema.required ?? []) {
        if (modCfg[req] === undefined || modCfg[req] === null || modCfg[req] === "") {
          errors.push({
            level: "error",
            code: "MODULE_MISSING_CONFIG",
            file: "modules.json",
            message: `Module "${modName}" is missing required config field "${req}"`,
          });
        }
      }
      for (const [field, prop] of Object.entries(meta.configSchema.properties ?? {})) {
        if (modCfg[field] === undefined) continue;
        const val = modCfg[field];
        const actual = Array.isArray(val) ? "array" : typeof val;
        if (actual !== prop.type) {
          errors.push({
            level: "error",
            code: "MODULE_CONFIG_TYPE",
            file: "modules.json",
            message: `Module "${modName}" field "${field}" expected ${prop.type}, got ${actual}`,
          });
        }
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
  };
}
