import { useEffect, useState } from "react";
import type { SerializedSceneBundle } from "../api.ts";

export interface EditorialTabProps {
  bundle: SerializedSceneBundle;
  onChange: (next: SerializedSceneBundle) => void;
}

export function EditorialTab({ bundle, onChange }: EditorialTabProps) {
  const [jsonKey, setJsonKey] = useState<"taxonomy" | "topics" | "english" | "models">("taxonomy");
  const [jsonText, setJsonText] = useState("");
  const [jsonErr, setJsonErr] = useState<string | null>(null);

  useEffect(() => {
    setJsonText(JSON.stringify(bundle[jsonKey], null, 2));
    setJsonErr(null);
  }, [jsonKey, bundle]);

  function applyJson() {
    try {
      const parsed = JSON.parse(jsonText) as Record<string, unknown>;
      setJsonErr(null);
      onChange({ ...bundle, [jsonKey]: parsed });
    } catch (err) {
      setJsonErr(err instanceof Error ? err.message : String(err));
    }
  }

  const sel = bundle.selection;

  return (
    <div className="section-stack">
      <div className="card">
        <div className="card-header">
          <h3>精选门槛 (SELECTION)</h3>
          <span className="badge badge-L2">变更触发 L2</span>
        </div>
        <div className="form-grid">
          {["T1", "T1_5", "T2"].map((tier) => (
            <div key={tier} className="field">
              <label>{tier} 入选平均分门槛</label>
              <input
                className="input mono"
                type="number"
                value={sel.thresholds[tier] ?? 0}
                onChange={(e) =>
                  onChange({
                    ...bundle,
                    selection: {
                      ...sel,
                      thresholds: { ...sel.thresholds, [tier]: Number(e.target.value) },
                    },
                  })
                }
              />
            </div>
          ))}
          <div className="field">
            <label>understandFloor（深度写作下限）</label>
            <input
              className="input mono"
              type="number"
              value={sel.understandFloor}
              onChange={(e) =>
                onChange({ ...bundle, selection: { ...sel, understandFloor: Number(e.target.value) } })
              }
            />
          </div>
          <div className="field">
            <label>browseFloor（全部动态最低分）</label>
            <input
              className="input mono"
              type="number"
              value={sel.browseFloor}
              onChange={(e) => onChange({ ...bundle, selection: { ...sel, browseFloor: Number(e.target.value) } })}
            />
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h3>深层词典与高级配置 JSON</h3>
          <div className="nav-pills">
            {(["taxonomy", "topics", "english", "models"] as const).map((k) => (
              <button
                key={k}
                type="button"
                className={`nav-pill ${jsonKey === k ? "active" : ""}`}
                onClick={() => setJsonKey(k)}
              >
                {k}.json
              </button>
            ))}
          </div>
        </div>
        {jsonErr && (
          <div className="callout error" style={{ marginBottom: 10 }}>
            JSON 解析失败：{jsonErr}
          </div>
        )}
        <textarea
          className="textarea"
          style={{ minHeight: 360 }}
          value={jsonText}
          onChange={(e) => setJsonText(e.target.value)}
        />
        <div className="row-between" style={{ marginTop: 10 }}>
          <span style={{ fontSize: 12, color: "var(--ink-muted)" }}>
            支持完整编辑 REGEXP、GROUPING_PACK、ENTITIES 与模型预设，确保零字段丢失
          </span>
          <button type="button" className="btn btn-primary btn-sm" onClick={applyJson}>
            应用 {jsonKey}.json 到草稿
          </button>
        </div>
      </div>
    </div>
  );
}
