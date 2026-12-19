import { useEffect, useState } from "react";
import { studioApi, type SelectionEvalReport, type SerializedSceneBundle } from "../api.ts";

const SAMPLE_GOLD_JSONL = [
  JSON.stringify({ id: "s1", title: "官方发布行业新标准", tier: "T1", expectedSelected: true, score1: 72, score2: 68 }),
  JSON.stringify({ id: "s2", title: "常规活动预告", tier: "T1", expectedSelected: false, score1: 42, score2: 38 }),
  JSON.stringify({ id: "s3", title: "重磅监管处罚落地", tier: "T2", expectedSelected: true, score1: 82, score2: 78 }),
  JSON.stringify({ id: "s4", title: "营销课程软文", tier: "T2", expectedSelected: false, score1: 35, score2: 40 }),
  JSON.stringify({ id: "s5", title: "媒体首发独家调查", tier: "T2", expectedSelected: true, score1: 70, score2: 74 }),
].join("\n");

export interface EditorialTabProps {
  sceneId: string;
  bundle: SerializedSceneBundle;
  onChange: (next: SerializedSceneBundle) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function EditorialTab({ sceneId, bundle, onChange, onNotify }: EditorialTabProps) {
  const [jsonKey, setJsonKey] = useState<"taxonomy" | "topics" | "english" | "models">("taxonomy");
  const [jsonText, setJsonText] = useState("");
  const [jsonErr, setJsonErr] = useState<string | null>(null);
  const [goldText, setGoldText] = useState("");
  const [evalBusy, setEvalBusy] = useState(false);
  const [evalReport, setEvalReport] = useState<SelectionEvalReport | null>(null);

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
          <h3>SelectBench 门槛校准</h3>
          <div className="chip-row">
            <button type="button" className="btn btn-sm" onClick={() => setGoldText(SAMPLE_GOLD_JSONL)}>
              载入示例样本
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={evalBusy || !goldText.trim()}
              onClick={async () => {
                setEvalBusy(true);
                try {
                  const res = await studioApi.evalSelection(sceneId, goldText);
                  setEvalReport(res.report);
                  onNotify(`评测完成：F1 = ${res.report.overall.f1}`);
                } catch (err) {
                  onNotify(err instanceof Error ? err.message : String(err), true);
                } finally {
                  setEvalBusy(false);
                }
              }}
            >
              {evalBusy ? "评测中…" : "运行评测"}
            </button>
          </div>
        </div>
        <textarea
          className="textarea"
          style={{ minHeight: 130 }}
          placeholder='每行一条 JSON：{"id":"1","title":"标题","tier":"T2","expectedSelected":true,"score1":78,"score2":74}'
          value={goldText}
          onChange={(e) => setGoldText(e.target.value)}
        />
        {evalReport && (
          <div className="section-stack" style={{ gap: 12, marginTop: 14 }}>
            <div className="chip-row">
              <span className="badge badge-teal">准确率 {(evalReport.overall.accuracy * 100).toFixed(1)}%</span>
              <span className="badge badge-L1">查准率 {(evalReport.overall.precision * 100).toFixed(1)}%</span>
              <span className="badge badge-L2">查全率 {(evalReport.overall.recall * 100).toFixed(1)}%</span>
              <span className="badge badge-neutral">F1 {evalReport.overall.f1}</span>
            </div>
            <div className="row-between">
              <span className="mono" style={{ fontSize: 12, color: "var(--ink-soft)" }}>
                推荐门槛：{JSON.stringify(evalReport.recommendedThresholds)}
              </span>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => {
                  onChange({
                    ...bundle,
                    selection: { ...bundle.selection, thresholds: { ...evalReport.recommendedThresholds } },
                  });
                  onNotify("已将推荐门槛写入草稿");
                }}
              >
                应用推荐门槛到草稿
              </button>
            </div>
            {evalReport.misclassified.length > 0 && (
              <div className="callout warn">
                判错样本 {evalReport.misclassified.length} 条：
                {evalReport.misclassified
                  .slice(0, 5)
                  .map((m) => ` ${m.title}(均分${m.averageScore}/门槛${m.threshold})`)
                  .join("；")}
              </div>
            )}
          </div>
        )}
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
