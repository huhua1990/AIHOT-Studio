import type { ModuleMeta, SceneSummary } from "../api.ts";
import { IconArrowRight, IconSpark, InfoTip } from "./ui.tsx";

export interface SceneOverviewProps {
  scenes: SceneSummary[];
  modules: ModuleMeta[];
  loading: boolean;
  onOpenScene: (id: string, tab?: string) => void;
  onOpenNewModal: (mode?: "extract" | "template", ref?: string) => void;
}

function getSceneStatus(scene: SceneSummary): { label: string; badgeClass: string; cardClass: string } {
  if (scene.heartbeat?.phase === "applied") {
    return { label: "运行中", badgeClass: "badge-L1", cardClass: "status-running" };
  }
  if (scene.heartbeat?.phase === "failed") {
    return { label: "异常", badgeClass: "badge-L3", cardClass: "status-error" };
  }
  if (scene.activeVersion) {
    return { label: "待连接", badgeClass: "badge-teal", cardClass: "" };
  }
  return { label: "草稿", badgeClass: "badge-neutral", cardClass: "status-draft" };
}

export function SceneOverview({ scenes, modules, loading, onOpenScene, onOpenNewModal }: SceneOverviewProps) {
  const moduleMap = new Map(modules.map((m) => [m.name, m]));
  return (
    <div className="page-wrap">
      <header className="page-head">
        <div className="page-head-title">
          <h1>场景</h1>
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
        {scenes.length > 0 && (
          <div className="page-head-meta">
            <span className="badge badge-neutral">共 {scenes.length} 个</span>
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
    </div>
  );
}
