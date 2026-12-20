import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { loadModuleRegistry, type ModuleMeta } from "@aihot-studio/bundle-schema";
import { validateBundle } from "@aihot-studio/validator";
import type { BlueprintMeta, BlueprintSector } from "./blueprints.ts";
import { deserializeBundle, type SerializedSceneBundle } from "./store/types.ts";

const execFileAsync = promisify(execFile);

const SAFE_ID_RE = /^[a-z0-9][a-z0-9-]*$/;
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

export interface ModuleInstallMeta {
  origin: "builtin" | "community";
  installedAt?: string;
  gitUrl?: string;
  gitRef?: string;
  subDir?: string;
}

export interface EnrichedModuleMeta extends ModuleMeta {
  origin: "builtin" | "community";
  usedByScenes: string[];
  installedAt?: string;
  gitUrl?: string;
  gitRef?: string;
  subDir?: string;
}

export interface CommunityBlueprintRecord {
  meta: BlueprintMeta & {
    origin: "community";
    createdAt: string;
    sourceUrl?: string;
    savedFromSceneId?: string;
  };
  bundle: SerializedSceneBundle;
}

export class MarketplaceError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

async function writeJsonAtomic(filePath: string, data: unknown): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
  await writeFile(tmp, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  await rename(tmp, filePath);
}

function communityModulesDir(dataDir: string): string {
  return path.join(path.resolve(dataDir), "community", "modules");
}

function communityBlueprintsDir(dataDir: string): string {
  return path.join(path.resolve(dataDir), "community", "blueprints");
}

function assertSafeSubDir(rootDir: string, subDir: string): string {
  const cleaned = subDir.trim();
  if (!cleaned) return rootDir;
  if (path.isAbsolute(cleaned) || cleaned.split(/[\\/]+/).includes("..")) {
    throw new MarketplaceError("子目录路径非法，不允许包含 .. 或绝对路径");
  }
  const resolved = path.resolve(rootDir, cleaned);
  const rel = path.relative(path.resolve(rootDir), resolved);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new MarketplaceError("子目录路径越界");
  }
  return resolved;
}

export function validateModuleMeta(raw: unknown): ModuleMeta {
  if (!raw || typeof raw !== "object") {
    throw new MarketplaceError("module-meta.json 必须是 JSON 对象");
  }
  const obj = raw as Record<string, unknown>;
  const name = typeof obj.name === "string" ? obj.name.trim() : "";
  if (!SAFE_ID_RE.test(name)) {
    throw new MarketplaceError("模块标识 name 必须匹配 /^[a-z0-9][a-z0-9-]*$/");
  }
  const packageName = typeof obj.packageName === "string" ? obj.packageName.trim() : "";
  if (!packageName) {
    throw new MarketplaceError("缺少有效的 packageName");
  }
  const version = typeof obj.version === "string" ? obj.version.trim() : "";
  if (!SEMVER_RE.test(version)) {
    throw new MarketplaceError("版本号 version 必须为合法 semver（如 1.0.0）");
  }
  const displayName = typeof obj.displayName === "string" ? obj.displayName.trim() : "";
  if (!displayName) {
    throw new MarketplaceError("缺少模块显示名称 displayName");
  }
  const description = typeof obj.description === "string" ? obj.description.trim() : "";
  if (!description) {
    throw new MarketplaceError("缺少模块描述 description");
  }
  const engineCompat = typeof obj.engineCompat === "string" ? obj.engineCompat.trim() : "";
  if (!engineCompat) {
    throw new MarketplaceError("缺少引擎兼容范围 engineCompat");
  }
  if (!obj.entries || typeof obj.entries !== "object") {
    throw new MarketplaceError("缺少 entries 对象（需包含 module / server / web 入口）");
  }
  const entries = obj.entries as Record<string, unknown>;
  if (typeof entries.module !== "string" && typeof entries.server !== "string" && typeof entries.web !== "string") {
    throw new MarketplaceError("entries 至少需声明 module、server 或 web 之一");
  }
  const exportsObj = (obj.exports && typeof obj.exports === "object" ? obj.exports : {}) as Record<string, string>;
  const envKeys = Array.isArray(obj.envKeys) ? obj.envKeys.filter((k): k is string => typeof k === "string") : [];
  const rawSchema = (obj.configSchema && typeof obj.configSchema === "object"
    ? obj.configSchema
    : { type: "object", properties: {}, required: [] }) as Record<string, unknown>;

  return {
    name,
    packageName,
    version,
    displayName,
    description,
    engineCompat,
    entries: {
      ...(typeof entries.module === "string" ? { module: entries.module } : {}),
      ...(typeof entries.server === "string" ? { server: entries.server } : {}),
      ...(typeof entries.web === "string" ? { web: entries.web } : {}),
    },
    exports: exportsObj,
    envKeys,
    configSchema: {
      type: "object",
      properties: (rawSchema.properties && typeof rawSchema.properties === "object"
        ? rawSchema.properties
        : {}) as ModuleMeta["configSchema"]["properties"],
      required: Array.isArray(rawSchema.required)
        ? rawSchema.required.filter((k): k is string => typeof k === "string")
        : [],
    },
  };
}

