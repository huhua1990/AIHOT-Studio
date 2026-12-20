import { useCallback, useEffect, useMemo, useState } from "react";
import { studioApi, type BlueprintMeta, type BlueprintSector, type ModuleMeta } from "../api.ts";
import { IconPlus, IconPuzzle, IconSpark, InfoTip } from "./ui.tsx";

export interface ModuleCatalogProps {
  modules: ModuleMeta[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
  onCreateFromBlueprint: (blueprintId: string) => void;
}

type CatalogTab = "modules" | "blueprints";
type SectorFilter = "all" | BlueprintSector | "community";
type InstallTarget = "module" | "blueprint";
type ModuleInstallMode = "git" | "json";
type BlueprintInstallMode = "url" | "json";

const SECTOR_META: Record<SectorFilter, string> = {
  all: "全部",
  tech: "科技开发",
  business: "商业政经",
  industry: "产业消费",
  culture: "文娱生活",
  community: "社区蓝图",
};

const ACCENT_BADGE: Record<BlueprintMeta["accent"], string> = {
  teal: "badge-teal",
  emerald: "badge-L1",
  amber: "badge-L2",
  vermilion: "badge-L3",
};

export function ModuleCatalog({ modules, onRefresh, onNotify, onCreateFromBlueprint }: ModuleCatalogProps) {
  const [tab, setTab] = useState<CatalogTab>("modules");
  const [sectorFilter, setSectorFilter] = useState<SectorFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [blueprints, setBlueprints] = useState<BlueprintMeta[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Install modal state
  const [installOpen, setInstallOpen] = useState(false);
  const [installTarget, setInstallTarget] = useState<InstallTarget>("module");
  const [modMode, setModMode] = useState<ModuleInstallMode>("git");
  const [gitUrl, setGitUrl] = useState("");
  const [gitRef, setGitRef] = useState("");
  const [subDir, setSubDir] = useState("");
  const [modJson, setModJson] = useState("");

  const [bpMode, setBpMode] = useState<BlueprintInstallMode>("url");
  const [bpUrl, setBpUrl] = useState("");
  const [bpName, setBpName] = useState("");
  const [bpDesc, setBpDesc] = useState("");
  const [bpJson, setBpJson] = useState("");
  const [installing, setInstalling] = useState(false);

  const loadBlueprints = useCallback(async () => {
    try {
      const res = await studioApi.listBlueprints();
      setBlueprints(res.blueprints);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadBlueprints();
  }, [loadBlueprints]);

  const filteredModules = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return modules;
    return modules.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.displayName.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q),
    );
  }, [modules, searchQuery]);

  const sectorCounts = useMemo(() => {
    const counts: Record<SectorFilter, number> = {
      all: blueprints.length,
      tech: 0,
      business: 0,
      industry: 0,
      culture: 0,
      community: 0,
    };
    for (const bp of blueprints) {
      if (bp.origin === "community") counts.community += 1;
      if (bp.sector && bp.sector in counts) counts[bp.sector] += 1;
    }
    return counts;
  }, [blueprints]);

  const filteredBlueprints = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return blueprints.filter((bp) => {
      if (sectorFilter === "community") {
        if (bp.origin !== "community") return false;
      } else if (sectorFilter !== "all" && bp.sector !== sectorFilter) {
        return false;
      }
      if (!q) return true;
      return (
        bp.id.toLowerCase().includes(q) ||
        bp.name.toLowerCase().includes(q) ||
        bp.subject.toLowerCase().includes(q) ||
        bp.description.toLowerCase().includes(q) ||
        bp.categories.some((c) => c.toLowerCase().includes(q))
      );
    });
  }, [blueprints, sectorFilter, searchQuery]);

  function openInstallModal(target: InstallTarget) {
    setInstallTarget(target);
    setInstallOpen(true);
  }

  async function handleInstall(e: React.FormEvent) {
    e.preventDefault();
    setInstalling(true);
    try {
      if (installTarget === "module") {
        if (modMode === "git") {
          const res = await studioApi.installModule({
            mode: "git",
            gitUrl: gitUrl.trim(),
            ...(gitRef.trim() ? { ref: gitRef.trim() } : {}),
            ...(subDir.trim() ? { subDir: subDir.trim() } : {}),
          });
          onNotify(`已安装社区插件「${res.module.displayName}」`);
        } else {
          let parsed: unknown;
          try {
            parsed = JSON.parse(modJson);
          } catch {
            throw new Error("module-meta.json 不是有效的 JSON");
          }
          const res = await studioApi.installModule({ mode: "json", meta: parsed });
          onNotify(`已安装社区插件「${res.module.displayName}」`);
        }
        setGitUrl("");
        setGitRef("");
        setSubDir("");
        setModJson("");
        await onRefresh();
        setTab("modules");
      } else {
        if (bpMode === "url") {
          const res = await studioApi.installBlueprint({ mode: "url", url: bpUrl.trim() });
          onNotify(`已导入社区蓝图「${res.blueprint.name}」`);
        } else {
          let parsed: unknown;
          try {
            parsed = JSON.parse(bpJson);
          } catch {
            throw new Error("蓝图包不是有效的 JSON");
          }
          const res = await studioApi.installBlueprint({
            mode: "json",
            ...(bpName.trim() ? { name: bpName.trim() } : {}),
            ...(bpDesc.trim() ? { description: bpDesc.trim() } : {}),
            bundle: parsed,
          });
          onNotify(`已导入社区蓝图「${res.blueprint.name}」`);
        }
        setBpUrl("");
        setBpName("");
        setBpDesc("");
        setBpJson("");
        await loadBlueprints();
        setTab("blueprints");
      }
      setInstallOpen(false);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setInstalling(false);
    }
  }

  async function handleUninstallModule(mod: ModuleMeta) {
    if (!window.confirm(`确定卸载社区插件「${mod.displayName}」？`)) return;
    setBusyId(mod.name);
    try {
      await studioApi.uninstallModule(mod.name);
      onNotify(`已卸载社区插件「${mod.displayName}」`);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteBlueprint(bp: BlueprintMeta) {
    if (!window.confirm(`确定删除社区蓝图「${bp.name}」？`)) return;
    setBusyId(bp.id);
    try {
      await studioApi.deleteBlueprint(bp.id);
      onNotify(`已删除社区蓝图「${bp.name}」`);
      await loadBlueprints();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="page-wrap">
      <header className="page-head">
        <div className="page-head-main">
          <span className="page-eyebrow">
            <span className="page-eyebrow-dot" aria-hidden="true" />
            ECOSYSTEM · 插件与蓝图
          </span>
          <div className="page-head-title">
            <h1>插件库</h1>
            <InfoTip
              title="开放插件与蓝图生态"
              content="统一管理官方内置与社区安装的公共模块和行业蓝图。外部插件与蓝图强制隔离在 .data/studio/community/ 目录，安装前经过 Schema 与兼容性校验，卸载前检测场景引用保护。"
            />
          </div>
          <p className="page-subtitle">内置与社区扩展隔离托管，一键复用行业模板与业务模块</p>
        </div>
        <div className="chip-row" style={{ alignItems: "center", gap: 10, flexWrap: "nowrap" }}>
          <div className="inline-tabs" role="tablist">
            <button type="button" className={tab === "modules" ? "active" : ""} onClick={() => setTab("modules")}>
              插件模块（{modules.length}）
            </button>
            <button type="button" className={tab === "blueprints" ? "active" : ""} onClick={() => setTab("blueprints")}>
              行业蓝图市场（{blueprints.length}）
            </button>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => openInstallModal(tab === "blueprints" ? "blueprint" : "module")}
          >
            <IconPlus size={13} />
            安装插件 / 蓝图
          </button>
        </div>
      </header>

      {tab === "modules" && (
        <div className="section-stack" style={{ gap: 16 }}>
          <div className="row-between">
            <span style={{ fontSize: 12.5, color: "var(--ink-muted)" }}>
              显示 {filteredModules.length} / {modules.length} 个插件模块
            </span>
            <input
              className="input"
              style={{ width: 240 }}
              placeholder="搜索插件名称 / 标识 / 功能…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <div className="module-grid">
            {filteredModules.map((mod) => {
            const isCommunity = mod.origin === "community";
            const usedBy = mod.usedByScenes ?? [];
            return (
              <div key={mod.name} className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <div className="row-between" style={{ flexWrap: "nowrap", gap: 8 }}>
                  <div className="title-with-tip" style={{ minWidth: 0 }}>
                    <span
                      style={{
                        width: 30,
                        height: 30,
                        borderRadius: 8,
                        display: "grid",
                        placeItems: "center",
                        flexShrink: 0,
                        background: isCommunity ? "var(--emerald-tint)" : "var(--teal-tint)",
                        color: isCommunity ? "var(--emerald)" : "var(--teal)",
                      }}
                    >
                      <IconPuzzle size={15} />
                    </span>
                    <h3 style={{ fontSize: 18, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {mod.displayName}
                    </h3>
                  </div>
                  <div className="chip-row" style={{ gap: 5, flexWrap: "nowrap", flexShrink: 0 }}>
                    <span className={`badge ${isCommunity ? "badge-L1" : "badge-neutral"}`}>
                      {isCommunity ? "社区" : "内置"}
                    </span>
                    <span className="badge badge-teal">v{mod.version}</span>
                  </div>
                </div>

                <p style={{ color: "var(--ink-soft)", margin: 0, fontSize: 13.5, lineHeight: 1.55 }}>{mod.description}</p>

                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, fontSize: 12, color: "var(--ink-muted)" }}>
                  <span className="mono">{mod.name}</span>
                  <span>·</span>
                  <span>兼容 {mod.engineCompat}</span>
                  <span>·</span>
                  <span>{usedBy.length > 0 ? `已用于：${usedBy.join("、")}` : "暂未被场景启用"}</span>
                </div>

                <div className="row-between" style={{ marginTop: "auto", paddingTop: 6 }}>
                  <div className="chip-row" style={{ gap: 5 }}>
                    {Object.keys(mod.configSchema.properties ?? {}).map((prop) => (
                      <span key={prop} className="badge badge-neutral mono" style={{ fontSize: 11 }}>
                        {prop}
                      </span>
                    ))}
                  </div>
                  {isCommunity && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={busyId === mod.name}
                      onClick={() => void handleUninstallModule(mod)}
                    >
                      {busyId === mod.name ? "卸载中…" : "卸载"}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          </div>
          {filteredModules.length === 0 && (
            <div className="card" style={{ textAlign: "center", color: "var(--ink-muted)" }}>
              未找到匹配的插件模块
            </div>
          )}
        </div>
      )}

      {tab === "blueprints" && (
        <div className="section-stack" style={{ gap: 16 }}>
          <div className="row-between">
            <div className="chip-row" style={{ gap: 6 }}>
              {(["all", "tech", "business", "industry", "culture", "community"] as SectorFilter[])
                .filter((s) => s !== "community" || sectorCounts.community > 0)
                .map((s) => (
                  <button
                    key={s}
                    type="button"
                    className={`btn btn-sm ${sectorFilter === s ? "btn-primary" : ""}`}
                    onClick={() => setSectorFilter(s)}
                  >
                    {SECTOR_META[s]}（{sectorCounts[s]}）
                  </button>
                ))}
            </div>
            <input
              className="input"
              style={{ width: 220 }}
              placeholder="搜索行业 / 主题 / 分类…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <div className="module-grid">
            {filteredBlueprints.map((bp) => {
            const isCommunity = bp.origin === "community";
            return (
              <div key={bp.id} className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <div className="row-between" style={{ flexWrap: "nowrap", gap: 8 }}>
                  <div className="title-with-tip" style={{ minWidth: 0 }}>
                    <span
                      style={{
                        width: 30,
                        height: 30,
                        borderRadius: 8,
                        display: "grid",
                        placeItems: "center",
                        flexShrink: 0,
                        background: isCommunity ? "var(--emerald-tint)" : "var(--teal-tint)",
                        color: isCommunity ? "var(--emerald)" : "var(--teal)",
                      }}
                    >
                      <IconSpark size={15} />
                    </span>
                    <h3 style={{ fontSize: 18, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {bp.name}
                    </h3>
                  </div>
                  <span className={`badge ${isCommunity ? "badge-L1" : ACCENT_BADGE[bp.accent]}`}>
                    {isCommunity ? "社区蓝图" : bp.subject}
                  </span>
                </div>

                <p style={{ color: "var(--ink-soft)", margin: 0, fontSize: 13.5, lineHeight: 1.55 }}>{bp.description}</p>

                <div className="chip-row" style={{ gap: 5 }}>
                  {bp.categories.map((cat) => (
                    <span key={cat} className="badge badge-neutral" style={{ fontSize: 11 }}>
                      {cat}
                    </span>
                  ))}
                  <span style={{ fontSize: 11.5, color: "var(--ink-muted)", marginLeft: 4 }}>
                    {bp.sourceCount} 信源 · {bp.promptCount} 提示词
                  </span>
                </div>

                <div className="row-between" style={{ marginTop: "auto", paddingTop: 8 }}>
                  <span className="mono" style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
                    {bp.savedFromSceneId ? `来自场景 ${bp.savedFromSceneId}` : bp.id}
                  </span>
                  <div className="chip-row" style={{ gap: 6, flexWrap: "nowrap" }}>
                    {isCommunity && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={busyId === bp.id}
                        onClick={() => void handleDeleteBlueprint(bp)}
                      >
                        删除
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => onCreateFromBlueprint(bp.id)}
                    >
                      基于此蓝图建站
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
          </div>
          {filteredBlueprints.length === 0 && (
            <div className="card" style={{ textAlign: "center", color: "var(--ink-muted)" }}>
              当前分类下暂无匹配蓝图
            </div>
          )}
        </div>
      )}

      {installOpen && (
        <div className="modal-backdrop" onClick={() => setInstallOpen(false)}>
          <div className="modal modal-flex" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header" style={{ flexShrink: 0 }}>
              <div className="title-with-tip">
                <h2>安装插件 / 蓝图</h2>
                <InfoTip content="使用 npm run create:plugin -- <name> 可一键生成标准社区插件脚手架。" />
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setInstallOpen(false)}>
                关闭
              </button>
            </div>

            <form onSubmit={handleInstall} className="ab-scroll-body" style={{ flex: 1 }}>
              <div className="inline-tabs" style={{ alignSelf: "flex-start" }}>
                <button
                  type="button"
                  className={installTarget === "module" ? "active" : ""}
                  onClick={() => setInstallTarget("module")}
                >
                  安装社区插件
                </button>
                <button
                  type="button"
                  className={installTarget === "blueprint" ? "active" : ""}
                  onClick={() => setInstallTarget("blueprint")}
                >
                  导入社区蓝图
                </button>
              </div>

              {installTarget === "module" ? (
                <div className="section-stack" style={{ gap: 12 }}>
                  <div className="chip-row">
                    <button
                      type="button"
                      className={`btn btn-sm ${modMode === "git" ? "btn-primary" : ""}`}
                      onClick={() => setModMode("git")}
                    >
                      Git 仓库地址
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${modMode === "json" ? "btn-primary" : ""}`}
                      onClick={() => setModMode("json")}
                    >
                      JSON 清单
                    </button>
                  </div>

                  {modMode === "git" ? (
                    <div className="form-grid">
                      <div className="field full">
                        <label>Git 仓库 URL（支持 https:// 或 file://）</label>
                        <input
                          className="input mono"
                          placeholder="https://github.com/org/aihot-plugin-radar.git"
                          value={gitUrl}
                          onChange={(e) => setGitUrl(e.target.value)}
                          required
                        />
                      </div>
                      <div className="field">
                        <label>分支或标签（选填）</label>
                        <input
                          className="input mono"
                          placeholder="main"
                          value={gitRef}
                          onChange={(e) => setGitRef(e.target.value)}
                        />
                      </div>
                      <div className="field">
                        <label>子目录（选填）</label>
                        <input
                          className="input mono"
                          placeholder="packages/my-plugin"
                          value={subDir}
                          onChange={(e) => setSubDir(e.target.value)}
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="field full">
                      <label>粘贴 module-meta.json 内容</label>
                      <textarea
                        className="textarea"
                        style={{ minHeight: 200 }}
                        placeholder='{"name":"my-radar","packageName":"@aihot-community/my-radar","version":"1.0.0",...}'
                        value={modJson}
                        onChange={(e) => setModJson(e.target.value)}
                        required
                      />
                    </div>
                  )}
                </div>
              ) : (
                <div className="section-stack" style={{ gap: 12 }}>
                  <div className="chip-row">
                    <button
                      type="button"
                      className={`btn btn-sm ${bpMode === "url" ? "btn-primary" : ""}`}
                      onClick={() => setBpMode("url")}
                    >
                      远程 JSON URL
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${bpMode === "json" ? "btn-primary" : ""}`}
                      onClick={() => setBpMode("json")}
                    >
                      粘贴蓝图包 JSON
                    </button>
                  </div>

                  {bpMode === "url" ? (
                    <div className="field full">
                      <label>蓝图 JSON 下载地址</label>
                      <input
                        className="input mono"
                        placeholder="https://example.com/blueprints/crypto-daily.json"
                        value={bpUrl}
                        onChange={(e) => setBpUrl(e.target.value)}
                        required
                      />
                    </div>
                  ) : (
                    <div className="form-grid">
                      <div className="field">
                        <label>蓝图显示名称（选填）</label>
                        <input
                          className="input"
                          placeholder="如：加密研究早报"
                          value={bpName}
                          onChange={(e) => setBpName(e.target.value)}
                        />
                      </div>
                      <div className="field">
                        <label>一句话说明（选填）</label>
                        <input
                          className="input"
                          placeholder="覆盖链上动态、协议升级与监管进展"
                          value={bpDesc}
                          onChange={(e) => setBpDesc(e.target.value)}
                        />
                      </div>
                      <div className="field full">
                        <label>粘贴导出的场景包 JSON</label>
                        <textarea
                          className="textarea"
                          style={{ minHeight: 180 }}
                          placeholder='{"manifest":{...},"site":{...},...}'
                          value={bpJson}
                          onChange={(e) => setBpJson(e.target.value)}
                          required
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="modal-actions" style={{ flexShrink: 0, marginTop: 6 }}>
                <button type="button" className="btn" onClick={() => setInstallOpen(false)}>
                  取消
                </button>
                <button type="submit" className="btn btn-primary" disabled={installing}>
                  {installing ? "校验并安装中…" : installTarget === "module" ? "校验并安装插件" : "校验并导入蓝图"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
