import { useCallback, useEffect, useState } from "react";
import {
  studioApi,
  type AlertRulesConfig,
  type ChannelKind,
  type DeliveryLogRecord,
  type NotificationChannelView,
} from "../api.ts";
import { IconPlus, InfoTip } from "./ui.tsx";

export interface DistributionPanelProps {
  onNotify: (msg: string, isError?: boolean) => void;
}

type PanelTab = "channels" | "alerts" | "logs";

const CHANNEL_META: Record<ChannelKind, { label: string; badge: string; hint: string }> = {
  feishu: { label: "飞书机器人", badge: "badge-teal", hint: "交互式卡片 · 支持可选签名校验" },
  dingtalk: { label: "钉钉机器人", badge: "badge-L2", hint: "Markdown 消息 · 支持可选加签" },
  wecom: { label: "企业微信", badge: "badge-L1", hint: "群机器人 Markdown 消息" },
  telegram: { label: "Telegram", badge: "badge-neutral", hint: "Bot API HTML 排版推送" },
  webhook: { label: "通用 Webhook", badge: "badge-neutral", hint: "结构化 JSON · 支持 HMAC-SHA256 签名" },
};

const CATEGORY_META: Record<DeliveryLogRecord["category"], { label: string; badge: string }> = {
  digest: { label: "内容分发", badge: "badge-teal" },
  alert: { label: "运维告警", badge: "badge-L3" },
  test: { label: "连通测试", badge: "badge-neutral" },
};

function formatTime(iso?: string): string {
  if (!iso) return "—";
  return iso.replace("T", " ").slice(0, 19);
}

