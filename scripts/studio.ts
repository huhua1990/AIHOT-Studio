#!/usr/bin/env node
import path from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { loadBundleFromDir, loadModuleRegistry } from "@aihot-studio/bundle-schema";
import { compileBundle } from "@aihot-studio/compiler";
import { extractFromAihotRepo } from "@aihot-studio/extractor";
import { validateBundle } from "@aihot-studio/validator";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_REGISTRY_DIR = path.join(REPO_ROOT, "registry", "modules");

function printHelp(): void {
  console.log(`AIHOT-Studio CLI (Phase 1)

Usage:
  node scripts/studio.ts extract --repo <path> [--ref <git-ref>] --scene <id> --domain <host> --out <bundle-dir> [--engine-version <ver>]
  node scripts/studio.ts validate --bundle <bundle-dir> [--registry <dir>]
  node scripts/studio.ts compile --bundle <bundle-dir> --out <compiled-dir> [--registry <dir>]

Options:
  --help   Show this help message
`);
}

async function main(): Promise<void> {
  const [command, ...rest] = process.argv.slice(2);
  if (!command || command === "--help" || command === "-h") {
    printHelp();
    process.exit(command ? 0 : 1);
  }

  if (command === "extract") {
    const { values } = parseArgs({
      args: rest,
      options: {
        repo: { type: "string" },
        ref: { type: "string" },
        scene: { type: "string" },
        domain: { type: "string" },
        out: { type: "string" },
        "engine-version": { type: "string" },
      },
    });
    if (!values.repo || !values.scene || !values.domain || !values.out) {
      console.error("extract requires --repo, --scene, --domain, and --out");
      process.exit(1);
    }
    const bundle = await extractFromAihotRepo({
      repoPath: path.resolve(values.repo),
      ref: values.ref,
      sceneId: values.scene,
      domain: values.domain,
      engineVersion: values["engine-version"] ?? "1.0.0",
      outDir: path.resolve(values.out),
    });
    console.log(
      `Extracted scene "${bundle.manifest.sceneId}" (ref=${bundle.manifest.sourceRef ?? "worktree"}) to ${path.resolve(values.out)} ` +
        `[prompts=${Object.keys(bundle.prompts).length}, sources=${bundle.sources.sources.length}, modules=${bundle.manifest.enabledModules.join(",") || "none"}]`,
    );
    return;
  }

  if (command === "validate") {
    const { values } = parseArgs({
      args: rest,
      options: {
        bundle: { type: "string" },
        registry: { type: "string" },
      },
    });
    if (!values.bundle) {
      console.error("validate requires --bundle");
      process.exit(1);
    }
    const [bundle, registry] = await Promise.all([
      loadBundleFromDir(path.resolve(values.bundle)),
      loadModuleRegistry(path.resolve(values.registry ?? DEFAULT_REGISTRY_DIR)),
    ]);
    const report = validateBundle(bundle, registry);
    for (const issue of report.errors) {
      console.error(`[ERROR] ${issue.file} (${issue.code}): ${issue.message}`);
    }
    for (const issue of report.warnings) {
      console.warn(`[WARN]  ${issue.file} (${issue.code}): ${issue.message}`);
    }
    console.log(`Validation ${report.ok ? "PASSED" : "FAILED"}: ${report.errors.length} error(s), ${report.warnings.length} warning(s)`);
    process.exit(report.ok ? 0 : 1);
  }

  if (command === "compile") {
    const { values } = parseArgs({
      args: rest,
      options: {
        bundle: { type: "string" },
        out: { type: "string" },
        registry: { type: "string" },
      },
    });
    if (!values.bundle || !values.out) {
      console.error("compile requires --bundle and --out");
      process.exit(1);
    }
    const [bundle, registry] = await Promise.all([
      loadBundleFromDir(path.resolve(values.bundle)),
      loadModuleRegistry(path.resolve(values.registry ?? DEFAULT_REGISTRY_DIR)),
    ]);
    const report = validateBundle(bundle, registry);
    if (!report.ok) {
      for (const issue of report.errors) {
        console.error(`[ERROR] ${issue.file} (${issue.code}): ${issue.message}`);
      }
      process.exit(1);
    }
    const meta = await compileBundle(bundle, path.resolve(values.out), { registry });
    console.log(
      `Compiled scene "${meta.sceneId}" to ${path.resolve(values.out)} ` +
        `[files=${Object.keys(meta.files).length}, modules=${meta.enabledModules.join(",") || "none"}, hash=${meta.manifestHash}]`,
    );
    return;
  }

  console.error(`Unknown command: ${command}`);
  printHelp();
  process.exit(1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
