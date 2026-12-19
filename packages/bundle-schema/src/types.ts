export interface SerializedRegExp {
  source: string;
  flags: string;
}

export interface SceneManifest {
  sceneId: string;
  domain: string;
  engineVersion: string;
  enabledModules: string[];
  sourceRef?: string;
}

export interface EditionTimes {
  daily: string;
  weekly: string;
  monthly: string;
}

export interface ContactCard {
  kind: string;
  title: string;
  note: string;
  alias?: string;
}

export interface SeoTemplates {
  latestReport: {
    daily: string;
    weekly: string;
    monthly: string;
  };
  topic: {
    company: string;
    other: string;
    updatedSuffix: string;
  };
}

export interface SiteConfig {
  ENGLISH: Record<string, unknown> | null;
  EDITION_TIMES: EditionTimes;
  SITE: Record<string, unknown> & {
    name: string;
    subject: string;
    homeTitle: string;
    topicsTitle: string;
    description: string;
    tagline: string;
    locale: string;
    defaultUrl: string;
    mcpPrefix: string;
    interfaceVersion: string;
    organization: { name: string; founder?: Record<string, unknown> | null };
    crawlerName: string;
  };
  POLICY: Record<string, unknown>;
  NAV: { hidden: Array<"/hot" | "/topics"> };
  ITEM_COPY: { reasonLabel: string; showScore: boolean };
  ABOUT: Record<string, unknown>;
  AGENT: Record<string, unknown>;
  REPORTS: Record<string, unknown>;
  ALERTS: Record<string, unknown>;
  SOURCE_DEFAULTS: { siteFulltext: boolean };
  COMMUNITY_FEEDS: { dev: string[]; hn: string[] };
  CARDS: Record<string, { kicker: string; title: string; subtitle: string; accent?: "hot" | "amber" }>;
  ACCESS: { ratePerMinute: number | null; userAgent: string | null };
  DEPLOYMENT: Record<string, unknown>;
  FEED_COPY: { allLeavesOut: string[] };
  PUBLIC_CATEGORIES: { merge: Record<string, string>; feedLabels: Record<string, string> };
  SEO_TITLES: {
    hot: string;
    all: string;
    agent: string;
    about: string;
    templates: SeoTemplates;
  };
}

export interface ModelPreset {
  service: string;
  model: string;
  baseUrlEnv: string;
  apiKeyEnv: string;
  extra?: Record<string, unknown>;
  reasoningTokens?: number;
  jsonMode: boolean;
  vision?: boolean;
  fallbackFor?: Record<string, string>;
  scoreCall?: { temperature: number; maxTokens: number; timeoutMs: number };
}

export interface ModelsConfig {
  PRESETS: Record<string, ModelPreset>;
  DEFAULTS: Record<string, string>;
}

export interface ChangelogRelease {
  date: string;
  time: string;
  kind: string;
  title: string;
  body: string[];
  urgent?: boolean;
}

export interface ChangelogConfig {
  latestVersion: string;
  releases: ChangelogRelease[];
}

export interface CategoryDef {
  key: string;
  tagColor: string;
  label: string;
  feedLabel?: string;
  section: string;
  guide: string;
  commentary?: true;
}

export interface EntityDef {
  name: string;
  displayTag: string | null;
  aliases: string[];
  orgNames?: string[];
  otherNames?: string[];
  ownerOnly?: true;
}

export interface GroupingPackConfig {
  entities: Array<{ id: string; pattern: SerializedRegExp }>;
  productFamilies: string[];
  familyAliases?: Record<string, string>;
  ambiguousBareFamilies?: string[];
  hostSurfaces: SerializedRegExp[];
  benchmarks: Array<{ id: string; pattern: SerializedRegExp }>;
  researchOrgs: string[];
  rollingUrlPrefixes: string[];
}