export function DistributionPanel({ onNotify }: DistributionPanelProps) {
  const [tab, setTab] = useState<PanelTab>("channels");
  const [channels, setChannels] = useState<NotificationChannelView[]>([]);
  const [rules, setRules] = useState<AlertRulesConfig | null>(null);
  const [logs, setLogs] = useState<DeliveryLogRecord[]>([]);

  const [testingId, setTestingId] = useState<string | null>(null);
  const [savingRules, setSavingRules] = useState(false);
  const [checkingAlerts, setCheckingAlerts] = useState(false);

  // Channel modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<NotificationChannelView | null>(null);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<ChannelKind>("feishu");
  const [enabled, setEnabled] = useState(true);
  const [target, setTarget] = useState("");
  const [secret, setSecret] = useState("");
  const [clearSecret, setClearSecret] = useState(false);
  const [chatId, setChatId] = useState("");
  const [savingChannel, setSavingChannel] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [chRes, ruleRes, logRes] = await Promise.all([
        studioApi.listChannels(),
        studioApi.getAlertRules(),
        studioApi.listDeliveryLogs({ limit: 40 }),
      ]);
      setChannels(chRes.channels);
      setRules(ruleRes.rules);
      setLogs(logRes.logs);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  function openAddChannel() {
    setEditing(null);
    setName("");
    setKind("feishu");
    setEnabled(true);
    setTarget("");
    setSecret("");
    setClearSecret(false);
    setChatId("");
    setModalOpen(true);
  }

  function openEditChannel(ch: NotificationChannelView) {
    setEditing(ch);
    setName(ch.name);
    setKind(ch.kind);
    setEnabled(ch.enabled);
    setTarget("");
    setSecret("");
    setClearSecret(false);
    setChatId(ch.chatId ?? "");
    setModalOpen(true);
  }

  async function handleSaveChannel(e: React.FormEvent) {
    e.preventDefault();
    setSavingChannel(true);
    try {
      await studioApi.saveChannel({
        ...(editing ? { id: editing.id } : {}),
        name: name.trim(),
        kind,
        enabled,
        ...(target.trim() ? { target: target.trim() } : {}),
        ...(secret.trim() ? { secret: secret.trim() } : {}),
        ...(clearSecret ? { clearSecret: true } : {}),
        ...(kind === "telegram" ? { chatId: chatId.trim() } : {}),
      });
      onNotify(editing ? `已更新通道「${name.trim()}」` : `已添加通道「${name.trim()}」`);
      setModalOpen(false);
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingChannel(false);
    }
  }

  async function handleToggleChannel(ch: NotificationChannelView) {
    try {
      await studioApi.saveChannel({ id: ch.id, name: ch.name, kind: ch.kind, enabled: !ch.enabled });
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  }

  async function handleTestChannel(ch: NotificationChannelView) {
    setTestingId(ch.id);
    try {
      const res = await studioApi.testChannel(ch.id);
      if (res.ok) {
        onNotify(`通道「${ch.name}」测试消息发送成功`);
      } else {
        onNotify(`通道测试失败：${res.error || "未知错误"}`, true);
      }
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setTestingId(null);
    }
  }

  async function handleDeleteChannel(ch: NotificationChannelView) {
    if (!window.confirm(`确定删除推送通道「${ch.name}」？`)) return;
    try {
      await studioApi.deleteChannel(ch.id);
      onNotify(`已删除通道「${ch.name}」`);
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  }

  function toggleAlertChannel(channelId: string) {
    if (!rules) return;
    const set = new Set(rules.channelIds);
    if (set.has(channelId)) set.delete(channelId);
    else set.add(channelId);
    setRules({ ...rules, channelIds: Array.from(set) });
  }

  async function handleSaveRules(e: React.FormEvent) {
    e.preventDefault();
    if (!rules) return;
    setSavingRules(true);
    try {
      const res = await studioApi.saveAlertRules(rules);
      setRules(res.rules);
      onNotify("运维告警规则已保存");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingRules(false);
    }
  }

  async function handleCheckAlerts() {
    setCheckingAlerts(true);
    try {
      const res = await studioApi.checkAlerts(true);
      onNotify(`已巡检 ${res.checkedScenes} 个场景：命中 ${res.triggered} 条，发送 ${res.sent} 成功 / ${res.failed} 失败`, res.failed > 0);
      await loadAll();
      setTab("logs");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setCheckingAlerts(false);
    }
  }

  return (
    <div className="card">
      <div className="card-header">
        <div className="title-with-tip">
          <h3>分发与告警中心</h3>
          <InfoTip content="统一管理全局推送通道（飞书、钉钉、企微、Telegram、Webhook），凭证使用 AES-256-GCM 加密存储；各场景可在工作台「模块与密钥 → 内容自动分发」中勾选复用。" />
        </div>
        <div className="chip-row" style={{ alignItems: "center", gap: 10, flexWrap: "nowrap" }}>
          <div className="inline-tabs" role="tablist">
            <button type="button" className={tab === "channels" ? "active" : ""} onClick={() => setTab("channels")}>
              推送通道
            </button>
            <button type="button" className={tab === "alerts" ? "active" : ""} onClick={() => setTab("alerts")}>
              运维告警
            </button>
            <button type="button" className={tab === "logs" ? "active" : ""} onClick={() => setTab("logs")}>
              发送记录
            </button>
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={openAddChannel}>
            <IconPlus size={13} />
            添加通道
          </button>
        </div>
      </div>

      {tab === "channels" && (
        <div className="table-wrap">
          <table className="studio-table">
            <thead>
              <tr>
                <th>名称</th>
                <th>平台</th>
                <th>脱敏地址 / 凭据</th>
                <th>状态</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {channels.map((ch) => {
                const meta = CHANNEL_META[ch.kind];
                return (
                  <tr key={ch.id}>
                    <td style={{ whiteSpace: "nowrap" }}>
                      <strong>{ch.name}</strong>
                      {ch.hasSecret && (
                        <span className="badge badge-neutral" style={{ marginLeft: 6, fontSize: 10 }}>
                          已加签
                        </span>
                      )}
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      <span className={`badge ${meta.badge}`}>{meta.label}</span>
                    </td>
                    <td className="mono" style={{ fontSize: 12, color: "var(--ink-soft)" }}>
                      {ch.maskedTarget}
                      {ch.kind === "telegram" && ch.chatId ? ` · ${ch.chatId}` : ""}
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      <button
                        type="button"
                        className={`worker-switch ${ch.enabled ? "on" : ""}`}
                        onClick={() => void handleToggleChannel(ch)}
                        title={ch.enabled ? "点击停用通道" : "点击启用通道"}
                      >
                        <span className="worker-switch-track">
                          <span className="worker-switch-thumb" />
                        </span>
                        <span>{ch.enabled ? "已启用" : "已停用"}</span>
                      </button>
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      <div className="chip-row" style={{ flexWrap: "nowrap" }}>
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={testingId === ch.id}
                          onClick={() => void handleTestChannel(ch)}
                        >
                          {testingId === ch.id ? "发送中…" : "测试"}
                        </button>
                        <button type="button" className="btn btn-sm" onClick={() => openEditChannel(ch)}>
                          编辑
                        </button>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => void handleDeleteChannel(ch)}>
                          删除
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {channels.length === 0 && (
                <tr>
                  <td colSpan={5} style={{ textAlign: "center", color: "var(--ink-muted)", padding: 24 }}>
                    尚未配置推送通道，点击右上角「添加通道」接入飞书、钉钉、企微、Telegram 或 Webhook。
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === "alerts" && rules && (
        <form onSubmit={handleSaveRules} className="section-stack" style={{ gap: 16 }}>
          <div className="row-between">
            <label className="chip-check" style={{ fontWeight: 600 }}>
              <input
                type="checkbox"
                checked={rules.enabled}
                onChange={(e) => setRules({ ...rules, enabled: e.target.checked })}
              />
              <span>开启自动运维告警巡检（每分钟检测，同类冷却防轰炸）</span>
            </label>
            <div className="chip-row" style={{ flexWrap: "nowrap" }}>
              <button type="button" className="btn btn-sm" disabled={checkingAlerts} onClick={() => void handleCheckAlerts()}>
                {checkingAlerts ? "巡检中…" : "立即巡检"}
              </button>
              <button type="submit" className="btn btn-primary btn-sm" disabled={savingRules}>
                {savingRules ? "保存中…" : "保存规则"}
              </button>
            </div>
          </div>

          <div className="form-grid">
            <div className="field full">
              <label>接收告警通道</label>
              {channels.length === 0 ? (
                <div style={{ fontSize: 12.5, color: "var(--ink-muted)" }}>
                  请先在「推送通道」标签中添加至少一个通道。
                </div>
              ) : (
                <div className="channel-pick-grid">
                  {channels.map((ch) => {
                    const checked = rules.channelIds.includes(ch.id);
                    return (
                      <label key={ch.id} className={`channel-pick-chip ${checked ? "active" : ""}`}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleAlertChannel(ch.id)}
                        />
                        <span>{ch.name}</span>
                        <span className="channel-pick-sub">{CHANNEL_META[ch.kind].label}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="field">
              <label>
                冷却时间（分钟）
                <InfoTip content="同一场景同一类告警在冷却期内只发送一次，防止持续故障轰炸群消息；设为 0 表示不冷却。" />
              </label>
              <input
                className="input mono"
                type="number"
                min={0}
                max={1440}
                value={rules.cooldownMinutes}
                onChange={(e) => setRules({ ...rules, cooldownMinutes: Number(e.target.value) })}
              />
            </div>

            <div className="field">
              <label>实例异常告警</label>
              <label className="chip-check" style={{ height: 38 }}>
                <input
                  type="checkbox"
                  checked={rules.onInstanceFailed}
                  onChange={(e) => setRules({ ...rules, onInstanceFailed: e.target.checked })}
                />
                <span>场景心跳变为「异常」时立即推送</span>
              </label>
            </div>

            <div className="field">
              <label>
                信源连续失败阈值
                <InfoTip content="某场景内连续失败的启用信源数达到该值时触发告警；设为 0 表示关闭。" />
              </label>
              <input
                className="input mono"
                type="number"
                min={0}
                value={rules.failingSourcesThreshold}
                onChange={(e) => setRules({ ...rules, failingSourcesThreshold: Number(e.target.value) })}
              />
            </div>

            <div className="field">
              <label>
                24 小时模型费用阈值（USD）
                <InfoTip content="某场景过去 24h 模型调用累计费用达到该值时触发告警；设为 0 表示关闭。" />
              </label>
              <input
                className="input mono"
                type="number"
                min={0}
                step="0.1"
                value={rules.dailyCostLimitUsd}
                onChange={(e) => setRules({ ...rules, dailyCostLimitUsd: Number(e.target.value) })}
              />
            </div>
          </div>
        </form>
      )}

      {tab === "logs" && (
        <div className="table-wrap">
          <table className="studio-table">
            <thead>
              <tr>
                <th>时间</th>
                <th>类别</th>
                <th>场景</th>
                <th>通道</th>
                <th>标题与结果</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((log) => {
                const cat = CATEGORY_META[log.category];
                return (
                  <tr key={log.id}>
                    <td className="mono" style={{ fontSize: 12, whiteSpace: "nowrap" }}>
                      {formatTime(log.createdAt)}
                    </td>
                    <td>
                      <span className={`badge ${cat.badge}`}>{cat.label}</span>
                    </td>
                    <td style={{ fontSize: 12.5 }}>{log.sceneName || log.sceneId || "—"}</td>
                    <td style={{ fontSize: 12.5 }}>
                      {log.channelName}
                      <div style={{ fontSize: 11, color: "var(--ink-muted)" }}>{CHANNEL_META[log.channelKind].label}</div>
                    </td>
                    <td style={{ fontSize: 12.5 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <span className={`badge ${log.status === "ok" ? "badge-L1" : "badge-L3"}`}>
                          {log.status === "ok" ? "成功" : "失败"}
                        </span>
                        <strong>{log.title}</strong>
                      </div>
                      {log.error && (
                        <div className="mono" style={{ fontSize: 11.5, color: "var(--vermilion)", marginTop: 3 }}>
                          {log.error}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
              {logs.length === 0 && (
                <tr>
                  <td colSpan={5} style={{ textAlign: "center", color: "var(--ink-muted)", padding: 24 }}>
                    暂无推送记录，可在「推送通道」点击「测试」或从场景工作台发起预览推送。
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {modalOpen && (
        <div className="modal-backdrop" onClick={() => setModalOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>{editing ? "编辑推送通道" : "添加推送通道"}</h2>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setModalOpen(false)}>
                关闭
              </button>
            </div>

            <form onSubmit={handleSaveChannel} className="form-grid">
              <div className="field">
                <label>通道名称</label>
                <input
                  className="input"
                  placeholder="如：AI 日报飞书群"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </div>

              <div className="field">
                <label>平台类型</label>
                <select
                  className="select"
                  value={kind}
                  disabled={Boolean(editing)}
                  onChange={(e) => setKind(e.target.value as ChannelKind)}
                >
                  {(Object.keys(CHANNEL_META) as ChannelKind[]).map((k) => (
                    <option key={k} value={k}>
                      {CHANNEL_META[k].label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field full" style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                {CHANNEL_META[kind].hint}
              </div>

              <div className="field full">
                <label>
                  {kind === "telegram" ? "Bot Token" : "Webhook 地址"}
                  {editing ? "（留空保留原值）" : ""}
                </label>
                <input
                  className="input mono"
                  type="password"
                  placeholder={
                    editing
                      ? `当前：${editing.maskedTarget}`
                      : kind === "telegram"
                        ? "123456:ABC-DEF..."
                        : "https://..."
                  }
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                  required={!editing}
                />
              </div>

              {kind === "telegram" ? (
                <div className="field full">
                  <label>Chat ID</label>
                  <input
                    className="input mono"
                    placeholder="-1001234567890 或 @channel_name"
                    value={chatId}
                    onChange={(e) => setChatId(e.target.value)}
                    required
                  />
                </div>
              ) : kind !== "wecom" ? (
                <div className="field full">
                  <label>
                    签名密钥（选填{editing?.hasSecret ? "，已设置" : ""}）
                    <InfoTip content="飞书/钉钉支持机器人安全加签；通用 Webhook 会在请求头附加 X-AIHOT-Signature-256。" />
                  </label>
                  <input
                    className="input mono"
                    type="password"
                    placeholder={editing?.hasSecret ? "留空保持不变" : "如机器人开启了签名校验，请填写密钥"}
                    value={secret}
                    onChange={(e) => {
                      setSecret(e.target.value);
                      if (e.target.value) setClearSecret(false);
                    }}
                  />
                  {editing?.hasSecret && (
                    <label className="chip-check" style={{ marginTop: 4, fontSize: 12 }}>
                      <input
                        type="checkbox"
                        checked={clearSecret}
                        onChange={(e) => setClearSecret(e.target.checked)}
                      />
                      <span>清除已保存的签名密钥</span>
                    </label>
                  )}
                </div>
              ) : null}

              <div className="field full">
                <label className="chip-check">
                  <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
                  <span>保存后立即启用该通道</span>
                </label>
              </div>

              <div className="field full modal-actions">
                <button type="button" className="btn" onClick={() => setModalOpen(false)}>
                  取消
                </button>
                <button type="submit" className="btn btn-primary" disabled={savingChannel}>
                  {savingChannel ? "保存中…" : editing ? "保存修改" : "添加通道"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