async function readCommunityModulesWithMeta(
  dataDir: string,
): Promise<Array<{ meta: ModuleMeta; install: ModuleInstallMeta }>> {
  const dir = communityModulesDir(dataDir);
  if (!existsSync(dir)) return [];
  const entries = await readdir(dir, { withFileTypes: true });
  const out: Array<{ meta: ModuleMeta; install: ModuleInstallMeta }> = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !SAFE_ID_RE.test(entry.name)) continue;
    const metaPath = path.join(dir, entry.name, "module-meta.json");
    if (!existsSync(metaPath)) continue;
    try {
      const raw = JSON.parse(await readFile(metaPath, "utf8")) as unknown;
      const meta = validateModuleMeta(raw);
      let install: ModuleInstallMeta = { origin: "community" };
      const installPath = path.join(dir, entry.name, "install-meta.json");
      if (existsSync(installPath)) {
        const parsed = JSON.parse(await readFile(installPath, "utf8")) as Partial<ModuleInstallMeta>;
        install = { ...install, ...parsed, origin: "community" };
      }
      out.push({ meta, install });
    } catch {
      // Ignore malformed community module directory so control plane keeps working.
    }
  }
  return out;
}

export async function loadMergedModuleRegistry(
  builtinRegistryDir: string,
  dataDir: string,
): Promise<Record<string, ModuleMeta>> {
  const builtin = await loadModuleRegistry(builtinRegistryDir);
  const community = await readCommunityModulesWithMeta(dataDir);
  const merged: Record<string, ModuleMeta> = { ...builtin };
  for (const item of community) {
    if (!(item.meta.name in builtin)) {
      merged[item.meta.name] = item.meta;
    }
  }
  return merged;
}

