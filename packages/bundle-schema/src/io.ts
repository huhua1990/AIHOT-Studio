import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { stableStringify } from "./hash.ts";
import type {
  ChangelogConfig,
  EnglishConfig,
  ModuleMeta,
  ModulesConfig,
  SceneBundle,
  SceneManifest,
  SelectionConfig,
  SiteConfig,
  SourcesConfig,
  TaxonomyConfig,
  TopicsConfig,
  WordingConfig,
  ModelsConfig,
} from "./types.ts";

async function readJson<T>(filePath: string): Promise<T> {
  const text = await readFile(filePath, "utf8");
  return JSON.parse(text) as T;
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

export async function loadBundleFromDir(dir: string): Promise<SceneBundle> {
  const [
    manifest,
    site,
    models,
    changelog,
    taxonomy,
    english,
    topics,
    sources,
    selection,
    wording,
    modules,
    prompts,
    pages,
    publicFiles,
    brandFiles,
  ] = await Promise.all([
    readJson<SceneManifest>(path.join(dir, "manifest.json")),
    readJson<SiteConfig>(path.join(dir, "site.json")),
    readJson<ModelsConfig>(path.join(dir, "models.json")),
    readJson<ChangelogConfig>(path.join(dir, "changelog.json")),
    readJson<TaxonomyConfig>(path.join(dir, "taxonomy.json")),
    readJson<EnglishConfig>(path.join(dir, "english.json")),
    readJson<TopicsConfig>(path.join(dir, "topics.json")),
    readJson<SourcesConfig>(path.join(dir, "sources.json")),
    readJson<SelectionConfig>(path.join(dir, "selection.json")),
    readJson<WordingConfig>(path.join(dir, "wording.json")),
    readJson<ModulesConfig>(path.join(dir, "modules.json")),
    readTextDir(path.join(dir, "prompts"), ".md"),
    readTextDir(path.join(dir, "pages")),
    readBinaryDir(path.join(dir, "public")),
    readBinaryDir(path.join(dir, "brand")),
  ]);

  return {
    manifest,
    site,
    models,
    changelog,
    taxonomy,
    english,
    topics,
    sources,
    selection,
    wording,
    modules,
    prompts,
    pages,
    publicFiles,
    brandFiles,
  };
}

export async function writeBundleToDir(bundle: SceneBundle, dir: string): Promise<void> {
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });

  const jsonFiles: Record<string, unknown> = {
    "manifest.json": bundle.manifest,
    "site.json": bundle.site,
    "models.json": bundle.models,
    "changelog.json": bundle.changelog,
    "taxonomy.json": bundle.taxonomy,
    "english.json": bundle.english,
    "topics.json": bundle.topics,
    "sources.json": bundle.sources,
    "selection.json": bundle.selection,
    "wording.json": bundle.wording,
    "modules.json": bundle.modules,
  };

  for (const [name, data] of Object.entries(jsonFiles)) {
    await writeFile(path.join(dir, name), stableStringify(data), "utf8");
  }

  const promptsDir = path.join(dir, "prompts");
  await mkdir(promptsDir, { recursive: true });
  for (const name of Object.keys(bundle.prompts).sort()) {
    await writeFile(path.join(promptsDir, `${name}.md`), bundle.prompts[name], "utf8");
  }

  const pagesDir = path.join(dir, "pages");
  await mkdir(pagesDir, { recursive: true });
  for (const name of Object.keys(bundle.pages).sort()) {
    await writeFile(path.join(pagesDir, name), bundle.pages[name], "utf8");
  }

  for (const rel of Object.keys(bundle.publicFiles).sort()) {
    const dest = path.join(dir, "public", rel);
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, bundle.publicFiles[rel]);
  }

  for (const rel of Object.keys(bundle.brandFiles).sort()) {
    const dest = path.join(dir, "brand", rel);
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, bundle.brandFiles[rel]);
  }
}

export async function loadModuleRegistry(registryDir: string): Promise<Record<string, ModuleMeta>> {
  const registry: Record<string, ModuleMeta> = {};
  if (!existsSync(registryDir)) return registry;
  const entries = await readdir(registryDir, { withFileTypes: true });
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isDirectory()) continue;
    const metaPath = path.join(registryDir, entry.name, "module-meta.json");
    if (!existsSync(metaPath)) continue;
    const meta = await readJson<ModuleMeta>(metaPath);
    registry[meta.name] = meta;
  }
  return registry;
}