export interface TaxonomyConfig {
  CATEGORIES: CategoryDef[];
  RELEASE: { category: string; tag: string; unit: string } | null;
  PLAIN_TERMS: string[];
  ITEM_TYPES: string[];
  CATEGORY_TAGS: string[];
  TOPIC_TAGS: string[];
  ENTITY_TAGS: string[];
  TAG_SYNONYMS: Record<string, string>;
  TAG_DISPLAY: Record<string, string | null>;
  ENTITIES: Record<string, EntityDef>;
  IDENTITY_LEXICON: Array<{ id: string; name: string; patterns: SerializedRegExp[] }>;
  PUBLISHER_DOMAINS: Array<{ entityId: string; domains: string[] }>;
  IDENTITY_CONTEXT_ALIASES: Array<{ entityId: string; pattern: SerializedRegExp }>;
  GROUPING_PACK: GroupingPackConfig;
}

export interface EnglishConfig {
  CATEGORY_EN: Record<string, { label: string; feedLabel: string; section: string }>;
  TAG_EN: Record<string, string>;
  TOPIC_EN: Record<string, { name: string; definition: string }>;
  TOPIC_GROUP_EN: Record<string, { name: string; blurb: string }>;
  RELEASE_UNIT_EN: { one: string; many: string };
}

export interface TopicGroup {
  key: string;
  name: string;
  blurb: string;
}

export interface TopicDef {
  slug: string;
  name: string;
  group: string;
  entityId?: string;
  aliases?: string[];
  tags?: string[];
  definition: string;
}

export interface TopicsConfig {
  groups: TopicGroup[];
  topics: TopicDef[];
}

export interface SourceDef {
  id: string;
  name: string;
  kind: string;
  config: Record<string, unknown>;
  tier: string;
  owner_entity_id?: string | null;
  participation_mode: string;
  interval_minutes?: number;
  tags?: string[];
  site_fulltext?: boolean;
  syndicate_fulltext?: boolean;
  [key: string]: unknown;
}

export interface SourcesConfig {
  $comment?: string;
  sources: SourceDef[];
}

export interface SelectionConfig {
  thresholds: Record<string, number>;
  classes: Record<string, { label: string; threshold: number }>;
  understandFloor: number;
  browseFloor: number;
}

export interface WordingConfig {
  rules: Array<{ pattern: SerializedRegExp; instruction: string }>;
}

export interface ModulesConfig {
  enabled: Record<string, Record<string, unknown>>;
}

export interface ModuleConfigSchemaProperty {
  type: "string" | "number" | "boolean" | "object" | "array";
  description?: string;
  default?: unknown;
  format?: string;
}

export interface ModuleMeta {
  name: string;
  packageName: string;
  version: string;
  displayName: string;
  description: string;
  engineCompat: string;
  entries: {
    module?: string;
    server?: string;
    web?: string;
  };
  exports: {
    module?: string;
    server?: string;
    web?: string;
  };
  envKeys: string[];
  configSchema: {
    type: "object";
    properties?: Record<string, ModuleConfigSchemaProperty>;
    required?: string[];
  };
}

export interface SceneBundle {
  manifest: SceneManifest;
  site: SiteConfig;
  models: ModelsConfig;
  changelog: ChangelogConfig;
  taxonomy: TaxonomyConfig;
  english: EnglishConfig;
  topics: TopicsConfig;
  sources: SourcesConfig;
  selection: SelectionConfig;
  wording: WordingConfig;
  modules: ModulesConfig;
  /** Prompt filename (without .md) → Markdown content */
  prompts: Record<string, string>;
  /** Page filename (e.g. "terms.md") → Markdown content */
  pages: Record<string, string>;
  /** Relative path under public/ → UTF-8 text or raw Buffer */
  publicFiles: Record<string, Buffer>;
  /** Relative path under brand/ → raw Buffer */
  brandFiles: Record<string, Buffer>;
}

export interface ReleaseMeta {
  sceneId: string;
  engineVersion: string;
  manifestHash: string;
  enabledModules: string[];
  files: Record<string, string>;
}
