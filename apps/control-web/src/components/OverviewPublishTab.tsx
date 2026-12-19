import { useState } from "react";
import type { SceneDetailResponse } from "../api.ts";

export interface OverviewPublishTabProps {
  detail: SceneDetailResponse;
  onRollback: (releaseId: string) => Promise<void>;
  onCopy: (text: string, label: string) => void;
  onDeleteScene: () => Promise<void>;
}

export function OverviewPublishTab({ detail, onRollback, onCopy, onDeleteScene }: OverviewPublishTabProps) {
  const [rollingId, setRollingId] = useState<string | null>(null);
  const { scene, sidecarToken, validation, diff, releases, events, heartbeat } = detail;

  const sidecarSnippet = `SCENE_ID=${scene.id}
CONTROL_PLANE_URL=${window.location.origin}
SIDECAR_TOKEN=${sidecarToken}
SCENE_DIR=/srv/aihot-platform/scenes/${scene.id}
POLL_INTERVAL_MS=30000`;

  return (
    <div className="section-stack">
      <div className="card">
        <div className="card-header">
          <h3>当前草稿变更预览</h3>
          {diff && diff.level !== "none" ? (
            <span className={`badge badge-${diff.level}`}>
              预测生效级别：{diff.level}
              {diff.level === "L1" ? "（零重启）" : diff.level === "L2" ? "（免构建重启）" : "（增量构建切换）"}
            </span>
          ) : (
            <span className="badge badge-L1">与线上一致</span>
          )}
        </div>

        {validation && validation.errors.length > 0 && (
          <div className="callout error" style={{ marginBottom: 12 }}>
            <strong>发布被阻断：发现 {validation.errors.length} 个校验错误</strong>
            <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
              {validation.errors.map((e, i) => (
                <li key={i} className="mono" style={{ fontSize: 12 }}>
                  {e.file}: {e.message}
                </li>
              ))}
            </ul>
          </div>
        )}

        {validation && validation.warnings.length > 0 && (
          <div className="callout warn" style={{ marginBottom: 12 }}>
            <strong>{validation.warnings.length} 条非阻断提示</strong>
            <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
              {validation.warnings.map((w, i) => (
                <li key={i} className="mono" style={{ fontSize: 12 }}>
                  {w.file}: {w.message}
                </li>
              ))}
            </ul>
          </div>
        )}

        {diff && diff.changedFiles.length > 0 ? (
          <div>
            <div style={{ fontSize: 12, color: "var(--ink-muted)", marginBottom: 6 }}>
              变更文件（{diff.changedFiles.length}）
              {diff.requiresNameplates ? " · 含报头字重生成" : ""}
              {diff.requiresMigrate ? " · 含数据库迁移" : ""}
              {diff.hasSourceChanges ? " · 含信源热同步" : ""}
            </div>
            <div className="chip-row">
              {diff.changedFiles.slice(0, 20).map((f) => (
                <span key={f} className="badge badge-neutral">
                  {f}
                </span>
              ))}
              {diff.changedFiles.length > 20 && (
                <span className="badge badge-neutral">+{diff.changedFiles.length - 20} more</span>
              )}
            </div>
          </div>
        ) : (
          <div style={{ color: "var(--ink-muted)" }}>当前没有相对于线上版本的变更。</div>
        )}
      </div>

      <div className="card">
        <div className="card-header">
          <h3>发布历史与一键回滚</h3>
          <span className="mono" style={{ fontSize: 12, color: "var(--ink-muted)" }}>
            共 {releases.length} 个不可变快照
          </span>
        </div>
        {releases.length === 0 ? (
          <p style={{ color: "var(--ink-muted)", margin: 0 }}>尚未发布过版本，点击右上角「发布新版本」生成 v1。</p>
        ) : (
          <div className="table-wrap">
            <table className="studio-table">
              <thead>
                <tr>
                  <th>版本</th>
                  <th>级别</th>
                  <th>校验摘要</th>
                  <th>备注</th>
                  <th>Hash</th>
                  <th>发布时间</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {releases.map((rel) => {
                  const isActive = rel.id === scene.activeReleaseId;
                  return (
                    <tr key={rel.id}>
                      <td className="mono">
                        <strong>v{rel.version}</strong> {isActive && <span className="badge badge-teal">线上</span>}
                      </td>
                      <td>
                        <span className={`badge badge-${rel.diffLevel}`}>{rel.diffLevel}</span>
                      </td>
                      <td className="mono" style={{ fontSize: 12 }}>
                        {rel.validationSummary.errors}E / {rel.validationSummary.warnings}W
                      </td>
                      <td>{rel.note || "—"}</td>
                      <td className="mono" style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
                        {rel.manifestHash.slice(0, 19)}…
                      </td>
                      <td className="mono" style={{ fontSize: 12 }}>
                        {rel.createdAt.replace("T", " ").slice(0, 19)}
                      </td>
                      <td>
                        {!isActive && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={rollingId === rel.id}
                            onClick={async () => {
                              setRollingId(rel.id);
                              try {
                                await onRollback(rel.id);
                              } finally {
                                setRollingId(null);
                              }
                            }}
                          >
                            {rollingId === rel.id ? "回滚中…" : "回滚至此"}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-header">
          <h3>Sidecar 接入配置</h3>
          <button type="button" className="btn btn-sm" onClick={() => onCopy(sidecarSnippet, "Sidecar 环境变量")}>
            复制环境变量
          </button>
        </div>
        {heartbeat ? (
          <div className="callout ok" style={{ marginBottom: 12 }}>
            最近心跳：{heartbeat.lastSeenAt.replace("T", " ").slice(0, 19)} · 版本 v{heartbeat.appliedVersion} · 状态{" "}
            <strong className="mono">{heartbeat.phase}</strong>
            {heartbeat.message ? ` — ${heartbeat.message}` : ""}
          </div>
        ) : (
          <div className="callout" style={{ marginBottom: 12 }}>
            尚未收到 Sidecar 心跳。在场景宿主机启动 <code>apps/sidecar</code> 并配置以下环境变量即可自动拉取生效：
          </div>
        )}
        <pre className="code-block">{sidecarSnippet}</pre>
      </div>

      {events.length > 0 && (
        <div className="card">
          <div className="card-header">
            <h3>部署事件流水</h3>
          </div>
          <div className="table-wrap">
            <table className="studio-table">
              <thead>
                <tr>
                  <th>时间</th>
                  <th>版本</th>
                  <th>阶段</th>
                  <th>级别</th>
                  <th>说明</th>
                </tr>
              </thead>
              <tbody>
                {events.map((evt) => (
                  <tr key={evt.id}>
                    <td className="mono" style={{ fontSize: 12 }}>
                      {evt.timestamp.replace("T", " ").slice(0, 19)}
                    </td>
                    <td className="mono">v{evt.version}</td>
                    <td>
                      <span
                        className={`badge ${
                          evt.phase === "applied"
                            ? "badge-L1"
                            : evt.phase === "failed"
                              ? "badge-L3"
                              : "badge-neutral"
                        }`}
                      >
                        {evt.phase}
                      </span>
                    </td>
                    <td className="mono">{evt.level ?? "—"}</td>
                    <td>{evt.message ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="card" style={{ borderColor: "var(--vermilion-tint)" }}>
        <div className="row-between">
          <div>
            <h3 style={{ fontSize: 16, color: "var(--vermilion)" }}>危险操作</h3>
            <span style={{ fontSize: 12.5, color: "var(--ink-muted)" }}>
              仅从控制面移除场景记录与快照，不会触碰已部署容器或业务数据库。
            </span>
          </div>
          <button type="button" className="btn btn-accent btn-sm" onClick={onDeleteScene}>
            删除此场景
          </button>
        </div>
      </div>
    </div>
  );
}
