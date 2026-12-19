import type { SceneSummary } from "../api.ts";

export interface SceneOverviewProps {
  scenes: SceneSummary[];
  loading: boolean;
  onOpenScene: (id: string, tab?: string) => void;
  onOpenNewModal: (mode?: "extract" | "template", ref?: string) => void;
}

export function SceneOverview({ scenes, loading, onOpenScene, onOpenNewModal }: SceneOverviewProps) {
  return (
    <div className="page-wrap">
      <section className="hero">
        <div>
          <div className="hero-kicker">Editorial Multi-Scene Orchestrator</div>
          <h1>多场景插件控制台</h1>
          <p>
            在一个控制面里编排所有 AIHOT 行业场景。每次发布自动计算最小扰动级别：
            信源走 <strong>L1</strong> 零重启热同步，提示词走 <strong>L2</strong> 轻量切换，
            品牌与模块走 <strong>L3</strong> 增量构建。
          </p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => onOpenNewModal("extract", "dev")}>
          + 新建业务场景
        </button>
      </section>

      {loading ? (
        <div className="empty-panel">
          <p>正在加载场景清单…</p>
        </div>
      ) : scenes.length === 0 ? (
        <div className="empty-panel">
          <h2>还没有纳管的业务场景</h2>
          <p>
            可以直接从你本地 AIHOT 仓库的 <code>dev</code> / <code>nba</code> 分支一键无损提取，
            也可以用默认行业模板从零创建新场景。
          </p>
          <div className="empty-actions">
            <button type="button" className="btn btn-primary" onClick={() => onOpenNewModal("extract", "dev")}>
              导入 AI 场景 (dev)
            </button>
            <button type="button" className="btn" onClick={() => onOpenNewModal("extract", "nba")}>
              导入 NBA 场景 (nba)
            </button>
            <button type="button" className="btn" onClick={() => onOpenNewModal("template")}>
              从默认模板新建
            </button>
          </div>
        </div>
      ) : (
        <div className="scene-grid">
          {scenes.map((scene) => {
            const hasPending = scene.pendingDiffLevel && scene.pendingDiffLevel !== "none";
            return (
              <article key={scene.id} className="scene-card" onClick={() => onOpenScene(scene.id)}>
                <div className="scene-card-head">
                  <div>
                    <h2>{scene.displayName}</h2>
                    <div className="scene-domain">
                      {scene.id} · {scene.domain}
                    </div>
                  </div>
                  <span
                    className={`badge ${
                      scene.heartbeat?.phase === "applied"
                        ? "badge-L1"
                        : scene.heartbeat?.phase === "failed"
                          ? "badge-L3"
                          : "badge-neutral"
                    }`}
                  >
                    <span className="dot" />
                    {scene.heartbeat?.phase ?? (scene.activeVersion ? "待连接" : "草稿")}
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
                  {scene.enabledModules.map((m) => (
                    <span key={m} className="badge badge-neutral">
                      {m}
                    </span>
                  ))}
                </div>

                <div className="row-between" style={{ marginTop: "auto", paddingTop: 6 }}>
                  <span className="mono" style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
                    engine {scene.engineVersion} · rev {scene.draftRevision}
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
                        onOpenScene(scene.id, "prompts");
                      }}
                    >
                      进入工作台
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
