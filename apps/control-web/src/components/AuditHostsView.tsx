import { useCallback, useEffect, useMemo, useState } from "react";
import {
  studioApi,
  type CockpitReport,
  type CompatibilityAuditReport,
  type HostConfig,
  type SceneLogsResponse,
  type SceneSummary,
} from "../api.ts";
import { DistributionPanel } from "./DistributionPanel.tsx";
import { IconPlus, IconServer, InfoTip } from "./ui.tsx";

export interface AuditHostsViewProps {
  scenes: SceneSummary[];
  onRefresh: () => Promise<void>;
  onOpenScene: (id: string, tab?: string) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

type RuntimeFilter = "all" | "local" | "docker" | "multitenant";

const PHASE_LABELS: Record<string, string> = {
  applied: "运行中",
  stopped: "已停止",
  failed: "异常",
  downloading: "下载中",
  building: "构建中",
  migrating: "迁移中",
  syncing_sources: "同步信源",
  api_applied: "接口已切换",
  worker_draining: "任务排水中",
};

function formatTime(iso?: string): string {
  if (!iso) return "—";
  return iso.replace("T", " ").slice(0, 19);
}

function getRuntimeBadge(mode?: "local" | "docker" | "multitenant") {
  if (mode === "multitenant") return { label: "多租户共享", className: "badge-L1" };
  if (mode === "local") return { label: "本机进程", className: "badge-teal" };
  if (mode === "docker") return { label: "Docker 容器", className: "badge-L2" };
  return { label: "未接入", className: "badge-neutral" };
}

function getStatusBadge(scene: SceneSummary) {
  const phase = scene.heartbeat?.phase;
  if (phase === "applied") return { label: "运行中", className: "badge-L1" };
  if (phase === "stopped") return { label: "已停止", className: "badge-neutral" };
  if (phase === "failed") return { label: "异常", className: "badge-L3" };
  if (phase) return { label: PHASE_LABELS[phase] ?? phase, className: "badge-L2" };
  if (scene.activeVersion) return { label: "待连接", className: "badge-teal" };
  return { label: "草稿", className: "badge-neutral" };
}

export function AuditHostsView({ scenes, onRefresh, onOpenScene, onNotify }: AuditHostsViewProps) {
  const [modeFilter, setModeFilter] = useState<RuntimeFilter>("all");
  const [busySceneId, setBusySceneId] = useState<string | null>(null);
  const [workerBusyId, setWorkerBusyId] = useState<string | null>(null);

  // Logs modal state
  const [logScene, setLogScene] = useState<SceneSummary | null>(null);
  const [logTab, setLogTab] = useState<"api" | "worker" | "events">("api");
  const [logsLoading, setLogsLoading] = useState(false);
  const [logsData, setLogsData] = useState<SceneLogsResponse | null>(null);

  // Compatibility audit state
  const [targetVersion, setTargetVersion] = useState("1.1.0");
  const [auditing, setAuditing] = useState(false);
  const [auditReport, setAuditReport] = useState<CompatibilityAuditReport | null>(null);

  // Cockpit metrics state
  const [cockpit, setCockpit] = useState<CockpitReport | null>(null);

  // Host form state
  const [hosts, setHosts] = useState<HostConfig[]>([]);
  const [hostModalOpen, setHostModalOpen] = useState(false);
  const [editingHostId, setEditingHostId] = useState<string | null>(null);
  const [hostId, setHostId] = useState("");
  const [label, setLabel] = useState("");
  const [hostKind, setHostKind] = useState<"local" | "ssh">("ssh");
  const [hostRuntimeMode, setHostRuntimeMode] = useState<"local" | "docker" | "multitenant">("docker");
  const [mtApiUrl, setMtApiUrl] = useState("http://127.0.0.1:3100");
  const [mtDatabaseUrl, setMtDatabaseUrl] = useState("");
  const [mtControlToken, setMtControlToken] = useState("");
  const [sshHost, setSshHost] = useState("");
  const [sshUser, setSshUser] = useState("root");
  const [sshPort, setSshPort] = useState("22");
  const [scenesRoot, setScenesRoot] = useState("/srv/aihot-platform/scenes");
  const [engineRepoPath, setEngineRepoPath] = useState("");
  const [engineRef, setEngineRef] = useState("dev");
  const [pgAdminUrl, setPgAdminUrl] = useState("");
  const [pgContainer, setPgContainer] = useState("");
  const [portRangeStart, setPortRangeStart] = useState("3001");

  const loadHosts = useCallback(async () => {
    try {
      const res = await studioApi.listHosts();
      setHosts(res.hosts);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  }, [onNotify]);

  const loadCockpit = useCallback(async () => {
    try {
      const res = await studioApi.getCockpit();
      setCockpit(res);
    } catch {
      // Keep UI functional even if DB telemetry is unavailable.
    }
  }, []);

  useEffect(() => {
    void loadHosts();
    void loadCockpit();
  }, [loadHosts, loadCockpit]);

  const metricsMap = useMemo(() => {
    const map = new Map<string, CockpitReport["scenes"][number]>();
    for (const m of cockpit?.scenes ?? []) map.set(m.sceneId, m);
    return map;
  }, [cockpit]);

  const loadLogs = useCallback(
    async (sceneId: string, role: "api" | "worker") => {
      setLogsLoading(true);
      try {
        const res = await studioApi.getSceneLogs(sceneId, role, 150);
        setLogsData(res);
      } catch (err) {
        onNotify(err instanceof Error ? err.message : String(err), true);
      } finally {
        setLogsLoading(false);
      }
    },
    [onNotify],
  );

  function openLogsModal(scene: SceneSummary) {
    setLogScene(scene);
    setLogTab("api");
    setLogsData(null);
    void loadLogs(scene.id, "api");
  }

  async function handleStart(scene: SceneSummary) {
    setBusySceneId(scene.id);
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
      setBusySceneId(null);
    }
  }

  async function handleStop(scene: SceneSummary) {
    setBusySceneId(scene.id);
    try {
      await studioApi.stopScene(scene.id);
      onNotify(`已停止「${scene.displayName}」`);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusySceneId(null);
    }
  }

  async function handleToggleWorker(scene: SceneSummary) {
    const curr = Boolean(scene.heartbeat?.workerEnabled ?? scene.workerEnabled);
    setWorkerBusyId(scene.id);
    try {
      const res = await studioApi.setSceneWorker(scene.id, !curr);
      onNotify(
        res.restarted
          ? `已${res.workerEnabled ? "开启" : "关闭"}「${scene.displayName}」后台任务并自动生效`
          : `已保存「${scene.displayName}」后台任务开关，下次启动生效`,
      );
      await onRefresh();
      if (res.restarted) window.setTimeout(() => void onRefresh(), 2500);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setWorkerBusyId(null);
    }
  }

  async function handleRestart(scene: SceneSummary) {
    setBusySceneId(scene.id);
    try {
      await studioApi.restartScene(scene.id);
      onNotify(`已向「${scene.displayName}」发送优雅重启指令`);
      window.setTimeout(() => void onRefresh(), 1800);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusySceneId(null);
    }
  }

  const filteredScenes = useMemo(() => {
    if (modeFilter === "all") return scenes;
    return scenes.filter((s) => s.heartbeat?.runtimeMode === modeFilter);
  }, [scenes, modeFilter]);

  const filteredHosts = useMemo(() => {
    if (modeFilter === "all") return hosts;
    return hosts.filter((h) => (h.runtimeMode ?? "docker") === modeFilter);
  }, [hosts, modeFilter]);

  const onlineCount = useMemo(
    () => scenes.filter((s) => s.heartbeat?.phase === "applied").length,
    [scenes],
  );

  function startAddHost() {
    resetHostForm();
    setHostModalOpen(true);
  }

  function startEditHost(h: HostConfig) {
    setEditingHostId(h.id);
    setHostId(h.id);
    setLabel(h.label);
    setHostKind(h.kind);
    setHostRuntimeMode(h.runtimeMode ?? "docker");
    setSshHost(h.sshHost ?? "");
    setSshUser(h.sshUser ?? "root");
    setSshPort(String(h.sshPort ?? 22));
    setScenesRoot(h.scenesRoot);
    setEngineRepoPath(h.engineRepoPath ?? "");
    setEngineRef(h.engineRef ?? "dev");
    setPgAdminUrl(h.pgAdminUrl ?? "");
    setPgContainer(h.pgContainer ?? "");
    setPortRangeStart(String(h.portRangeStart ?? 3001));
    setMtApiUrl(h.mtApiUrl ?? "http://127.0.0.1:3100");
    setMtDatabaseUrl(h.mtDatabaseUrl ?? "");
    setMtControlToken(h.mtControlToken ?? "");
    setHostModalOpen(true);
  }

  function resetHostForm() {
    setEditingHostId(null);
    setHostId("");
    setLabel("");
    setHostKind("ssh");
    setHostRuntimeMode("docker");
    setSshHost("");
    setSshUser("root");
    setSshPort("22");
    setScenesRoot("/srv/aihot-platform/scenes");
    setEngineRepoPath("");
    setEngineRef("dev");
    setPgAdminUrl("");
    setPgContainer("");
    setPortRangeStart("3001");
    setMtApiUrl("http://127.0.0.1:3100");
    setMtDatabaseUrl("");
    setMtControlToken("");
  }

  async function saveHost(e: React.FormEvent) {
    e.preventDefault();
    try {
      await studioApi.saveHost({
        id: hostId.trim(),
        label: label.trim() || hostId.trim(),
        kind: hostKind,
        runtimeMode: hostRuntimeMode,
        ...(hostRuntimeMode === "local"
          ? {
              engineRepoPath: engineRepoPath.trim() || undefined,
              engineRef: engineRef.trim() || "dev",
              pgAdminUrl: pgAdminUrl.trim() || undefined,
              pgContainer: pgContainer.trim() || undefined,
              portRangeStart: Number(portRangeStart) || 3001,
            }
          : {}),
        ...(hostRuntimeMode === "multitenant"
          ? {
              engineRepoPath: engineRepoPath.trim() || undefined,
              mtApiUrl: mtApiUrl.trim() || undefined,
              mtDatabaseUrl: mtDatabaseUrl.trim() || undefined,
              mtControlToken: mtControlToken.trim() || undefined,
              pgContainer: pgContainer.trim() || undefined,
              portRangeStart: Number(portRangeStart) || 3100,
            }
          : {}),
        ...(hostKind === "ssh"
          ? {
              sshHost: sshHost.trim(),
              sshUser: sshUser.trim(),
              sshPort: Number(sshPort) || 22,
            }
          : {}),
        scenesRoot: scenesRoot.trim() || "/srv/aihot-platform/scenes",
      });
      const msg = editingHostId ? `已更新宿主机「${label.trim() || hostId.trim()}」` : "已添加宿主机节点";
      resetHostForm();
      setHostModalOpen(false);
      await loadHosts();
      onNotify(msg);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  }

  async function removeHost(id: string) {
    try {
      await studioApi.deleteHost(id);
      if (editingHostId === id) resetHostForm();
      await loadHosts();
      onNotify(`已移除宿主机 ${id}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  }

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

  return (
    <div className="page-wrap">
      <header className="page-head">
        <div className="page-head-main">
          <span className="page-eyebrow">
            <span className="page-eyebrow-dot" aria-hidden="true" />
            OPERATIONS COCKPIT · 双模运维
          </span>
          <div className="page-head-title">
            <h1>驾驶舱</h1>
            <InfoTip
              title="双模运维中心"
              content="统一纳管「本机进程（无 Docker）」与「Docker 容器」两种运行方式：上方直接查看并运维所有运行场景，下方维护宿主机节点与发版前兼容性巡检。"
            />
          </div>
          <p className="page-subtitle">实时观测跨场景抓取、精选与费用，零命令行一键启停</p>
        </div>
        <div className="page-head-meta">
          <div className="nav-pills" style={{ padding: 3 }}>
            {(
              [
                { key: "all", label: "全部" },
                { key: "multitenant", label: "多租户共享" },
                { key: "local", label: "本机进程" },
                { key: "docker", label: "Docker 容器" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                className={`nav-pill ${modeFilter === opt.key ? "active" : ""}`}
                style={{ padding: "4px 12px", fontSize: 12 }}
                onClick={() => setModeFilter(opt.key)}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <span className="badge badge-L1">在线 {onlineCount}/{scenes.length}</span>
          <span className="badge badge-neutral">
            <IconServer size={12} />
            {hosts.length} 节点
          </span>
        </div>
      </header>

      <div className="section-stack">
        {/* 0. 多场景运营驾驶舱 */}
        {cockpit && (
          <div className="cockpit-grid">
            <div className="cockpit-card">
              <span className="cockpit-label">24 小时抓取量</span>
              <span className="cockpit-value">{cockpit.totals.articles24h}</span>
              <span className="cockpit-sub">累计文章 {cockpit.totals.articlesTotal} · 事件 {cockpit.totals.storiesTotal}</span>
            </div>
            <div className="cockpit-card accent-emerald">
              <span className="cockpit-label">24 小时精选通过率</span>
              <span className="cockpit-value">{cockpit.totals.selectRate24h}%</span>
              <span className="cockpit-sub">
                24h 精选 {cockpit.totals.selected24h} 条 · 累计 {cockpit.totals.selectedTotal} 条
              </span>
            </div>
            <div className="cockpit-card accent-amber">
              <span className="cockpit-label">24 小时模型调用</span>
              <span className="cockpit-value">{cockpit.totals.llmCalls24h}</span>
              <span className="cockpit-sub">
                费用 {cockpit.totals.llmCurrency} {cockpit.totals.llmCost24h.toFixed(4)}
              </span>
            </div>
            <div className={`cockpit-card ${cockpit.totals.failingSources > 0 ? "accent-vermilion" : "accent-emerald"}`}>
              <span className="cockpit-label">场景在线与信源健康</span>
              <span className="cockpit-value">
                {cockpit.totals.onlineScenes}/{cockpit.totals.sceneCount}
              </span>
              <span className="cockpit-sub">
                启用信源 {cockpit.totals.enabledSources} · 异常 {cockpit.totals.failingSources}
              </span>
            </div>
          </div>
        )}

        {/* 1. 运行场景（置顶核心运维视图） */}
        <div className="card">
          <div className="card-header">
            <div className="title-with-tip">
              <h3>运行场景</h3>
              <InfoTip content="实时汇总每个场景的运行方式、线上版本、心跳时间、访问地址与后台任务状态，并支持一键重启与在线查看日志。" />
            </div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                void onRefresh();
                void loadHosts();
                void loadCockpit();
                onNotify("已刷新运行状态与运营指标");
              }}
            >
              刷新状态
            </button>
          </div>

          <div className="table-wrap">
            <table className="studio-table">
              <thead>
                <tr>
                  <th>场景</th>
                  <th>运行方式</th>
                  <th>状态 / 版本</th>
                  <th>访问与关键信息</th>
                  <th>最近心跳</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {filteredScenes.map((scene) => {
                  const hb = scene.heartbeat;
                  const rt = getRuntimeBadge(hb?.runtimeMode);
                  const st = getStatusBadge(scene);
                  const openUrl = hb?.siteUrl || (scene.domain ? `http://${scene.domain}` : null);
                  return (
                    <tr key={scene.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{scene.displayName}</div>
                        <div style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
                          <span className="mono">{scene.id}</span> · {scene.subject}
                        </div>
                      </td>
                      <td>
                        <span className={`badge ${rt.className}`}>{rt.label}</span>
                        {hb?.hostname && (
                          <div style={{ fontSize: 11, color: "var(--ink-muted)", marginTop: 3 }}>{hb.hostname}</div>
                        )}
                      </td>
                      <td>
                        <div className="status-cell">
                          <span className={`badge ${st.className}`}>
                            <span className="dot" />
                            {st.label}
                          </span>
                          <span className="mono" style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
                            {hb?.appliedVersion
                              ? `v${hb.appliedVersion}`
                              : scene.activeVersion
                                ? `v${scene.activeVersion}`
                                : "未发布"}
                          </span>
                        </div>
                      </td>
                      <td style={{ fontSize: 12.5 }}>
                        {hb?.runtimeMode === "local" ? (
                          <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                            <div className="chip-row">
                              {openUrl && (
                                <a
                                  href={openUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="mono"
                                  style={{ color: "var(--teal)", textDecoration: "none", fontWeight: 500 }}
                                >
                                  {openUrl}
                                </a>
                              )}
                              <button
                                type="button"
                                role="switch"
                                aria-checked={Boolean(hb.workerEnabled)}
                                className={`worker-switch ${hb.workerEnabled ? "on" : ""}`}
                                disabled={workerBusyId === scene.id}
                                title={hb.workerEnabled ? "点击关闭后台抓取与总结 Worker" : "点击开启后台抓取与总结 Worker"}
                                onClick={() => void handleToggleWorker(scene)}
                              >
                                <span className="worker-switch-track">
                                  <span className="worker-switch-thumb" />
                                </span>
                                <span>
                                  {workerBusyId === scene.id
                                    ? "切换中…"
                                    : hb.workerEnabled
                                      ? "Worker 已开启"
                                      : "Worker 已关闭"}
                                </span>
                              </button>
                            </div>
                            {hb.sceneDir && (
                              <span className="mono" style={{ fontSize: 11, color: "var(--ink-muted)" }}>
                                {hb.sceneDir}
                              </span>
                            )}
                            {(() => {
                              const m = metricsMap.get(scene.id);
                              if (!m || !m.available) return null;
                              const rate = m.articles24h > 0 ? ((m.selected24h / m.articles24h) * 100).toFixed(1) : "0.0";
                              return (
                                <span style={{ fontSize: 11, color: "var(--ink-soft)" }}>
                                  24h 抓取 <strong>{m.articles24h}</strong> · 精选 <strong>{m.selected24h}</strong> ({rate}%) · 调用{" "}
                                  <strong>{m.llmCalls24h}</strong>
                                  {m.latestDailyKey ? ` · 日报 ${m.latestDailyKey}` : ""}
                                </span>
                              );
                            })()}
                          </div>
                        ) : (
                          <div>
                            <div className="mono">{scene.domain}</div>
                            {hb?.message && (
                              <div style={{ fontSize: 11, color: "var(--ink-muted)", marginTop: 2 }}>{hb.message}</div>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="mono" style={{ fontSize: 12, color: "var(--ink-soft)" }}>
                        {formatTime(hb?.lastSeenAt)}
                      </td>
                      <td>
                        <div className="ops-actions-stack">
                          <div className="ops-actions-row">
                            {hb?.phase === "applied" ? (
                              <>
                                {openUrl && (
                                  <a
                                    href={openUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="btn btn-sm"
                                    style={{ textDecoration: "none" }}
                                  >
                                    打开站点
                                  </a>
                                )}
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  disabled={busySceneId === scene.id}
                                  onClick={() => void handleStop(scene)}
                                >
                                  {busySceneId === scene.id ? "停止中…" : "停止"}
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  disabled={busySceneId === scene.id}
                                  onClick={() => void handleRestart(scene)}
                                >
                                  重启
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                disabled={busySceneId === scene.id}
                                onClick={() => void handleStart(scene)}
                              >
                                {busySceneId === scene.id ? "启动中…" : "启动"}
                              </button>
                            )}
                          </div>
                          <div className="ops-actions-row">
                            <button type="button" className="btn btn-sm" onClick={() => openLogsModal(scene)}>
                              日志
                            </button>
                            <button type="button" className="btn btn-sm" onClick={() => onOpenScene(scene.id)}>
                              配置
                            </button>
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredScenes.length === 0 && (
                  <tr>
                    <td colSpan={6} style={{ textAlign: "center", color: "var(--ink-muted)", padding: 28 }}>
                      当前筛选下暂无运行场景
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* 2. 分发与告警中心 */}
        <DistributionPanel onNotify={onNotify} />

        {/* 3. 宿主机管理（同时支持本机进程与 Docker） */}
        <div className="card">
          <div className="card-header">
            <div className="title-with-tip">
              <h3>宿主机管理</h3>
              <InfoTip content="支持纳管本机进程（无 Docker）、本机 Docker 与远程 SSH Docker 节点；点击「编辑」可修改默认本机节点的运行方式与根目录。" />
            </div>
            <div className="chip-row">
              <span style={{ fontSize: 12, color: "var(--ink-muted)" }}>共 {filteredHosts.length} 台</span>
              <button type="button" className="btn btn-primary btn-sm" onClick={startAddHost}>
                <IconPlus size={13} />
                添加宿主机节点
              </button>
            </div>
          </div>

          <div className="table-wrap">
            <table className="studio-table">
              <thead>
                <tr>
                  <th>标识 / 名称</th>
                  <th>运行方式</th>
                  <th>连接方式</th>
                  <th>场景根目录</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {filteredHosts.map((h) => {
                  const rt = getRuntimeBadge(h.runtimeMode ?? "docker");
                  return (
                    <tr key={h.id}>
                      <td>
                        <strong>{h.label}</strong>
                        <div className="mono" style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
                          {h.id}
                        </div>
                      </td>
                      <td>
                        <span className={`badge ${rt.className}`}>{rt.label}</span>
                      </td>
                      <td className="mono" style={{ fontSize: 12 }}>
                        {h.kind === "ssh" ? `SSH · ${h.sshUser}@${h.sshHost}:${h.sshPort ?? 22}` : "本机"}
                      </td>
                      <td className="mono" style={{ fontSize: 12 }}>
                        {h.scenesRoot}
                      </td>
                      <td>
                        <div className="chip-row">
                          <button type="button" className="btn btn-sm" onClick={() => startEditHost(h)}>
                            编辑
                          </button>
                          {h.id !== "local" && (
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void removeHost(h.id)}>
                              移除
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredHosts.length === 0 && (
                  <tr>
                    <td colSpan={5} style={{ textAlign: "center", color: "var(--ink-muted)", padding: 22 }}>
                      当前筛选下暂无宿主机节点
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* 3. 引擎兼容性干跑巡检 */}
        <div className="card">
          <div className="card-header">
            <div className="title-with-tip">
              <h3>引擎兼容性干跑巡检</h3>
              <InfoTip content="上游引擎发版前输入目标版本号，系统会在隔离临时目录中为每个场景执行完整校验与编译验证。" />
            </div>
            <form onSubmit={runAudit} className="chip-row">
              <input
                className="input mono"
                style={{ width: 130 }}
                value={targetVersion}
                onChange={(e) => setTargetVersion(e.target.value)}
                placeholder="目标版本号"
                required
              />
              <button type="submit" className="btn btn-primary btn-sm" disabled={auditing}>
                {auditing ? "巡检中…" : "全场景巡检"}
              </button>
            </form>
          </div>

          {!auditReport ? (
            <p style={{ margin: 0, color: "var(--ink-muted)" }}>暂未执行巡检，输入版本号后点击「全场景巡检」。</p>
          ) : (
            <div className="section-stack" style={{ gap: 12 }}>
              <div className={`callout ${auditReport.failed === 0 ? "ok" : "warn"}`}>
                目标版本 <strong className="mono">{auditReport.targetEngineVersion}</strong>：共 {auditReport.total} 个场景，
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
                      <th>编译指纹</th>
                      <th>耗时</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditReport.results.map((r) => (
                      <tr key={r.sceneId}>
                        <td className="mono">
                          <strong>{r.sceneId}</strong>
                        </td>
                        <td className="mono" style={{ fontSize: 12 }}>
                          {r.previousEngineVersion} → {r.targetEngineVersion}
                        </td>
                        <td>
                          <span className={`badge ${r.ok ? "badge-L1" : "badge-L3"}`}>
                            {r.ok ? "通过" : "不兼容"}
                          </span>
                        </td>
                        <td style={{ fontSize: 12 }}>
                          {r.errors.length} 错 / {r.warnings.length} 警
                          {r.incompatibleModules.length > 0 && (
                            <div className="mono" style={{ color: "var(--vermilion)" }}>
                              {r.incompatibleModules.join("; ")}
                            </div>
                          )}
                        </td>
                        <td className="mono" style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
                          {r.manifestHash ? `${r.manifestHash.slice(0, 16)}…` : "—"}
                        </td>
                        <td className="mono" style={{ fontSize: 12 }}>
                          {r.durationMs}ms
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 宿主机新增/编辑弹窗 */}
      {hostModalOpen && (
        <div
          className="modal-backdrop"
          onClick={() => {
            setHostModalOpen(false);
            resetHostForm();
          }}
        >
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>{editingHostId ? "编辑宿主机节点" : "添加宿主机节点"}</h2>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setHostModalOpen(false);
                  resetHostForm();
                }}
              >
                关闭
              </button>
            </div>
            <form onSubmit={saveHost} className="form-grid">
              <div className="field">
                <label>宿主机标识</label>
                <input
                  className="input mono"
                  disabled={Boolean(editingHostId)}
                  placeholder="如：node-hk-01"
                  value={hostId}
                  onChange={(e) => setHostId(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label>显示名称</label>
                <input
                  className="input"
                  placeholder="如：本机开发环境 / 香港节点"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                />
              </div>
              <div className="field">
                <label>运行方式</label>
                <select
                  className="select"
                  value={hostRuntimeMode}
                  onChange={(e) => {
                    const v = e.target.value;
                    setHostRuntimeMode(v === "multitenant" ? "multitenant" : v === "local" ? "local" : "docker");
                  }}
                >
                  <option value="multitenant">多租户共享引擎（高密度）</option>
                  <option value="local">本机进程（无 Docker）</option>
                  <option value="docker">Docker 容器</option>
                </select>
              </div>
              <div className="field">
                <label>连接方式</label>
                <select
                  className="select"
                  value={hostKind}
                  onChange={(e) => setHostKind(e.target.value === "ssh" ? "ssh" : "local")}
                >
                  <option value="local">本机</option>
                  <option value="ssh">SSH 远程</option>
                </select>
              </div>
              {hostKind === "ssh" && (
                <>
                  <div className="field">
                    <label>SSH 主机 / IP</label>
                    <input
                      className="input mono"
                      placeholder="10.0.1.25"
                      value={sshHost}
                      onChange={(e) => setSshHost(e.target.value)}
                      required
                    />
                  </div>
                  <div className="field">
                    <label>SSH 用户 / 端口</label>
                    <div style={{ display: "flex", gap: 8 }}>
                      <input className="input mono" value={sshUser} onChange={(e) => setSshUser(e.target.value)} required />
                      <input
                        className="input mono"
                        style={{ width: 88 }}
                        value={sshPort}
                        onChange={(e) => setSshPort(e.target.value)}
                      />
                    </div>
                  </div>
                </>
              )}
              <div className="field full">
                <label>场景根目录</label>
                <input
                  className="input mono"
                  value={scenesRoot}
                  onChange={(e) => setScenesRoot(e.target.value)}
                  placeholder="场景根目录，如 /Users/huhua/study/ai/aihot-scenes"
                />
              </div>
              {hostRuntimeMode === "local" && (
                <>
                  <div className="field full">
                    <label>
                      AIHOT 引擎仓库路径
                      <InfoTip content="点击「启动」时自动以 git worktree 只读检出独立运行副本，不会修改原仓库。" />
                    </label>
                    <input
                      className="input mono"
                      value={engineRepoPath}
                      onChange={(e) => setEngineRepoPath(e.target.value)}
                      placeholder="/Users/huhua/study/ai/AIHOT"
                    />
                  </div>
                  <div className="field">
                    <label>默认引擎分支</label>
                    <input
                      className="input mono"
                      value={engineRef}
                      onChange={(e) => setEngineRef(e.target.value)}
                      placeholder="dev"
                    />
                  </div>
                  <div className="field">
                    <label>起始端口</label>
                    <input
                      className="input mono"
                      type="number"
                      value={portRangeStart}
                      onChange={(e) => setPortRangeStart(e.target.value)}
                      placeholder="3001"
                    />
                  </div>
                  <div className="field">
                    <label>PostgreSQL 管理连接</label>
                    <input
                      className="input mono"
                      value={pgAdminUrl}
                      onChange={(e) => setPgAdminUrl(e.target.value)}
                      placeholder="postgres://aihot:aihot@127.0.0.1:5432"
                    />
                  </div>
                  <div className="field">
                    <label>PG 容器名（选填）</label>
                    <input
                      className="input mono"
                      value={pgContainer}
                      onChange={(e) => setPgContainer(e.target.value)}
                      placeholder="如：aihot-dev-db"
                    />
                  </div>
                </>
              )}
              {hostRuntimeMode === "multitenant" && (
                <>
                  <div className="field full">
                    <label>
                      多租户引擎 API 地址
                      <InfoTip content="指向运行 AIHOT multi-tenant 分支的唯一共享 mt-api 地址，新建/发布场景将秒级热推至此引擎。" />
                    </label>
                    <input
                      className="input mono"
                      value={mtApiUrl}
                      onChange={(e) => setMtApiUrl(e.target.value)}
                      placeholder="http://127.0.0.1:3100"
                    />
                  </div>
                  <div className="field full">
                    <label>共享 PostgreSQL 数据库连接（Schema-per-Scene）</label>
                    <input
                      className="input mono"
                      value={mtDatabaseUrl}
                      onChange={(e) => setMtDatabaseUrl(e.target.value)}
                      placeholder="postgres://aihot:aihot@127.0.0.1:5432/aihot_mt"
                    />
                  </div>
                  <div className="field">
                    <label>控制令牌（选填）</label>
                    <input
                      className="input mono"
                      type="password"
                      value={mtControlToken}
                      onChange={(e) => setMtControlToken(e.target.value)}
                      placeholder="与 MT_CONTROL_TOKEN 一致"
                    />
                  </div>
                  <div className="field">
                    <label>PG 容器名（选填）</label>
                    <input
                      className="input mono"
                      value={pgContainer}
                      onChange={(e) => setPgContainer(e.target.value)}
                      placeholder="如：aihot-dev-db"
                    />
                  </div>
                  <div className="field full">
                    <label>AIHOT multi-tenant 引擎目录（选填，用于自动拉起）</label>
                    <input
                      className="input mono"
                      value={engineRepoPath}
                      onChange={(e) => setEngineRepoPath(e.target.value)}
                      placeholder="/Users/huhua/study/ai/AIHOT"
                    />
                  </div>
                </>
              )}
              <div className="field full row-between" style={{ marginTop: 6, justifyContent: "flex-end", gap: 10 }}>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setHostModalOpen(false);
                    resetHostForm();
                  }}
                >
                  取消
                </button>
                <button type="submit" className="btn btn-primary">
                  {editingHostId ? "保存节点修改" : "确认添加"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 运行日志弹窗 */}
      {logScene && (
        <div className="modal-backdrop" onClick={() => setLogScene(null)}>
          <div className="modal" style={{ maxWidth: 820 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div className="title-with-tip">
                <h2>{logScene.displayName} · 运行日志</h2>
                <span className={`badge ${getRuntimeBadge(logScene.heartbeat?.runtimeMode).className}`}>
                  {getRuntimeBadge(logScene.heartbeat?.runtimeMode).label}
                </span>
              </div>
              <div className="chip-row">
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={logsLoading}
                  onClick={() => void loadLogs(logScene.id, logTab === "worker" ? "worker" : "api")}
                >
                  {logsLoading ? "刷新中…" : "刷新日志"}
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setLogScene(null)}>
                  关闭
                </button>
              </div>
            </div>

            <div className="segmented" style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
              <button
                type="button"
                className={logTab === "api" ? "active" : ""}
                onClick={() => {
                  setLogTab("api");
                  void loadLogs(logScene.id, "api");
                }}
              >
                API 日志
              </button>
              <button
                type="button"
                className={logTab === "worker" ? "active" : ""}
                onClick={() => {
                  setLogTab("worker");
                  void loadLogs(logScene.id, "worker");
                }}
              >
                Worker 日志
              </button>
              <button
                type="button"
                className={logTab === "events" ? "active" : ""}
                onClick={() => setLogTab("events")}
              >
                部署事件
              </button>
            </div>

            {logTab === "events" ? (
              <div className="table-wrap" style={{ maxHeight: 380, overflowY: "auto" }}>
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
                    {(logsData?.events ?? []).map((evt) => (
                      <tr key={evt.id}>
                        <td className="mono" style={{ fontSize: 12 }}>
                          {formatTime(evt.timestamp)}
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
                        <td style={{ fontSize: 12.5 }}>{evt.message ?? "—"}</td>
                      </tr>
                    ))}
                    {(logsData?.events ?? []).length === 0 && (
                      <tr>
                        <td colSpan={5} style={{ textAlign: "center", color: "var(--ink-muted)", padding: 24 }}>
                          暂无部署事件记录
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            ) : logsData?.mode === "local" ? (
              <div>
                {logsData.logPath && (
                  <div className="mono" style={{ fontSize: 11.5, color: "var(--ink-muted)", marginBottom: 8 }}>
                    {logsData.logPath}
                  </div>
                )}
                <pre className="code-block" style={{ maxHeight: 380, overflowY: "auto", whiteSpace: "pre-wrap" }}>
                  {logsData.content || "（暂无日志输出）"}
                </pre>
              </div>
            ) : (
              <div className="callout">
                当前场景不是本机进程模式（或尚未上报运行目录），请切换到「部署事件」查看发布流水。
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
