import { useCallback, useEffect, useState } from "react";
import { studioApi, type CompatibilityAuditReport, type HostConfig } from "../api.ts";

export function AuditHostsView({ onNotify }: { onNotify: (msg: string, isError?: boolean) => void }) {
  const [targetVersion, setTargetVersion] = useState("1.1.0");
  const [auditing, setAuditing] = useState(false);
  const [auditReport, setAuditReport] = useState<CompatibilityAuditReport | null>(null);

  const [hosts, setHosts] = useState<HostConfig[]>([]);
  const [hostId, setHostId] = useState("");
  const [label, setLabel] = useState("");
  const [sshHost, setSshHost] = useState("");
  const [sshUser, setSshUser] = useState("root");
  const [sshPort, setSshPort] = useState("22");
  const [scenesRoot, setScenesRoot] = useState("/srv/aihot-platform/scenes");

  const loadHosts = useCallback(async () => {
    try {
      const res = await studioApi.listHosts();
      setHosts(res.hosts);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadHosts();
  }, [loadHosts]);

  async function runAudit(e: React.FormEvent) {
    e.preventDefault();
    setAuditing(true);
    try {
      const res = await studioApi.auditCompatibility(targetVersion.trim());
      setAuditReport(res.report);
      onNotify(`巡检完成：${res.report.passed}/${res.report.total} 个场景通过`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setAuditing(false);
    }
  }

  async function addHost(e: React.FormEvent) {
    e.preventDefault();
    try {
      await studioApi.saveHost({
        id: hostId.trim(),
        label: label.trim() || hostId.trim(),
        kind: "ssh",
        sshHost: sshHost.trim(),
        sshUser: sshUser.trim(),
        sshPort: Number(sshPort) || 22,
        scenesRoot: scenesRoot.trim() || "/srv/aihot-platform/scenes",
      });
      setHostId("");
      setLabel("");
      setSshHost("");
      await loadHosts();
      onNotify("已添加远程 SSH 宿主机");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  }

  async function removeHost(id: string) {
    try {
      await studioApi.deleteHost(id);
      await loadHosts();
      onNotify(`已移除宿主机 ${id}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  }

  return (
    <div className="page-wrap">
      <section className="hero">
        <div>
          <div className="hero-kicker">Phase 4 · Governance & Fleet</div>
          <h1>兼容性巡检与宿主机</h1>
          <p>
            上游 <code>KKKKhazix/AIHOT</code> 发版前，一键对所有纳管场景执行干跑校验与编译；
            同时维护单机与多台远程 SSH 宿主机清单，支撑后续横向扩容。
          </p>
        </div>
      </section>

      <div className="section-stack">
        <div className="card">
          <div className="card-header">
            <h3>上游引擎兼容性干跑巡检</h3>
            <form onSubmit={runAudit} className="chip-row">
              <input
                className="input mono"
                style={{ width: 140 }}
                value={targetVersion}
                onChange={(e) => setTargetVersion(e.target.value)}
                placeholder="目标版本号"
                required
              />
              <button type="submit" className="btn btn-primary btn-sm" disabled={auditing}>
                {auditing ? "巡检中…" : "全场景干跑巡检"}
              </button>
            </form>
          </div>

          {!auditReport ? (
            <p style={{ margin: 0, color: "var(--ink-muted)" }}>
              输入目标引擎版本号并执行巡检，系统会在隔离临时目录中为每个场景执行完整 Schema 校验与确定性编译。
            </p>
          ) : (
            <div className="section-stack" style={{ gap: 12 }}>
              <div className={`callout ${auditReport.failed === 0 ? "ok" : "warn"}`}>
                引擎目标版本 <strong className="mono">{auditReport.targetEngineVersion}</strong>：共 {auditReport.total} 个场景，
                通过 <strong>{auditReport.passed}</strong>，失败 <strong>{auditReport.failed}</strong>
              </div>
              <div className="table-wrap">
                <table className="studio-table">
                  <thead>
                    <tr>
                      <th>场景</th>
                      <th>版本变更</th>
                      <th>状态</th>
                      <th>错误 / 提示</th>
                      <th>编译 Hash</th>
                      <th>耗时</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditReport.results.map((r) => (
                      <tr key={r.sceneId}>
                        <td className="mono"><strong>{r.sceneId}</strong></td>
                        <td className="mono" style={{ fontSize: 12 }}>
                          {r.previousEngineVersion} → {r.targetEngineVersion}
                        </td>
                        <td>
                          <span className={`badge ${r.ok ? "badge-L1" : "badge-L3"}`}>
                            {r.ok ? "通过" : "不兼容"}
                          </span>
                        </td>
                        <td style={{ fontSize: 12 }}>
                          {r.errors.length}E / {r.warnings.length}W
                          {r.incompatibleModules.length > 0 && (
                            <div className="mono" style={{ color: "var(--vermilion)" }}>
                              {r.incompatibleModules.join("; ")}
                            </div>
                          )}
                        </td>
                        <td className="mono" style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
                          {r.manifestHash ? `${r.manifestHash.slice(0, 19)}…` : "—"}
                        </td>
                        <td className="mono" style={{ fontSize: 12 }}>{r.durationMs}ms</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-header">
            <h3>宿主机管理（Local / SSH）</h3>
            <span className="mono" style={{ fontSize: 12, color: "var(--ink-muted)" }}>
              共 {hosts.length} 台
            </span>
          </div>

          <div className="table-wrap" style={{ marginBottom: 18 }}>
            <table className="studio-table">
              <thead>
                <tr>
                  <th>ID / 名称</th>
                  <th>类型</th>
                  <th>连接目标</th>
                  <th>场景根目录</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {hosts.map((h) => (
                  <tr key={h.id}>
                    <td>
                      <strong>{h.label}</strong>
                      <div className="mono" style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>{h.id}</div>
                    </td>
                    <td>
                      <span className={`badge ${h.kind === "local" ? "badge-teal" : "badge-L2"}`}>{h.kind}</span>
                    </td>
                    <td className="mono" style={{ fontSize: 12 }}>
                      {h.kind === "ssh" ? `${h.sshUser}@${h.sshHost}:${h.sshPort ?? 22}` : "localhost docker.sock"}
                    </td>
                    <td className="mono" style={{ fontSize: 12 }}>{h.scenesRoot}</td>
                    <td>
                      {h.id !== "local" && (
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => void removeHost(h.id)}>
                          移除
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <form onSubmit={addHost} className="form-grid" style={{ paddingTop: 14, borderTop: "1px dashed var(--border)" }}>
            <div className="field">
              <label>宿主机 ID</label>
              <input className="input mono" placeholder="node-hk-01" value={hostId} onChange={(e) => setHostId(e.target.value)} required />
            </div>
            <div className="field">
              <label>显示名称</label>
              <input className="input" placeholder="香港节点 01" value={label} onChange={(e) => setLabel(e.target.value)} />
            </div>
            <div className="field">
              <label>SSH 主机 / IP</label>
              <input className="input mono" placeholder="10.0.1.25" value={sshHost} onChange={(e) => setSshHost(e.target.value)} required />
            </div>
            <div className="field">
              <label>SSH 用户 / 端口</label>
              <div style={{ display: "flex", gap: 8 }}>
                <input className="input mono" value={sshUser} onChange={(e) => setSshUser(e.target.value)} required />
                <input className="input mono" style={{ width: 88 }} value={sshPort} onChange={(e) => setSshPort(e.target.value)} />
              </div>
            </div>
            <div className="field full row-between">
              <input
                className="input mono"
                style={{ maxWidth: 360 }}
                value={scenesRoot}
                onChange={(e) => setScenesRoot(e.target.value)}
                placeholder="/srv/aihot-platform/scenes"
              />
              <button type="submit" className="btn btn-primary btn-sm">
                + 添加 SSH 宿主机
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
