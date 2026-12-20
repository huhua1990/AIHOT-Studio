import { useEffect, useState } from "react";
import { studioApi, type BlueprintMeta, type ModuleMeta, type SceneSummary } from "../api.ts";
import { IconArrowRight, IconSpark, InfoTip } from "./ui.tsx";
import type { CreateSceneMode } from "./NewSceneModal.tsx";

export interface SceneOverviewProps {
  scenes: SceneSummary[];
  modules: ModuleMeta[];
  loading: boolean;
  onOpenScene: (id: string, tab?: string) => void;
  onOpenNewModal: (mode?: CreateSceneMode, ref?: string, blueprintId?: string) => void;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
}

function getSceneStatus(scene: SceneSummary): { label: string; badgeClass: string; cardClass: string } {
  if (scene.heartbeat?.phase === "applied") {
    return { label: "运行中", badgeClass: "badge-L1", cardClass: "status-running" };
  }
  if (scene.heartbeat?.phase === "failed") {
    return { label: "异常", badgeClass: "badge-L3", cardClass: "status-error" };
  }
  if (scene.heartbeat?.phase === "stopped") {
    return { label: "已停止", badgeClass: "badge-neutral", cardClass: "status-draft" };
  }
  if (scene.heartbeat?.phase) {
    return { label: "启动中", badgeClass: "badge-L2", cardClass: "" };
  }
  if (scene.activeVersion) {
    return { label: "待连接", badgeClass: "badge-teal", cardClass: "" };
  }
  return { label: "草稿", badgeClass: "badge-neutral", cardClass: "status-draft" };
}

