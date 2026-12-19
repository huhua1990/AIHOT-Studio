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

function escapeXml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function defaultLogoTsx(): string {
  return `// Auto-generated default brand wordmark & ring loader for AIHOT Studio scenes.
import { SITE } from "../site.ts";

export function Wordmark({ size = 24, className = "", title = SITE.name }: { size?: number; className?: string; title?: string }) {
  return (
    <span className={\`inline-flex items-center font-black leading-none tracking-[-0.03em] \${className}\`} style={{ fontSize: Math.round(size * 0.92) }} aria-label={title} role="img">
      <span aria-hidden="true" className="mr-[0.3em] inline-block size-[0.42em] rounded-full bg-accent" />
      <span aria-hidden="true">{SITE.name}</span>
    </span>
  );
}

/** A ring with a dot; spinning, it is the loader. */
export function RingMark({ className = "", spinning = false }: { className?: string; spinning?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <g style={spinning ? { transformOrigin: "12px 12px", animation: "spin-slow 1.1s linear infinite" } : undefined}>
        <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeDasharray="42 15" />
      </g>
      <circle cx="12" cy="12" r="2.6" fill="currentColor" />
    </svg>
  );
}
`;
}

function defaultNameplateSvg(label: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 120" width="640" height="120">
  <text x="320" y="84" text-anchor="middle" font-family="'Noto Serif SC', 'Songti SC', Georgia, serif" font-size="68" font-weight="900" letter-spacing="8" fill="currentColor">${escapeXml(label)}</text>
</svg>
`;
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

  // Ensure mandatory @aihot/web compile-time brand assets exist for blueprints/templates/AI scenes.
  const subjectLabel = (bundle.site.SITE.subject || bundle.site.SITE.name || "HOT").trim();
  const fallbackBrandAssets: Record<string, string> = {
    "Logo.tsx": defaultLogoTsx(),
    "nameplates/daily.svg": defaultNameplateSvg(`${subjectLabel}日报`),
    "nameplates/weekly.svg": defaultNameplateSvg(`${subjectLabel}周报`),
    "nameplates/monthly.svg": defaultNameplateSvg(`${subjectLabel}月报`),
    "nameplates/archive.svg": defaultNameplateSvg(`${subjectLabel}归档`),
    "nameplates/index.json": `${JSON.stringify(
      {
        daily: "0 0 640 120",
        weekly: "0 0 640 120",
        monthly: "0 0 640 120",
        archive: "0 0 640 120",
      },
      null,
      2,
    )}\n`,
  };
  for (const [rel, content] of Object.entries(fallbackBrandAssets)) {
    if (!(rel in bundle.brandFiles)) {
      const dest = path.join(siteDir, "brand", rel);
      await mkdir(path.dirname(dest), { recursive: true });
      await writeFile(dest, content, "utf8");
    }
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
