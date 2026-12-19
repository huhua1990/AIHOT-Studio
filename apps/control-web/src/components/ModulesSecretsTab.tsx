import { useState } from "react";
import { studioApi, type ModuleMeta, type SecretSummary, type SerializedSceneBundle } from "../api.ts";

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
      onNotify("密钥已加密保存（AES-256-GCM）");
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
          <h3>公共模块挂载</h3>
          <span className="badge badge-L3">变更触发 L3 + 自动迁移</span>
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
                    <div className="mono" style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
                      {meta.packageName}
                    </div>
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

      <div className="card">
        <div className="card-header">
          <h3>实例密钥（AES-256-GCM 加密存储）</h3>
          <a className="btn btn-sm" href={studioApi.exportUrl(sceneId)} download>
            导出场景包 JSON（不含密钥）
          </a>
        </div>
        <form onSubmit={saveSecret} className="form-grid" style={{ marginBottom: 16 }}>
          <div className="field">
            <label>环境变量名（大写字母、数字、下划线）</label>
            <input
              className="input mono"
              placeholder="e.g. LLM_API_KEY"
              value={secKey}
              onChange={(e) => setSecKey(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label>密钥值（保存后永久脱敏）</label>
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
          <p style={{ color: "var(--ink-muted)", margin: 0 }}>暂未配置密钥。</p>
        ) : (
          <div className="table-wrap">
            <table className="studio-table">
              <thead>
                <tr>
                  <th>Key</th>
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
      </div>
    </div>
  );
}
