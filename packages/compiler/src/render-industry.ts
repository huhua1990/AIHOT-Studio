import { stableStringify, type SceneBundle } from "@aihot-studio/bundle-schema";
import { formatRegExp, formatTsValue, GENERATED_HEADER } from "./format.ts";

export function renderIndustryPackageJson(): string {
  return stableStringify({
    name: "@aihot/industry",
    private: true,
    type: "module",
    exports: {
      "./taxonomy": "./taxonomy.ts",
      "./english": "./english.ts",
      "./selection": "./selection.ts",
      "./wording": "./wording.ts",
    },
  });
}

export function renderIndustryTsconfig(): string {
  return stableStringify({
    extends: "../tsconfig.base.json",
    include: ["./**/*.ts"],
  });
}

export function renderTaxonomyTs(bundle: SceneBundle): string {
  const t = bundle.taxonomy;

  const lexiconLines = t.IDENTITY_LEXICON.map((entry) => {
    const pats = entry.patterns.map((p) => formatRegExp(p)).join(", ");
    return `  { id: ${JSON.stringify(entry.id)}, name: ${JSON.stringify(entry.name)}, patterns: [${pats}] },`;
  });

  const ctxLines = t.IDENTITY_CONTEXT_ALIASES.map(
    (entry) => `  { entityId: ${JSON.stringify(entry.entityId)}, pattern: ${formatRegExp(entry.pattern)} },`,
  );

  const gp = t.GROUPING_PACK;
  const gpEntities = gp.entities.map(
    (e) => `    { id: ${JSON.stringify(e.id)}, pattern: ${formatRegExp(e.pattern)} },`,
  );
  const gpHosts = gp.hostSurfaces.map((p) => `    ${formatRegExp(p)},`);
  const gpBenchmarks = gp.benchmarks.map(
    (b) => `    { id: ${JSON.stringify(b.id)}, pattern: ${formatRegExp(b.pattern)} },`,
  );

  const optionalFamilyAliases = gp.familyAliases
    ? `  familyAliases: ${formatTsValue(gp.familyAliases, 1)},\n`
    : "";
  const optionalAmbiguous = gp.ambiguousBareFamilies
    ? `  ambiguousBareFamilies: ${formatTsValue(gp.ambiguousBareFamilies, 1)},\n`
    : "";

  return `${GENERATED_HEADER}export const CATEGORIES = ${formatTsValue(t.CATEGORIES)} as const satisfies ReadonlyArray<{ key: string; tagColor: string; label: string; feedLabel?: string; section: string; guide: string; commentary?: true }>;

export const RELEASE: { category: string; tag: string; unit: string } | null = ${formatTsValue(t.RELEASE)};

export const PLAIN_TERMS: readonly string[] = ${formatTsValue(t.PLAIN_TERMS)};

export const ITEM_TYPES = ${formatTsValue(t.ITEM_TYPES)} as const;

export const CATEGORY_TAGS = ${formatTsValue(t.CATEGORY_TAGS)} as const;

export const TOPIC_TAGS = ${formatTsValue(t.TOPIC_TAGS)} as const;

export const ENTITY_TAGS = ${formatTsValue(t.ENTITY_TAGS)} as const;

export const TAG_SYNONYMS: Readonly<Record<string, string>> = ${formatTsValue(t.TAG_SYNONYMS)};

export const TAG_DISPLAY: Readonly<Record<string, string | null>> = ${formatTsValue(t.TAG_DISPLAY)};

export const ENTITIES: Record<string, { name: string; displayTag: string | null; aliases: string[]; orgNames?: string[]; otherNames?: string[]; ownerOnly?: true }> = ${formatTsValue(t.ENTITIES)};

export const IDENTITY_LEXICON: ReadonlyArray<{ id: string; name: string; patterns: RegExp[] }> = [${lexiconLines.length ? `\n${lexiconLines.join("\n")}\n` : ""}];

export const PUBLISHER_DOMAINS: ReadonlyArray<{ entityId: string; domains: readonly string[] }> = ${formatTsValue(t.PUBLISHER_DOMAINS)};

export const IDENTITY_CONTEXT_ALIASES: ReadonlyArray<{ entityId: string; pattern: RegExp }> = [${ctxLines.length ? `\n${ctxLines.join("\n")}\n` : ""}];

export const GROUPING_PACK = {
  entities: [${gpEntities.length ? `\n${gpEntities.join("\n")}\n  ` : ""}],
  productFamilies: ${formatTsValue(gp.productFamilies, 1)},
${optionalFamilyAliases}${optionalAmbiguous}  hostSurfaces: [${gpHosts.length ? `\n${gpHosts.join("\n")}\n  ` : ""}],
  benchmarks: [${gpBenchmarks.length ? `\n${gpBenchmarks.join("\n")}\n  ` : ""}],
  researchOrgs: ${formatTsValue(gp.researchOrgs, 1)},
  rollingUrlPrefixes: ${formatTsValue(gp.rollingUrlPrefixes, 1)},
} as const satisfies {
  readonly entities: ReadonlyArray<{ readonly id: string; readonly pattern: RegExp }>;
  readonly productFamilies: readonly string[];
  readonly familyAliases?: Readonly<Record<string, string>>;
  readonly ambiguousBareFamilies?: readonly string[];
  readonly hostSurfaces: readonly RegExp[];
  readonly benchmarks: ReadonlyArray<{ readonly id: string; readonly pattern: RegExp }>;
  readonly researchOrgs: readonly string[];
  readonly rollingUrlPrefixes: readonly string[];
};
`;
}

export function renderEnglishTs(bundle: SceneBundle): string {
  const e = bundle.english;
  return `${GENERATED_HEADER}import type { CATEGORIES } from "./taxonomy.ts";

type CategoryKey = (typeof CATEGORIES)[number]["key"];

export const CATEGORY_EN: Record<CategoryKey, { label: string; feedLabel: string; section: string }> = ${formatTsValue(e.CATEGORY_EN)} as Record<CategoryKey, { label: string; feedLabel: string; section: string }>;

export const TAG_EN: Record<string, string> = ${formatTsValue(e.TAG_EN)};

export const TOPIC_EN: Record<string, { name: string; definition: string }> = ${formatTsValue(e.TOPIC_EN)};

export const TOPIC_GROUP_EN: Record<string, { name: string; blurb: string }> = ${formatTsValue(e.TOPIC_GROUP_EN)};

export const RELEASE_UNIT_EN = ${formatTsValue(e.RELEASE_UNIT_EN)};
`;
}

export function renderSelectionTs(bundle: SceneBundle): string {
  const s = bundle.selection;
  return `${GENERATED_HEADER}export const SELECTION = {
  thresholds: ${formatTsValue(s.thresholds, 1)} as Record<string, number>,
  classes: ${formatTsValue(s.classes, 1)} as Record<string, { label: string; threshold: number }>,
  understandFloor: ${JSON.stringify(s.understandFloor)},
  browseFloor: ${JSON.stringify(s.browseFloor)},
} as const;
`;
}

export function renderWordingTs(bundle: SceneBundle): string {
  const rules = bundle.wording.rules.map(
    (r) => `  [${formatRegExp(r.pattern)}, ${JSON.stringify(r.instruction)}],`,
  );
  return `${GENERATED_HEADER}export const READER_WORDING: ReadonlyArray<readonly [RegExp, string]> = [${rules.length ? `\n${rules.join("\n")}\n` : ""}];
`;
}
