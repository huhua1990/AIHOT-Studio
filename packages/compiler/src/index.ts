import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  computeDirHashes,
  computeManifestHash,
  stableStringify,
  type ModuleMeta,
  type ReleaseMeta,
  type SceneBundle,
} from "@aihot-studio/bundle-schema";
import {
  renderEnglishTs,
  renderIndustryPackageJson,
  renderIndustryTsconfig,
  renderSelectionTs,
  renderTaxonomyTs,
  renderWordingTs,
} from "./render-industry.ts";
import {
  renderModelsTs,
  renderSiteModulesConfigTs,
  renderSiteModulesIndexTs,
  renderSiteModulesServerTs,
  renderSiteModulesWebTs,
  renderSitePackageJson,
  renderSiteTs,
  renderSiteTsconfig,
} from "./render-site.ts";

export interface CompileOptions {
  registry?: Record<string, ModuleMeta>;
}

export async function compileBundle(
  bundle: SceneBundle,
  outDir: string,
  options: CompileOptions = {},
): Promise<ReleaseMeta> {
  const registry = options.registry ?? {};
  const enabledNames = Object.keys(bundle.modules.enabled ?? {}).sort();
  const enabledMeta: ModuleMeta[] = [];
  for (const name of enabledNames) {
    const meta = registry[name];
    if (!meta) {
      throw new Error(`Cannot compile bundle: module "${name}" not found in registry`);
    }
    enabledMeta.push(meta);
  }

  await rm(outDir, { recursive: true, force: true });
  const siteDir = path.join(outDir, "site");
  const siteModulesDir = path.join(siteDir, "modules");
  const industryDir = path.join(outDir, "industry");
  const promptsDir = path.join(industryDir, "prompts");

  await mkdir(siteModulesDir, { recursive: true });
  await mkdir(promptsDir, { recursive: true });

  // Render site/
  await Promise.all([
    writeFile(path.join(siteDir, "package.json"), renderSitePackageJson(enabledMeta), "utf8"),
    writeFile(path.join(siteDir, "tsconfig.json"), renderSiteTsconfig(), "utf8"),
    writeFile(path.join(siteDir, "site.ts"), renderSiteTs(bundle), "utf8"),
    writeFile(path.join(siteDir, "models.ts"), renderModelsTs(bundle), "utf8"),
    writeFile(path.join(siteDir, "changelog.json"), stableStringify(bundle.changelog), "utf8"),
    writeFile(path.join(siteModulesDir, "index.ts"), renderSiteModulesIndexTs(enabledMeta), "utf8"),
    writeFile(path.join(siteModulesDir, "server.ts"), renderSiteModulesServerTs(enabledMeta), "utf8"),
    writeFile(path.join(siteModulesDir, "web.ts"), renderSiteModulesWebTs(enabledMeta), "utf8"),
    writeFile(path.join(siteModulesDir, "config.ts"), renderSiteModulesConfigTs(bundle), "utf8"),
  ]);

  for (const name of Object.keys(bundle.pages).sort()) {
    const dest = path.join(siteDir, "pages", name);
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, bundle.pages[name], "utf8");
  }

  for (const rel of Object.keys(bundle.publicFiles).sort()) {
    const dest = path.join(siteDir, "public", rel);
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, bundle.publicFiles[rel]);
  }

  for (const rel of Object.keys(bundle.brandFiles).sort()) {
    const dest = path.join(siteDir, "brand", rel);
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, bundle.brandFiles[rel]);
  }

  // Render industry/
  await Promise.all([
    writeFile(path.join(industryDir, "package.json"), renderIndustryPackageJson(), "utf8"),
    writeFile(path.join(industryDir, "tsconfig.json"), renderIndustryTsconfig(), "utf8"),
    writeFile(path.join(industryDir, "taxonomy.ts"), renderTaxonomyTs(bundle), "utf8"),
    writeFile(path.join(industryDir, "english.ts"), renderEnglishTs(bundle), "utf8"),
    writeFile(path.join(industryDir, "selection.ts"), renderSelectionTs(bundle), "utf8"),
    writeFile(path.join(industryDir, "wording.ts"), renderWordingTs(bundle), "utf8"),
    writeFile(path.join(industryDir, "topics.json"), stableStringify(bundle.topics), "utf8"),
    writeFile(path.join(industryDir, "sources.json"), stableStringify(bundle.sources), "utf8"),
  ]);

  for (const name of Object.keys(bundle.prompts).sort()) {
    await writeFile(path.join(promptsDir, `${name}.md`), bundle.prompts[name], "utf8");
  }

  // Compute deterministic per-file hashes and aggregate manifestHash
  const files = await computeDirHashes(outDir, new Set([".release-meta.json"]));
  const manifestHash = computeManifestHash(files);

  const meta: ReleaseMeta = {
    sceneId: bundle.manifest.sceneId,
    engineVersion: bundle.manifest.engineVersion,
    manifestHash,
    enabledModules: enabledNames,
    files,
  };

  await writeFile(path.join(outDir, ".release-meta.json"), stableStringify(meta), "utf8");
  return meta;
}
