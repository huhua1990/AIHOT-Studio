import { useState } from "react";
import type { SceneDetailResponse } from "../api.ts";
import { IconCopy, InfoTip, OptionalSection } from "./ui.tsx";

export interface OverviewPublishTabProps {
  detail: SceneDetailResponse;
  onRollback: (releaseId: string) => Promise<void>;
  onCopy: (text: string, label: string) => void;
  onDeleteScene: () => Promise<void>;
}

const PHASE_LABELS: Record<string, string> = {
  applied: "运行中",
  failed: "失败",
  applying: "生效中",
  pending: "等待中",
};

const LEVEL_HINTS: Record<string, string> = {
  L1: "L1 · 零重启热同步",
  L2: "L2 · 免构建轻量切换",
  L3: "L3 · 增量构建切换",
};

export function OverviewPublishTab({ detail, onRollback, onCopy, onDeleteScene }: OverviewPublishTabProps) {
  const [rollingId, setRollingId] = useState<string | null>(null);
  const [snippetMode, setSnippetMode] = useState<"local" | "docker">("local");
  const { scene, sidecarToken, validation, diff, releases, events, heartbeat } = detail;

  const dockerSnippet = `SCENE_ID=${scene.id}
CONTROL_PLANE_URL=${window.location.origin}
SIDECAR_TOKEN=${sidecarToken}
SCENE_DIR=/srv/aihot-platform/scenes/${scene.id}
POLL_INTERVAL_MS=30000`;

  const localSnippet = `RUNTIME_MODE=local \\
SCENE_ID=${scene.id} \\
CONTROL_PLANE_URL=${window.location.origin} \\
SIDECAR_TOKEN=${sidecarToken} \\
SCENE_DIR=/Users/huhua/study/ai/aihot-scenes/${scene.id} \\
ENGINE_DIR=/Users/huhua/study/ai/aihot-scenes/${scene.id}/engine \\
API_PORT=3001 \\
POLL_INTERVAL_MS=15000 \\
npm run sidecar`;

  const sidecarSnippet = snippetMode === "local" ? localSnippet : dockerSnippet;

  return (
    <div className="section-stack">
      <div className="card">
        <div className="card-header">
          <div className="title-with-tip">
            <h3>变更预览与校验</h3>
            <InfoTip content="每次发布前都会自动执行完整校验并计算最小变更范围，避免不必要的停机与重建。" />
          </div>
          {diff && diff.level !== "none" ? (
            <span className={`badge badge-${diff.level}`}>{LEVEL_HINTS[diff.level] ?? diff.level}</span>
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
            <div style={{ fontSize: 12.5, color: "var(--ink-muted)", marginBottom: 8 }}>
              变更文件（{diff.changedFiles.length}）
              {diff.requiresNameplates ? " · 含报头生成" : ""}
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
                <span className="badge badge-neutral">等共 {diff.changedFiles.length} 项</span>
              )}
            </div>
          </div>
        ) : (
          <div style={{ color: "var(--ink-muted)" }}>当前没有相对于线上版本的变更。</div>
        )}
      </div>

      <div className="card">
        <div className="card-header">
          <h3>发布历史与回滚</h3>
          <span style={{ fontSize: 12, color: "var(--ink-muted)" }}>共 {releases.length} 个不可变快照</span>
        </div>
        {releases.length === 0 ? (
          <p style={{ color: "var(--ink-muted)", margin: 0 }}>尚未发布过版本，点击右上角「发布版本」生成首个快照。</p>
        ) : (
          <div className="table-wrap">
            <table className="studio-table">
              <thead>
                <tr>
                  <th>版本</th>
                  <th>级别</th>
                  <th>校验结果</th>
                  <th>备注</th>
                  <th>摘要指纹</th>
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
                        {rel.validationSummary.errors} 错 / {rel.validationSummary.warnings} 警
                      </td>
                      <td>{rel.note || "—"}</td>
                      <td className="mono" style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
                        {rel.manifestHash.slice(0, 16)}…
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

      <OptionalSection
        title="宿主机接入与维护"
        badge={heartbeat ? "已接入 · 无需配置" : "首次接入需配置"}
        tone={heartbeat ? "neutral" : "warn"}
        summary={
          heartbeat
            ? "宿主机已正常上报心跳，日常配置发布无需改动接入参数；查看流水或移除场景时再展开。"
            : "尚未收到 Sidecar 心跳。首次部署时展开复制环境变量到宿主机，此后日常发布无需再改。"
        }
        items={[
          {
            name: "Sidecar 接入",
            desc: heartbeat
              ? `最近心跳 v${heartbeat.appliedVersion}（${PHASE_LABELS[heartbeat.phase] ?? heartbeat.phase}）`
              : "等待宿主机首次连接",
          },
          { name: "部署事件流水", desc: events.length > 0 ? `已记录 ${events.length} 条事件` : "暂无部署记录" },
          { name: "场景移除", desc: "仅移除控制面记录，不影响已运行容器" },
        ]}
      >
        <div className="row-between">
          <div className="title-with-tip" style={{ gap: 10 }}>
            <h3 style={{ fontSize: 16 }}>Sidecar 接入配置</h3>
            <div className="nav-pills" style={{ padding: 3 }}>
              <button
                type="button"
                className={`nav-pill ${snippetMode === "local" ? "active" : ""}`}
                style={{ padding: "3px 10px", fontSize: 12 }}
                onClick={() => setSnippetMode("local")}
              >
                本机进程（无 Docker）
              </button>
              <button
                type="button"
                className={`nav-pill ${snippetMode === "docker" ? "active" : ""}`}
                style={{ padding: "3px 10px", fontSize: 12 }}
                onClick={() => setSnippetMode("docker")}
              >
                Docker 容器
              </button>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onCopy(sidecarSnippet, snippetMode === "local" ? "本机启动命令" : "环境变量")}
          >
            <IconCopy size={13} />
            {snippetMode === "local" ? "复制启动命令" : "复制环境变量"}
          </button>
        </div>

        {heartbeat ? (
          <div className="callout ok">
            最近心跳：{heartbeat.lastSeenAt.replace("T", " ").slice(0, 19)} · 版本 v{heartbeat.appliedVersion} · 状态{" "}
            <strong>{PHASE_LABELS[heartbeat.phase] ?? heartbeat.phase}</strong>
            {heartbeat.message ? ` — ${heartbeat.message}` : ""}
          </div>
        ) : (
          <div className="callout warn">
            尚未收到 Sidecar 心跳。在宿主机启动 Sidecar 服务并注入以下环境变量即可自动拉取生效：
          </div>
        )}
        <pre className="code-block">{sidecarSnippet}</pre>

        {events.length > 0 && (
          <div>
            <h3 style={{ fontSize: 16, marginBottom: 10 }}>部署事件流水</h3>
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
                          {PHASE_LABELS[evt.phase] ?? evt.phase}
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

        <div
          className="row-between"
          style={{
            padding: "14px 16px",
            borderRadius: "var(--radius-sm)",
            border: "1px solid var(--vermilion-tint)",
            background: "var(--surface)",
          }}
        >
          <div>
            <strong style={{ color: "var(--vermilion)", fontSize: 14 }}>危险操作</strong>
            <div style={{ fontSize: 12.5, color: "var(--ink-muted)" }}>
              仅从控制面移除场景记录与快照，不会触碰已部署容器或业务数据库。
            </div>
          </div>
          <button type="button" className="btn btn-accent btn-sm" onClick={onDeleteScene}>
            删除此场景
          </button>
        </div>
      </OptionalSection>
    </div>
  );
}
