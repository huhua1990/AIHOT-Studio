import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import {
  writeBundleToDir,
  type ChangelogConfig,
  type EnglishConfig,
  type ModelsConfig,
  type SceneBundle,
  type SelectionConfig,
  type SeoTemplates,
  type SerializedRegExp,
  type SiteConfig,
  type SourcesConfig,
  type TaxonomyConfig,
  type TopicsConfig,
  type WordingConfig,
} from "@aihot-studio/bundle-schema";

const execFileAsync = promisify(execFile);

export interface ExtractOptions {
  repoPath: string;
  ref?: string;
  sceneId: string;
  domain: string;
  engineVersion?: string;
  outDir: string;
}

function toSerializedRegExp(rx: RegExp): SerializedRegExp {
  return { source: rx.source, flags: rx.flags };
}

function clonePlain<T>(value: unknown): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

async function readJson<T>(filePath: string): Promise<T> {
  return JSON.parse(await readFile(filePath, "utf8")) as T;
}

async function readTextDir(dir: string, stripExt?: string): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  if (!existsSync(dir)) return result;
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isFile()) continue;
    const key = stripExt && entry.name.endsWith(stripExt) ? entry.name.slice(0, -stripExt.length) : entry.name;
    result[key] = await readFile(path.join(dir, entry.name), "utf8");
  }
  return result;
}

async function readBinaryDir(root: string, current = root, acc: Record<string, Buffer> = {}): Promise<Record<string, Buffer>> {
  if (!existsSync(current)) return acc;
  const entries = await readdir(current, { withFileTypes: true });
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(current, entry.name);
    if (entry.isDirectory()) {
      await readBinaryDir(root, full, acc);
    } else if (entry.isFile()) {
      const rel = path.relative(root, full).split(path.sep).join("/");
      acc[rel] = await readFile(full);
    }
  }
  return acc;
}

