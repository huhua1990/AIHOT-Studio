import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { ModuleMeta, SceneBundle } from "@aihot-studio/bundle-schema";
import { compileBundle } from "@aihot-studio/compiler";
import { validateBundle, type ValidationIssue } from "@aihot-studio/validator";

export interface SceneAuditInput {
  sceneId: string;
  bundle: SceneBundle;
}

export interface SceneAuditResult {
  sceneId: string;
  ok: boolean;
  previousEngineVersion: string;
  targetEngineVersion: string;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  incompatibleModules: string[];
  manifestHash: string | null;
  durationMs: number;
}

export interface CompatibilityAuditReport {
  targetEngineVersion: string;
  total: number;
  passed: number;
  failed: number;
  results: SceneAuditResult[];
  timestamp: string;
}

/** Dry-run validate and compile every scene against a candidate upstream engineVersion. */
export async function runCompatibilityAudit(
  scenes: SceneAuditInput[],
  targetEngineVersion: string,
  registry: Record<string, ModuleMeta>,
): Promise<CompatibilityAuditReport> {
  const results: SceneAuditResult[] = [];

  for (const item of scenes) {
    const started = performance.now();
    const cloned = structuredClone(item.bundle);
    const previousEngineVersion = cloned.manifest.engineVersion;
    cloned.manifest.engineVersion = targetEngineVersion;

    const validation = validateBundle(cloned, registry);
    const incompatibleModules = validation.errors
      .filter((e) => e.code === "UNKNOWN_MODULE" || e.code === "MODULE_MISSING_CONFIG" || e.code === "MODULE_CONFIG_TYPE")
      .map((e) => e.message);

    let manifestHash: string | null = null;
    const errors = [...validation.errors];

    if (validation.ok) {
      const tmp = await mkdtemp(path.join(os.tmpdir(), "aihot-studio-audit-"));
      try {
        const meta = await compileBundle(cloned, tmp, { registry });
        manifestHash = meta.manifestHash;
      } catch (err) {
        errors.push({
          level: "error",
          code: "COMPILE_ERROR",
          file: "compiler",
          message: err instanceof Error ? err.message : String(err),
        });
      } finally {
        await rm(tmp, { recursive: true, force: true });
      }
    }

    results.push({
      sceneId: item.sceneId,
      ok: errors.length === 0,
      previousEngineVersion,
      targetEngineVersion,
      errors,
      warnings: validation.warnings,
      incompatibleModules,
      manifestHash,
      durationMs: Math.round(performance.now() - started),
    });
  }

  const passed = results.filter((r) => r.ok).length;
  return {
    targetEngineVersion,
    total: results.length,
    passed,
    failed: results.length - passed,
    results,
    timestamp: new Date().toISOString(),
  };
}