export function SceneOverview({
  scenes,
  modules,
  loading,
  onOpenScene,
  onOpenNewModal,
  onRefresh,
  onNotify,
}: SceneOverviewProps) {
  const [startingId, setStartingId] = useState<string | null>(null);
  const [blueprints, setBlueprints] = useState<BlueprintMeta[]>([]);
  const moduleMap = new Map(modules.map((m) => [m.name, m]));
  const runningCount = scenes.filter((s) => s.heartbeat?.phase === "applied").length;
  const totalSources = scenes.reduce((sum, s) => sum + (s.sourceCount || 0), 0);

  useEffect(() => {
    let active = true;
    studioApi
      .listBlueprints()
      .then((res) => {
        if (active) setBlueprints(res.blueprints);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  async function handleQuickStart(scene: SceneSummary) {
    setStartingId(scene.id);
    try {
      const res = await studioApi.startScene(scene.id);
      onNotify(
        res.autoPublished
          ? `已自动发布并启动「${scene.displayName}」（:${res.apiPort}）`
          : `正在启动「${scene.displayName}」（:${res.apiPort}）`,
      );
      await onRefresh();
      window.setTimeout(() => void onRefresh(), 3000);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setStartingId(null);
    }
  }
  return (
    <div className="page-wrap">
      <header className="page-head">
        <div className="page-head-main">
          <span className="page-eyebrow">
            <span className="page-eyebrow-dot" aria-hidden="true" />
            SCENE WORKSHOP · 多站编排
          </span>
          <div className="page-head-title">
            <h1>场景工坊</h1>
            <InfoTip
              title="多场景统一编排"
              content={
                <>
                  在此统一管理所有行业站点。每次发布会自动计算最小生效级别：信源变更走 <strong>L1</strong>{" "}
                  零重启热同步，提示词走 <strong>L2</strong> 轻量切换，品牌与模块走 <strong>L3</strong> 增量构建。
                </>
              }
            />
          </div>
          <p className="page-subtitle">零侵入统一编排多行业热点站点，发布自动分级 L1 / L2 / L3</p>
        </div>
        {scenes.length > 0 && (
          <div className="page-head-meta">
            <div className="head-stats-bar" aria-label="场景运行摘要">
              <span className="head-stat">
                <span className={`head-stat-dot ${runningCount > 0 ? "is-live" : ""}`} aria-hidden="true" />
                运行中 <strong>{runningCount}/{scenes.length}</strong>
              </span>
              <span className="head-stat-sep" aria-hidden="true" />
              <span className="head-stat">
                <strong>{totalSources}</strong> 活跃信源
              </span>
            </div>
          </div>
        )}
      </header>

      {loading ? (
        <div className="empty-panel">
          <p>正在加载场景清单…</p>
        </div>
      ) : scenes.length === 0 ? (
        <div className="empty-panel">
          <h2>还没有已纳管的场景</h2>
          <p>可从本地仓库快速导入现有分支，或使用行业模板从零创建。</p>
          <div className="empty-actions">
            <button type="button" className="btn btn-primary" onClick={() => onOpenNewModal("extract", "dev")}>
              <IconSpark size={14} />
              导入 AI 场景
            </button>
            <button type="button" className="btn" onClick={() => onOpenNewModal("extract", "nba")}>
              导入 NBA 场景
            </button>
            <button type="button" className="btn" onClick={() => onOpenNewModal("template")}>
              从模板新建
            </button>
          </div>
        </div>
      ) : (
        <div className="scene-grid">
          {scenes.map((scene) => {
            const hasPending = scene.pendingDiffLevel && scene.pendingDiffLevel !== "none";
            const status = getSceneStatus(scene);
            return (
              <article
                key={scene.id}
                className={`scene-card ${status.cardClass}`}
                onClick={() => onOpenScene(scene.id)}
              >
                <div className="scene-card-head">
                  <div>
                    <h2>{scene.displayName}</h2>
                    <div className="scene-domain">
                      {scene.id} · {scene.domain}
                    </div>
                  </div>
                  <span className={`badge ${status.badgeClass}`}>
                    <span className="dot" />
                    {status.label}
                  </span>
                </div>

                <div className="scene-stats">
                  <div>
                    <span className="stat-label">线上版本</span>
                    <span className="stat-val">{scene.activeVersion ? `v${scene.activeVersion}` : "未发布"}</span>
                  </div>
                  <div>
                    <span className="stat-label">信源数</span>
                    <span className="stat-val">{scene.sourceCount}</span>
                  </div>
                  <div>
                    <span className="stat-label">提示词</span>
                    <span className="stat-val">{scene.promptCount}</span>
                  </div>
                </div>

                <div className="chip-row">
                  <span className="badge badge-teal">{scene.subject}</span>
                  {hasPending && (
                    <span className={`badge badge-${scene.pendingDiffLevel}`}>
                      待发布 · {scene.pendingDiffLevel}
                    </span>
                  )}
                  {scene.enabledModules.map((m) => {
                    const meta = moduleMap.get(m);
                    return (
                      <span key={m} className="badge badge-neutral" title={meta?.description ?? m}>
                        {meta?.displayName ?? m}
                      </span>
                    );
                  })}
                </div>

                <div className="row-between" style={{ marginTop: "auto", paddingTop: 6 }}>
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                      fontSize: 12,
                      color: scene.activeVersion && !hasPending ? "var(--emerald)" : hasPending ? "var(--amber)" : "var(--ink-muted)",
                    }}
                    title={`修订 #${scene.draftRevision} · 引擎版本 ${scene.engineVersion}`}
                  >
                    {scene.activeVersion && !hasPending ? (
                      <>
                        <span className="dot" />
                        已发布
                      </>
                    ) : hasPending ? (
                      <>
                        <span className="dot" />
                        有待发布变更
                      </>
                    ) : (
                      `草稿 #${scene.draftRevision}`
                    )}
                  </span>
                  <div className="chip-row">
                    {scene.heartbeat?.phase === "applied" && scene.heartbeat.siteUrl ? (
                      <a
                        href={scene.heartbeat.siteUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-sm"
                        style={{ textDecoration: "none" }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        打开站点
                      </a>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={startingId === scene.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleQuickStart(scene);
                        }}
                      >
                        {startingId === scene.id ? "启动中…" : "启动"}
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenScene(scene.id, "overview");
                      }}
                    >
                      发布历史
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenScene(scene.id);
                      }}
                    >
                      进入配置
                      <IconArrowRight size={13} />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {blueprints.length > 0 && (
        <section
          className="optional-box"
          style={{ marginTop: 26, borderStyle: "solid", borderColor: "var(--border)", background: "var(--surface-warm)" }}
        >
          <div className="optional-box-head" style={{ alignItems: "center" }}>
            <div className="title-with-tip">
              <h3 style={{ fontSize: 15.5 }}>行业蓝图快捷创建</h3>
              <InfoTip content="选择预置蓝图即可 30 秒生成带栏目、起始信源与针对性提示词的新场景；也可直接导入他人导出的 JSON 分享包。" />
            </div>
            <button type="button" className="btn btn-sm" onClick={() => onOpenNewModal("import")}>
              导入分享包
            </button>
          </div>
          <div className="chip-row" style={{ gap: 8 }}>
            {blueprints.map((bp) => (
              <button
                key={bp.id}
                type="button"
                className="btn btn-sm"
                title={bp.description}
                onClick={() => onOpenNewModal("blueprint", undefined, bp.id)}
              >
                <IconSpark size={12} />
                {bp.name} · {bp.subject}
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