/** Parse enabled module names from site/modules/index.ts (supports both @aihot/<name>/module and relative paths). */
async function detectEnabledModules(modulesIndexPath: string): Promise<string[]> {
  if (!existsSync(modulesIndexPath)) return [];
  const src = await readFile(modulesIndexPath, "utf8");
  const found = new Set<string>();
  const scopedRe = /from\s+["']@aihot\/([a-z0-9-]+)\/module["']/g;
  const relRe = /from\s+["'][^"']*\/modules\/([a-z0-9-]+)\/module(?:\.ts)?["']/g;
  let m: RegExpExecArray | null;
  while ((m = scopedRe.exec(src)) !== null) found.add(m[1]);
  while ((m = relRe.exec(src)) !== null) found.add(m[1]);
  return [...found].sort();
}

async function extractGitArchive(repoPath: string, ref: string, destDir: string): Promise<void> {
  // Use shell pipe free approach: write tar to temp file, then extract with tar.
  const tarFile = path.join(destDir, "..", `aihot-extract-${Date.now()}-${Math.random().toString(16).slice(2)}.tar`);
  try {
    await execFileAsync("git", ["-C", repoPath, "archive", "--format=tar", "-o", tarFile, ref, "site", "industry"]);
    await execFileAsync("tar", ["-xf", tarFile, "-C", destDir]);
  } finally {
    await rm(tarFile, { force: true });
  }
}

function extractSeoTemplates(seoTitles: {
  latestReport: (kind: "daily" | "weekly" | "monthly", date: string) => string;
  topic: (name: string, group: "company" | "field" | "genre", updated: string | null) => string;
}): SeoTemplates {
  const companyBase = seoTitles.topic("{name}", "company", null);
  const otherBase = seoTitles.topic("{name}", "field", null);
  const withUpdated = seoTitles.topic("{name}", "field", "{updated}");
  const updatedSuffix = withUpdated.startsWith(otherBase) ? withUpdated.slice(otherBase.length) : "（{updated}更新）";

  return {
    latestReport: {
      daily: seoTitles.latestReport("daily", "{date}"),
      weekly: seoTitles.latestReport("weekly", "{date}"),
      monthly: seoTitles.latestReport("monthly", "{date}"),
    },
    topic: {
      company: companyBase,
      other: otherBase,
      updatedSuffix,
    },
  };
}

export async function extractFromAihotRepo(options: ExtractOptions): Promise<SceneBundle> {
  let workDir = options.repoPath;
  let tempDir: string | null = null;

  try {
    if (options.ref) {
      tempDir = await mkdtemp(path.join(os.tmpdir(), "aihot-studio-extract-"));
      await extractGitArchive(options.repoPath, options.ref, tempDir);
      workDir = tempDir;
    }

    const siteDir = path.join(workDir, "site");
    const industryDir = path.join(workDir, "industry");

    // Append a unique query param only if importing same path repeatedly in one process.
    const cacheBust = `?extract=${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const loadMod = async (file: string) => import(`${pathToFileURL(file).href}${cacheBust}`);

    const [siteMod, modelsMod, taxMod, engMod, selMod, wordingMod] = await Promise.all([
      loadMod(path.join(siteDir, "site.ts")),
      loadMod(path.join(siteDir, "models.ts")),
      loadMod(path.join(industryDir, "taxonomy.ts")),
      loadMod(path.join(industryDir, "english.ts")),
      loadMod(path.join(industryDir, "selection.ts")),
      loadMod(path.join(industryDir, "wording.ts")),
    ]);

    const enabledModuleNames = await detectEnabledModules(path.join(siteDir, "modules", "index.ts"));
    const enabledModulesMap: Record<string, Record<string, unknown>> = {};
    for (const name of enabledModuleNames) {
      enabledModulesMap[name] = {};
    }

    const site: SiteConfig = {
      ENGLISH: siteMod.ENGLISH ? clonePlain<Record<string, unknown>>(siteMod.ENGLISH) : null,
      EDITION_TIMES: clonePlain(siteMod.EDITION_TIMES),
      SITE: clonePlain(siteMod.SITE),
      POLICY: clonePlain(siteMod.POLICY),
      NAV: clonePlain(siteMod.NAV),
      ITEM_COPY: clonePlain(siteMod.ITEM_COPY),
      ABOUT: clonePlain(siteMod.ABOUT),
      AGENT: clonePlain(siteMod.AGENT),
      REPORTS: clonePlain(siteMod.REPORTS),
      ALERTS: clonePlain(siteMod.ALERTS),
      SOURCE_DEFAULTS: clonePlain(siteMod.SOURCE_DEFAULTS),
      COMMUNITY_FEEDS: clonePlain(siteMod.COMMUNITY_FEEDS),
      CARDS: clonePlain(siteMod.CARDS),
      ACCESS: clonePlain(siteMod.ACCESS),
      DEPLOYMENT: clonePlain(siteMod.DEPLOYMENT),
      FEED_COPY: clonePlain(siteMod.FEED_COPY),
      PUBLIC_CATEGORIES: clonePlain(siteMod.PUBLIC_CATEGORIES),
      SEO_TITLES: {
        hot: String(siteMod.SEO_TITLES.hot),
        all: String(siteMod.SEO_TITLES.all),
        agent: String(siteMod.SEO_TITLES.agent),
        about: String(siteMod.SEO_TITLES.about),
        templates: extractSeoTemplates(siteMod.SEO_TITLES),
      },
    };

    const models: ModelsConfig = {
      PRESETS: clonePlain(modelsMod.PRESETS),
      DEFAULTS: clonePlain(modelsMod.DEFAULTS),
    };

    const rawGp = taxMod.GROUPING_PACK as {
      entities: Array<{ id: string; pattern: RegExp }>;
      productFamilies: string[];
      familyAliases?: Record<string, string>;
      ambiguousBareFamilies?: string[];
      hostSurfaces: RegExp[];
      benchmarks: Array<{ id: string; pattern: RegExp }>;
      researchOrgs: string[];
      rollingUrlPrefixes: string[];
    };

    const taxonomy: TaxonomyConfig = {
      CATEGORIES: clonePlain(taxMod.CATEGORIES),
      RELEASE: taxMod.RELEASE ? clonePlain(taxMod.RELEASE) : null,
      PLAIN_TERMS: clonePlain(taxMod.PLAIN_TERMS),
      ITEM_TYPES: clonePlain(taxMod.ITEM_TYPES),
      CATEGORY_TAGS: clonePlain(taxMod.CATEGORY_TAGS),
      TOPIC_TAGS: clonePlain(taxMod.TOPIC_TAGS),
      ENTITY_TAGS: clonePlain(taxMod.ENTITY_TAGS),
      TAG_SYNONYMS: clonePlain(taxMod.TAG_SYNONYMS),
      TAG_DISPLAY: clonePlain(taxMod.TAG_DISPLAY),
      ENTITIES: clonePlain(taxMod.ENTITIES),
      IDENTITY_LEXICON: (taxMod.IDENTITY_LEXICON as Array<{ id: string; name: string; patterns: RegExp[] }>).map((e) => ({
        id: e.id,
        name: e.name,
        patterns: e.patterns.map(toSerializedRegExp),
      })),
      PUBLISHER_DOMAINS: clonePlain(taxMod.PUBLISHER_DOMAINS),
      IDENTITY_CONTEXT_ALIASES: (taxMod.IDENTITY_CONTEXT_ALIASES as Array<{ entityId: string; pattern: RegExp }>).map((e) => ({
        entityId: e.entityId,
        pattern: toSerializedRegExp(e.pattern),
      })),
      GROUPING_PACK: {
        entities: rawGp.entities.map((e) => ({ id: e.id, pattern: toSerializedRegExp(e.pattern) })),
        productFamilies: clonePlain(rawGp.productFamilies),
        ...(rawGp.familyAliases ? { familyAliases: clonePlain(rawGp.familyAliases) } : {}),
        ...(rawGp.ambiguousBareFamilies ? { ambiguousBareFamilies: clonePlain(rawGp.ambiguousBareFamilies) } : {}),
        hostSurfaces: rawGp.hostSurfaces.map(toSerializedRegExp),
        benchmarks: rawGp.benchmarks.map((b) => ({ id: b.id, pattern: toSerializedRegExp(b.pattern) })),
        researchOrgs: clonePlain(rawGp.researchOrgs),
        rollingUrlPrefixes: clonePlain(rawGp.rollingUrlPrefixes),
      },
    };

    const english: EnglishConfig = {
      CATEGORY_EN: clonePlain(engMod.CATEGORY_EN),
      TAG_EN: clonePlain(engMod.TAG_EN),
      TOPIC_EN: clonePlain(engMod.TOPIC_EN),
      TOPIC_GROUP_EN: clonePlain(engMod.TOPIC_GROUP_EN),
      RELEASE_UNIT_EN: clonePlain(engMod.RELEASE_UNIT_EN),
    };

    const selection: SelectionConfig = clonePlain(selMod.SELECTION);

    const wording: WordingConfig = {
      rules: (wordingMod.READER_WORDING as ReadonlyArray<readonly [RegExp, string]>).map(([rx, instruction]) => ({
        pattern: toSerializedRegExp(rx),
        instruction,
      })),
    };

    const [changelog, topics, sources, prompts, pages, publicFiles, brandFiles] = await Promise.all([
      readJson<ChangelogConfig>(path.join(siteDir, "changelog.json")),
      readJson<TopicsConfig>(path.join(industryDir, "topics.json")),
      readJson<SourcesConfig>(path.join(industryDir, "sources.json")),
      readTextDir(path.join(industryDir, "prompts"), ".md"),
      readTextDir(path.join(siteDir, "pages")),
      readBinaryDir(path.join(siteDir, "public")),
      readBinaryDir(path.join(siteDir, "brand")),
    ]);

    const bundle: SceneBundle = {
      manifest: {
        sceneId: options.sceneId,
        domain: options.domain,
        engineVersion: options.engineVersion ?? "1.0.0",
        enabledModules: enabledModuleNames,
        ...(options.ref ? { sourceRef: options.ref } : {}),
      },
      site,
      models,
      changelog,
      taxonomy,
      english,
      topics,
      sources,
      selection,
      wording,
      modules: { enabled: enabledModulesMap },
      prompts,
      pages,
      publicFiles,
      brandFiles,
    };

    await writeBundleToDir(bundle, options.outDir);
    return bundle;
  } finally {
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true });
    }
  }
}