export async function listEnrichedModules(
  builtinRegistryDir: string,
  dataDir: string,
  scenesWithModules: Array<{ id: string; enabledModules: string[] }>,
): Promise<EnrichedModuleMeta[]> {
  const builtin = await loadModuleRegistry(builtinRegistryDir);
  const community = await readCommunityModulesWithMeta(dataDir);

  const usageMap = new Map<string, string[]>();
  for (const scene of scenesWithModules) {
    for (const modName of scene.enabledModules) {
      const list = usageMap.get(modName) ?? [];
      list.push(scene.id);
      usageMap.set(modName, list);
    }
  }

  const out: EnrichedModuleMeta[] = Object.values(builtin).map((m) => ({
    ...m,
    origin: "builtin",
    usedByScenes: usageMap.get(m.name) ?? [],
  }));

  for (const item of community) {
    if (item.meta.name in builtin) continue;
    out.push({
      ...item.meta,
      origin: "community",
      usedByScenes: usageMap.get(item.meta.name) ?? [],
      ...(item.install.installedAt ? { installedAt: item.install.installedAt } : {}),
      ...(item.install.gitUrl ? { gitUrl: item.install.gitUrl } : {}),
      ...(item.install.gitRef ? { gitRef: item.install.gitRef } : {}),
      ...(item.install.subDir ? { subDir: item.install.subDir } : {}),
    });
  }

  return out.sort((a, b) => {
    if (a.origin !== b.origin) return a.origin === "builtin" ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

export async function installCommunityModuleFromJson(
  dataDir: string,
  builtinRegistryDir: string,
  rawMeta: unknown,
  extra: { gitUrl?: string; gitRef?: string; subDir?: string } = {},
): Promise<EnrichedModuleMeta> {
  const meta = validateModuleMeta(rawMeta);
  const builtin = await loadModuleRegistry(builtinRegistryDir);
  if (meta.name in builtin) {
    throw new MarketplaceError(`无法覆盖官方内置模块「${meta.name}」`, 409);
  }

  const targetDir = path.join(communityModulesDir(dataDir), meta.name);
  const now = new Date().toISOString();
  const installMeta: ModuleInstallMeta = {
    origin: "community",
    installedAt: now,
    ...(extra.gitUrl ? { gitUrl: extra.gitUrl } : {}),
    ...(extra.gitRef ? { gitRef: extra.gitRef } : {}),
    ...(extra.subDir ? { subDir: extra.subDir } : {}),
  };

  await writeJsonAtomic(path.join(targetDir, "module-meta.json"), meta);
  await writeJsonAtomic(path.join(targetDir, "install-meta.json"), installMeta);

  return {
    ...meta,
    origin: "community",
    usedByScenes: [],
    installedAt: now,
    ...(extra.gitUrl ? { gitUrl: extra.gitUrl } : {}),
    ...(extra.gitRef ? { gitRef: extra.gitRef } : {}),
    ...(extra.subDir ? { subDir: extra.subDir } : {}),
  };
}

export async function installCommunityModuleFromGit(
  dataDir: string,
  builtinRegistryDir: string,
  opts: { gitUrl: string; ref?: string; subDir?: string },
): Promise<EnrichedModuleMeta> {
  const gitUrl = opts.gitUrl.trim();
  if (!/^(https?|file):\/\//i.test(gitUrl)) {
    throw new MarketplaceError("仅支持 https://、http:// 或 file:// Git 仓库地址");
  }
  const ref = opts.ref?.trim() || "";
  const subDir = opts.subDir?.trim() || "";

  const tmp = await mkdtemp(path.join(os.tmpdir(), "aihot-studio-plugin-"));
  const cloneDir = path.join(tmp, "repo");
  try {
    const args = ["clone"];
    if (!gitUrl.toLowerCase().startsWith("file://")) {
      args.push("--depth", "1");
    }
    if (ref) {
      args.push("--branch", ref);
    }
    args.push(gitUrl, cloneDir);
    await execFileAsync("git", args, { timeout: 30_000 });

    const targetDir = assertSafeSubDir(cloneDir, subDir);
    const metaPath = path.join(targetDir, "module-meta.json");
    if (!existsSync(metaPath)) {
      throw new MarketplaceError(
        subDir ? `在子目录「${subDir}」中未找到 module-meta.json` : "仓库根目录未找到 module-meta.json",
      );
    }
    const rawMeta = JSON.parse(await readFile(metaPath, "utf8")) as unknown;
    return await installCommunityModuleFromJson(dataDir, builtinRegistryDir, rawMeta, {
      gitUrl,
      ...(ref ? { gitRef: ref } : {}),
      ...(subDir ? { subDir } : {}),
    });
  } catch (err) {
    if (err instanceof MarketplaceError) throw err;
    throw new MarketplaceError(`拉取或解析插件仓库失败：${err instanceof Error ? err.message : String(err)}`);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

export async function uninstallCommunityModule(
  dataDir: string,
  builtinRegistryDir: string,
  name: string,
  usedByScenes: string[],
): Promise<void> {
  if (!SAFE_ID_RE.test(name)) {
    throw new MarketplaceError("无效的模块标识");
  }
  const builtin = await loadModuleRegistry(builtinRegistryDir);
  if (name in builtin) {
    throw new MarketplaceError(`官方内置模块「${name}」不可卸载`, 400);
  }
  const targetDir = path.join(communityModulesDir(dataDir), name);
  if (!existsSync(targetDir)) {
    throw new MarketplaceError(`社区模块「${name}」不存在`, 404);
  }
  if (usedByScenes.length > 0) {
    throw new MarketplaceError(
      `模块「${name}」正在被场景（${usedByScenes.join("、")}）引用，请先在这些场景中停用后再卸载`,
      409,
    );
  }
  await rm(targetDir, { recursive: true, force: true });
}

// ── Community Blueprints ──────────────────────────────────────────────────────

export async function listCommunityBlueprints(dataDir: string): Promise<CommunityBlueprintRecord[]> {
  const dir = communityBlueprintsDir(dataDir);
  if (!existsSync(dir)) return [];
  const entries = await readdir(dir, { withFileTypes: true });
  const out: CommunityBlueprintRecord[] = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
    try {
      const rec = JSON.parse(await readFile(path.join(dir, entry.name), "utf8")) as CommunityBlueprintRecord;
      if (rec?.meta?.id && rec?.bundle) {
        out.push(rec);
      }
    } catch {
      // Ignore corrupt blueprint file.
    }
  }
  return out.sort((a, b) => b.meta.createdAt.localeCompare(a.meta.createdAt));
}

export async function getCommunityBlueprint(
  dataDir: string,
  id: string,
): Promise<CommunityBlueprintRecord | null> {
  if (!SAFE_ID_RE.test(id)) return null;
  const file = path.join(communityBlueprintsDir(dataDir), `${id}.json`);
  if (!existsSync(file)) return null;
  return JSON.parse(await readFile(file, "utf8")) as CommunityBlueprintRecord;
}

export async function saveCommunityBlueprint(
  dataDir: string,
  params: {
    id?: string;
    name: string;
    sector?: BlueprintSector;
    tagline?: string;
    description?: string;
    accent?: "teal" | "emerald" | "amber" | "vermilion";
    sourceUrl?: string;
    savedFromSceneId?: string;
    bundle: SerializedSceneBundle;
  },
  registry: Record<string, ModuleMeta>,
  reservedIds: Set<string>,
): Promise<CommunityBlueprintRecord> {
  const rawName = params.name.trim();
  if (!rawName) {
    throw new MarketplaceError("蓝图名称不能为空");
  }
  const baseId = (params.id?.trim() || rawName)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  const id = baseId && SAFE_ID_RE.test(baseId) ? baseId : `bp-${Date.now().toString(36)}`;
  if (reservedIds.has(id)) {
    throw new MarketplaceError(`无法覆盖官方内置蓝图「${id}」，请更换标识或名称`, 409);
  }

  const deserialized = deserializeBundle(params.bundle);
  const validation = validateBundle(deserialized, registry);
  if (!validation.ok) {
    const firstErr = validation.errors[0];
    throw new MarketplaceError(`蓝图校验未通过：${firstErr ? `${firstErr.file}: ${firstErr.message}` : "存在格式错误"}`);
  }

  const categories = (params.bundle.taxonomy?.CATEGORIES ?? []).map((c) => c.label || c.key).slice(0, 6);
  const now = new Date().toISOString();
  const record: CommunityBlueprintRecord = {
    meta: {
      id,
      name: rawName,
      defaultSceneId: params.bundle.manifest?.sceneId || id,
      subject: params.bundle.site?.SITE?.subject || rawName,
      sector: params.sector ?? "tech",
      tagline: params.tagline?.trim() || params.bundle.site?.SITE?.homeTitle || rawName,
      description: params.description?.trim() || params.bundle.site?.SITE?.description || "社区共享场景蓝图",
      categories,
      sourceCount: params.bundle.sources?.sources?.length ?? 0,
      promptCount: Object.keys(params.bundle.prompts ?? {}).length,
      accent: params.accent ?? "emerald",
      origin: "community",
      createdAt: now,
      ...(params.sourceUrl ? { sourceUrl: params.sourceUrl } : {}),
      ...(params.savedFromSceneId ? { savedFromSceneId: params.savedFromSceneId } : {}),
    },
    bundle: params.bundle,
  };

  await writeJsonAtomic(path.join(communityBlueprintsDir(dataDir), `${id}.json`), record);
  return record;
}

export async function installCommunityBlueprintFromUrl(
  dataDir: string,
  url: string,
  registry: Record<string, ModuleMeta>,
  reservedIds: Set<string>,
  fetchImpl: typeof fetch = fetch,
): Promise<CommunityBlueprintRecord> {
  const cleanUrl = url.trim();
  if (!/^https?:\/\//i.test(cleanUrl)) {
    throw new MarketplaceError("蓝图 URL 必须以 http:// 或 https:// 开头");
  }
  const res = await fetchImpl(cleanUrl, {
    method: "GET",
    headers: { Accept: "application/json,*/*" },
  });
  if (!res.ok) {
    throw new MarketplaceError(`下载蓝图失败（HTTP ${res.status}）`);
  }
  const raw = (await res.json()) as {
    name?: string;
    id?: string;
    tagline?: string;
    description?: string;
    meta?: { name?: string; id?: string; tagline?: string; description?: string };
    bundle?: SerializedSceneBundle;
  };
  const bundle = raw.bundle ?? (raw as unknown as SerializedSceneBundle);
  if (!bundle?.manifest || !bundle?.site) {
    throw new MarketplaceError("远程 JSON 不是有效的 AIHOT Studio 场景蓝图包");
  }
  return saveCommunityBlueprint(
    dataDir,
    {
      id: raw.id ?? raw.meta?.id,
      name: raw.name ?? raw.meta?.name ?? bundle.site.SITE.name ?? "社区蓝图",
      tagline: raw.tagline ?? raw.meta?.tagline,
      description: raw.description ?? raw.meta?.description,
      sourceUrl: cleanUrl,
      bundle,
    },
    registry,
    reservedIds,
  );
}

export async function deleteCommunityBlueprint(
  dataDir: string,
  id: string,
  reservedIds: Set<string>,
): Promise<void> {
  if (!SAFE_ID_RE.test(id)) {
    throw new MarketplaceError("无效的蓝图标识");
  }
  if (reservedIds.has(id)) {
    throw new MarketplaceError(`官方内置蓝图「${id}」不可删除`, 400);
  }
  const file = path.join(communityBlueprintsDir(dataDir), `${id}.json`);
  if (!existsSync(file)) {
    throw new MarketplaceError(`社区蓝图「${id}」不存在`, 404);
  }
  await rm(file, { force: true });
}
