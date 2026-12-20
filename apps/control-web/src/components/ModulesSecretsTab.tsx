import { useCallback, useEffect, useState } from "react";
import {
  studioApi,
  type DeliveryMode,
  type DigestPreview,
  type ModuleMeta,
  type NotificationChannelView,
  type SceneDeliveryConfig,
  type SecretSummary,
  type SerializedSceneBundle,
} from "../api.ts";
import { InfoTip, OptionalSection } from "./ui.tsx";

export interface ModulesSecretsTabProps {
  sceneId: string;
  bundle: SerializedSceneBundle;
  modules: ModuleMeta[];
  secrets: SecretSummary[];
  onChange: (next: SerializedSceneBundle) => void;
  onRefreshSecrets: () => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function ModulesSecretsTab({
  sceneId,
  bundle,
  modules,
  secrets,
  onChange,
  onRefreshSecrets,
  onNotify,
}: ModulesSecretsTabProps) {
  const [secKey, setSecKey] = useState("");
  const [secVal, setSecVal] = useState("");
  const [savingSecret, setSavingSecret] = useState(false);

  // Save as community blueprint modal
  const [bpModalOpen, setBpModalOpen] = useState(false);
  const [bpName, setBpName] = useState(`${bundle.site.SITE.name} 蓝图`);
  const [bpDesc, setBpDesc] = useState(bundle.site.SITE.description || "");
  const [savingBp, setSavingBp] = useState(false);

  async function handleSaveAsBlueprint(e: React.FormEvent) {
    e.preventDefault();
    setSavingBp(true);
    try {
      const res = await studioApi.saveSceneAsBlueprint(sceneId, {
        name: bpName.trim(),
        description: bpDesc.trim(),
      });
      setBpModalOpen(false);
      onNotify(`已保存为社区蓝图「${res.blueprint.name}」，可在「插件库 → 行业蓝图市场」复用`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingBp(false);
    }
  }

  // Scene auto-distribution state
  const [channels, setChannels] = useState<NotificationChannelView[]>([]);
  const [delivery, setDelivery] = useState<SceneDeliveryConfig | null>(null);
  const [savingDelivery, setSavingDelivery] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [sending, setSending] = useState(false);
  const [previewData, setPreviewData] = useState<DigestPreview | null>(null);

  const loadDelivery = useCallback(async () => {
    try {
      const [chRes, delRes] = await Promise.all([
        studioApi.listChannels(),
        studioApi.getSceneDelivery(sceneId),
      ]);
      setChannels(chRes.channels);
      setDelivery(delRes.config);
    } catch {
      // Keep workspace usable even if delivery API is unavailable.
    }
  }, [sceneId]);

  useEffect(() => {
    void loadDelivery();
  }, [loadDelivery]);

  function toggleDeliveryChannel(channelId: string) {
    if (!delivery) return;
    const set = new Set(delivery.channelIds);
    if (set.has(channelId)) set.delete(channelId);
    else set.add(channelId);
    setDelivery({ ...delivery, channelIds: Array.from(set) });
  }

  async function saveDeliveryConfig() {
    if (!delivery) return;
    setSavingDelivery(true);
    try {
      const res = await studioApi.saveSceneDelivery(sceneId, delivery);
      setDelivery(res.config);
      onNotify("内容分发配置已保存");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingDelivery(false);
    }
  }

  async function handlePreviewDelivery() {
    if (!delivery) return;
    setPreviewing(true);
    try {
      const res = await studioApi.previewSceneDelivery(sceneId, {
        mode: delivery.mode,
        maxItems: delivery.maxItems,
      });
      setPreviewData(res.digest);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setPreviewing(false);
    }
  }

  async function handleSendNow() {
    if (!delivery) return;
    if (delivery.channelIds.length === 0) {
      onNotify("请先勾选至少一个推送通道", true);
      return;
    }
    setSending(true);
    try {
      const res = await studioApi.sendSceneDelivery(sceneId, {
        mode: delivery.mode,
        maxItems: delivery.maxItems,
        channelIds: delivery.channelIds,
      });
      onNotify(`已推送：${res.sent} 成功 / ${res.failed} 失败`, res.failed > 0);
      setPreviewData(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSending(false);
    }
  }

  const enabledMap = bundle.modules.enabled ?? {};

  function toggleModule(meta: ModuleMeta) {
    const next = { ...enabledMap };
    if (meta.name in next) {
      delete next[meta.name];
    } else {
      const defaults: Record<string, unknown> = {};
      for (const [k, prop] of Object.entries(meta.configSchema.properties ?? {})) {
        if (prop.default !== undefined) defaults[k] = prop.default;
      }
      next[meta.name] = defaults;
    }
    onChange({
      ...bundle,
      manifest: { ...bundle.manifest, enabledModules: Object.keys(next).sort() },
      modules: { enabled: next },
    });
  }

  function updateModuleParam(modName: string, key: string, value: unknown) {
    onChange({
      ...bundle,
      modules: {
        enabled: {
          ...enabledMap,
          [modName]: { ...(enabledMap[modName] ?? {}), [key]: value },
        },
      },
    });
  }

  async function saveSecret(e: React.FormEvent) {
    e.preventDefault();
    setSavingSecret(true);
    try {
      await studioApi.putSecret(sceneId, secKey.trim(), secVal);
      setSecKey("");
      setSecVal("");
      await onRefreshSecrets();
      onNotify("密钥已加密保存");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingSecret(false);
    }
  }

  async function removeSecret(key: string) {
    try {
      await studioApi.deleteSecret(sceneId, key);
      await onRefreshSecrets();
      onNotify(`已移除密钥 ${key}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  }

  return (
    <div className="section-stack">
      <div className="card">
        <div className="card-header">
          <div className="title-with-tip">
            <h3>公共模块挂载</h3>
            <InfoTip
              title="按需启用 · 变更触发 L3"
              content="启用或关闭模块后发布，会自动触发 L3 增量构建与数据库结构迁移。不需要任何附加能力时可直接跳过。"
            />
          </div>
          <span className="badge badge-L3">变更触发 L3</span>
        </div>

        <div className="module-grid">
          {modules.map((meta) => {
            const isOn = meta.name in enabledMap;
            const cfg = enabledMap[meta.name] ?? {};
            return (
              <div key={meta.name} className={`module-card ${isOn ? "enabled" : ""}`}>
                <div className="row-between">
                  <div>
                    <strong style={{ fontSize: 15 }}>{meta.displayName}</strong>
                    <div style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>版本 {meta.version}</div>
                  </div>
                  <button
                    type="button"
                    className={`btn btn-sm ${isOn ? "btn-primary" : ""}`}
                    onClick={() => toggleModule(meta)}
                  >
                    {isOn ? "已启用" : "启用"}
                  </button>
                </div>
                <p style={{ margin: 0, fontSize: 12.5, color: "var(--ink-soft)" }}>{meta.description}</p>
                {isOn && Object.keys(meta.configSchema.properties ?? {}).length > 0 && (
                  <div className="section-stack" style={{ gap: 8, paddingTop: 8, borderTop: "1px dashed var(--border)" }}>
                    {Object.entries(meta.configSchema.properties ?? {}).map(([field, prop]) => (
                      <div key={field} className="field">
                        <label>
                          {field}
                          {meta.configSchema.required?.includes(field) ? " *" : ""}
                        </label>
                        <input
                          className="input mono"
                          placeholder={prop.description || ""}
                          value={String(cfg[field] ?? "")}
                          onChange={(e) =>
                            updateModuleParam(
                              meta.name,
                              field,
                              prop.type === "number" ? Number(e.target.value) : e.target.value,
                            )
                          }
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <OptionalSection
        title="实例密钥与场景导出"
        summary="未单独配置实例密钥时，场景运行期自动继承宿主机默认环境变量；需要独立密钥或离线备份时再展开。"
        items={[
          { name: "实例密钥", desc: secrets.length > 0 ? `已加密保存 ${secrets.length} 项` : "未配置（继承宿主机默认）" },
          { name: "场景包导出", desc: "支持一键导出纯配置 JSON（自动剔除密钥）" },
        ]}
      >
        <div className="row-between">
          <div className="title-with-tip">
            <h3 style={{ fontSize: 16 }}>实例密钥</h3>
            <InfoTip content="采用 AES-256-GCM 加密存储，保存后永久脱敏展示。" />
          </div>
          <div className="chip-row" style={{ flexWrap: "nowrap" }}>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                setBpName(`${bundle.site.SITE.name} 蓝图`);
                setBpDesc(bundle.site.SITE.description || "");
                setBpModalOpen(true);
              }}
            >
              保存为社区蓝图
            </button>
            <a className="btn btn-sm" href={studioApi.exportUrl(sceneId)} download>
              导出场景包（JSON）
            </a>
          </div>
        </div>

        <form onSubmit={saveSecret} className="form-grid">
          <div className="field">
            <label>变量名（大写字母、数字、下划线）</label>
            <input
              className="input mono"
              placeholder="如：LLM_API_KEY"
              value={secKey}
              onChange={(e) => setSecKey(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label>密钥值</label>
            <div style={{ display: "flex", gap: 8 }}>
              <input
                className="input mono"
                type="password"
                placeholder="sk-..."
                value={secVal}
                onChange={(e) => setSecVal(e.target.value)}
                required
              />
              <button type="submit" className="btn btn-primary" disabled={savingSecret}>
                保存
              </button>
            </div>
          </div>
        </form>

        {secrets.length === 0 ? (
          <p style={{ color: "var(--ink-muted)", margin: 0, fontSize: 13 }}>暂未单独配置实例密钥。</p>
        ) : (
          <div className="table-wrap">
            <table className="studio-table">
              <thead>
                <tr>
                  <th>变量名</th>
                  <th>脱敏预览</th>
                  <th>更新时间</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {secrets.map((s) => (
                  <tr key={s.key}>
                    <td className="mono">{s.key}</td>
                    <td className="mono">{s.maskedPreview}</td>
                    <td className="mono" style={{ fontSize: 12 }}>
                      {s.updatedAt.replace("T", " ").slice(0, 19)}
                    </td>
                    <td>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => removeSecret(s.key)}>
                        删除
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </OptionalSection>

      <OptionalSection
        title="内容自动分发"
        summary="复用「驾驶舱 → 分发与告警中心」中配置的全局通道，自动向飞书、钉钉、企微、Telegram 或 Webhook 推送日报与精选。"
        items={[
          {
            name: "分发状态",
            desc: delivery?.enabled
              ? `已开启 · ${delivery.channelIds.length} 个通道`
              : "未启用（可随时按需配置）",
          },
          {
            name: "定时计划",
            desc: delivery?.scheduleEnabled ? `每日 ${delivery.scheduleTime} 自动推送` : "仅手动推送",
          },
        ]}
      >
        {delivery && (
          <div className="section-stack" style={{ gap: 14 }}>
            <div className="row-between">
              <label className="chip-check" style={{ fontWeight: 600 }}>
                <input
                  type="checkbox"
                  checked={delivery.enabled}
                  onChange={(e) => setDelivery({ ...delivery, enabled: e.target.checked })}
                />
                <span>启用本场景内容分发</span>
              </label>
              <div className="chip-row" style={{ flexWrap: "nowrap" }}>
                <button type="button" className="btn btn-sm" disabled={previewing} onClick={() => void handlePreviewDelivery()}>
                  {previewing ? "抓取中…" : "预览内容"}
                </button>
                <button type="button" className="btn btn-sm" disabled={sending} onClick={() => void handleSendNow()}>
                  {sending ? "推送中…" : "立即推送"}
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={savingDelivery}
                  onClick={() => void saveDeliveryConfig()}
                >
                  {savingDelivery ? "保存中…" : "保存分发配置"}
                </button>
              </div>
            </div>

            <div className="field full">
              <label>推送通道</label>
              {channels.length === 0 ? (
                <div className="callout warn" style={{ fontSize: 12.5 }}>
                  尚未配置全局推送通道。请前往顶部导航「<strong>驾驶舱 → 分发与告警中心</strong>」添加飞书、钉钉、企微、Telegram 或 Webhook 通道。
                </div>
              ) : (
                <div className="channel-pick-grid">
                  {channels.map((ch) => {
                    const checked = delivery.channelIds.includes(ch.id);
                    return (
                      <label key={ch.id} className={`channel-pick-chip ${checked ? "active" : ""}`}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleDeliveryChannel(ch.id)}
                        />
                        <span>{ch.name}</span>
                        {!ch.enabled && <span className="channel-pick-sub">已停用</span>}
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="form-grid">
              <div className="field">
                <label>推送内容模式</label>
                <select
                  className="select"
                  value={delivery.mode}
                  onChange={(e) => setDelivery({ ...delivery, mode: e.target.value as DeliveryMode })}
                >
                  <option value="digest">日报与精选</option>
                  <option value="stories">仅精选热点</option>
                  <option value="daily">仅日报正文</option>
                </select>
              </div>
              <div className="field">
                <label>精选条数上限</label>
                <input
                  className="input mono"
                  type="number"
                  min={1}
                  max={25}
                  value={delivery.maxItems}
                  onChange={(e) => setDelivery({ ...delivery, maxItems: Number(e.target.value) })}
                />
              </div>
              <div className="field">
                <label>每日定时推送</label>
                <label className="chip-check" style={{ height: 38 }}>
                  <input
                    type="checkbox"
                    checked={delivery.scheduleEnabled}
                    onChange={(e) => setDelivery({ ...delivery, scheduleEnabled: e.target.checked })}
                  />
                  <span>开启每日自动发送（基于控制面本地时间）</span>
                </label>
              </div>
              <div className="field">
                <label>推送时间</label>
                <input
                  className="input mono"
                  type="time"
                  value={delivery.scheduleTime}
                  disabled={!delivery.scheduleEnabled}
                  onChange={(e) => setDelivery({ ...delivery, scheduleTime: e.target.value })}
                />
              </div>
            </div>
          </div>
        )}
      </OptionalSection>

      {previewData && (
        <div className="modal-backdrop" onClick={() => setPreviewData(null)}>
          <div className="modal modal-flex" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header" style={{ flexShrink: 0 }}>
              <h2>推送内容预览</h2>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPreviewData(null)}>
                关闭
              </button>
            </div>
            <div className="digest-preview-card">
              <div className="digest-preview-title">{previewData.message.title}</div>
              <p className="digest-preview-summary">{previewData.message.summary}</p>
              {previewData.items.length === 0 ? (
                <div style={{ fontSize: 12.5, color: "var(--ink-muted)" }}>暂未抓取到符合条件的条目。</div>
              ) : (
                <ol className="digest-preview-list">
                  {previewData.items.map((it, idx) => (
                    <li key={idx}>
                      <div className="digest-preview-item-head">
                        {it.url ? (
                          <a href={it.url} target="_blank" rel="noreferrer">
                            {it.title}
                          </a>
                        ) : (
                          <strong>{it.title}</strong>
                        )}
                        {it.score != null && Number.isFinite(it.score) && (
                          <span className="badge badge-teal">{Math.round(it.score)}分</span>
                        )}
                      </div>
                      {it.summary && <div className="digest-preview-item-sum">{it.summary}</div>}
                    </li>
                  ))}
                </ol>
              )}
            </div>
            <div className="modal-actions" style={{ flexShrink: 0, marginTop: 14 }}>
              <button type="button" className="btn" onClick={() => setPreviewData(null)}>
                关闭
              </button>
              <button type="button" className="btn btn-primary" disabled={sending} onClick={() => void handleSendNow()}>
                {sending ? "推送中…" : "确认立即推送"}
              </button>
            </div>
          </div>
        </div>
      )}

      {bpModalOpen && (
        <div className="modal-backdrop" onClick={() => setBpModalOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>保存为社区蓝图</h2>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setBpModalOpen(false)}>
                关闭
              </button>
            </div>
            <form onSubmit={handleSaveAsBlueprint} className="form-grid">
              <div className="field full">
                <label>蓝图名称</label>
                <input
                  className="input"
                  value={bpName}
                  onChange={(e) => setBpName(e.target.value)}
                  required
                />
              </div>
              <div className="field full">
                <label>蓝图简介</label>
                <textarea
                  className="textarea"
                  style={{ minHeight: 80, fontFamily: "var(--sans)" }}
                  value={bpDesc}
                  onChange={(e) => setBpDesc(e.target.value)}
                />
              </div>
              <div className="field full" style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                保存时会自动剔除所有实例密钥，仅保留纯配置、信源与提示词。
              </div>
              <div className="field full modal-actions">
                <button type="button" className="btn" onClick={() => setBpModalOpen(false)}>
                  取消
                </button>
                <button type="submit" className="btn btn-primary" disabled={savingBp}>
                  {savingBp ? "保存中…" : "确认保存蓝图"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
