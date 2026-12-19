import { useMemo, useState } from "react";
import { studioApi, type PromptTestResult, type SerializedSceneBundle } from "../api.ts";
import { IconPlus, IconSpark, InfoTip, OptionalSection } from "./ui.tsx";

export interface PromptsTabProps {
  sceneId: string;
  bundle: SerializedSceneBundle;
  onChange: (next: SerializedSceneBundle) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const INCLUDE_RE = /\{\{>\s*([A-Za-z][\w.-]*)\s*\}\}/g;

const SAMPLE_NEWS = {
  title: "官方正式发布新一代开源推理引擎，基准测试性能提升 42%",
  body: "今日团队宣布开源新一代推理引擎 2.0，附带完整技术报告与复现脚本，在主流基准测试中吞吐提升 42%，并支持单机低显存部署。",
};

export function PromptsTab({ sceneId, bundle, onChange, onNotify }: PromptsTabProps) {
  const names = useMemo(() => Object.keys(bundle.prompts).sort(), [bundle.prompts]);
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState<string>(names[0] ?? "");
  const [newName, setNewName] = useState("");

  // Playground modal state
  const [testOpen, setTestOpen] = useState(false);
  const [sampleTitle, setSampleTitle] = useState(SAMPLE_NEWS.title);
  const [sampleBody, setSampleBody] = useState(SAMPLE_NEWS.body);
  const [sampleTier, setSampleTier] = useState("T1");
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<PromptTestResult | null>(null);
  const [showExpanded, setShowExpanded] = useState(false);

  const filteredNames = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return q ? names.filter((n) => n.toLowerCase().includes(q)) : names;
  }, [names, filter]);

  const activeName = selected && selected in bundle.prompts ? selected : names[0] ?? "";
  const content = activeName ? bundle.prompts[activeName] ?? "" : "";

  const referencedIncludes = useMemo(() => {
    const refs = new Set<string>();
    INCLUDE_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = INCLUDE_RE.exec(content)) !== null) {
      refs.add(m[1]);
    }
    return [...refs];
  }, [content]);

  function addPrompt() {
    const clean = newName.trim().replace(/\.md$/i, "");
    if (!clean || clean in bundle.prompts) return;
    onChange({
      ...bundle,
      prompts: { ...bundle.prompts, [clean]: "" },
    });
    setSelected(clean);
    setNewName("");
  }

  async function runPlayground() {
    if (!activeName || !sampleTitle.trim()) return;
    setTesting(true);
    try {
      const res = await studioApi.testPrompt(sceneId, {
        promptName: activeName,
        promptContent: content,
        sampleTitle: sampleTitle.trim(),
        sampleBody: sampleBody.trim(),
        sampleTier,
      });
      setTestResult(res.result);
      onNotify(res.result.mode === "llm" ? "大模型试跑完成" : "本地模拟试跑完成（未配置 LLM_API_KEY）");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="section-stack">
      <div className="prompt-split">
        <div className="prompt-list">
          <div style={{ padding: 8, borderBottom: "1px solid var(--border)" }}>
            <input
              className="input"
              placeholder="筛选提示词…"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </div>
          <div className="prompt-list-scroll">
            {filteredNames.map((name) => (
              <button
                key={name}
                type="button"
                className={`prompt-item ${name === activeName ? "active" : ""}`}
                onClick={() => setSelected(name)}
              >
                {name}
              </button>
            ))}
          </div>
          <div style={{ padding: 8, borderTop: "1px solid var(--border)", display: "flex", gap: 6 }}>
            <input
              className="input mono"
              placeholder="新建名称"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
            />
            <button type="button" className="btn btn-sm" title="新增提示词" onClick={addPrompt}>
              <IconPlus size={13} />
            </button>
          </div>
        </div>

        <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="row-between" style={{ paddingBottom: 10, borderBottom: "1px solid var(--border)" }}>
            <div className="title-with-tip">
              <h3 className="mono" style={{ fontSize: 16 }}>
                {activeName || "—"}
              </h3>
              <InfoTip
                title="L2 轻量切换"
                content={
                  <>
                    仅修改提示词后发布将走 <strong>L2</strong> 轻量重启（免前端构建，服务优雅切换）。正文中的{" "}
                    <code>{"{{> 引用}}"}</code> 标签可点击直接跳转至对应子模板。
                  </>
                }
              />
            </div>
            <div className="chip-row">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={!activeName}
                onClick={() => {
                  setTestResult(null);
                  setShowExpanded(false);
                  setTestOpen(true);
                }}
              >
                <IconSpark size={13} />
                在线试跑
              </button>
              <span className="badge badge-L2">轻量切换 L2</span>
            </div>
          </div>

          {referencedIncludes.length > 0 && (
            <div className="chip-row">
              <span style={{ fontSize: 12, color: "var(--ink-muted)" }}>子引用：</span>
              {referencedIncludes.map((ref) => {
                const exists = ref in bundle.prompts;
                return (
                  <button
                    key={ref}
                    type="button"
                    className={`badge ${exists ? "badge-teal" : "badge-L3"}`}
                    style={{ border: 0, cursor: exists ? "pointer" : "default" }}
                    onClick={() => exists && setSelected(ref)}
                  >
                    {ref}
                    {exists ? "" : "（缺失）"}
                  </button>
                );
              })}
            </div>
          )}

          <textarea
            className="textarea"
            style={{ flex: 1, minHeight: 400 }}
            value={content}
            onChange={(e) =>
              activeName &&
              onChange({
                ...bundle,
                prompts: { ...bundle.prompts, [activeName]: e.target.value },
              })
            }
          />
        </div>
      </div>

      <OptionalSection
        title="默认提示词模板说明"
        summary={`当前已预置 ${names.length} 份完整模板与引用关系；若无行业化改写需求，无需逐份修改即可直接进入下一步。`}
        items={[
          { name: "引用关系", desc: "编辑后自动校验子引用是否缺失" },
          { name: "在线试跑", desc: "展开引用并测算 Token 与打分效果" },
          { name: "无构建切换", desc: "修改仅触发 L2 轻量重启，生效快" },
        ]}
      />

      {testOpen && (
        <div className="modal-backdrop" onClick={() => setTestOpen(false)}>
          <div className="modal" style={{ maxWidth: 780 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div className="title-with-tip">
                <h2>提示词在线试跑 · {activeName}</h2>
                <InfoTip content="直接基于当前编辑器内尚未保存的最新内容展开子引用并试跑；配置 LLM_API_KEY / LLM_BASE_URL / LLM_MODEL 时真实调用大模型，未配置时自动降级本地模拟预览。" />
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setTestOpen(false)}>
                关闭
              </button>
            </div>

            <div className="form-grid">
              <div className="field">
                <label>测试新闻标题</label>
                <input
                  className="input"
                  value={sampleTitle}
                  onChange={(e) => setSampleTitle(e.target.value)}
                  placeholder="输入一条新闻标题…"
                />
              </div>
              <div className="field">
                <label>信源分级</label>
                <select className="select" value={sampleTier} onChange={(e) => setSampleTier(e.target.value)}>
                  <option value="T1">T1 官方一手</option>
                  <option value="T1_5">T1.5 准官方</option>
                  <option value="T2">T2 媒体与个人</option>
                </select>
              </div>
              <div className="field full">
                <label>正文 / 摘要</label>
                <textarea
                  className="textarea"
                  style={{ minHeight: 88, fontFamily: "var(--sans)" }}
                  value={sampleBody}
                  onChange={(e) => setSampleBody(e.target.value)}
                  placeholder="粘贴一段新闻正文或摘要…"
                />
              </div>
              <div className="field full row-between">
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    setSampleTitle(SAMPLE_NEWS.title);
                    setSampleBody(SAMPLE_NEWS.body);
                  }}
                >
                  恢复示例新闻
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={testing || !sampleTitle.trim()}
                  onClick={() => void runPlayground()}
                >
                  {testing ? "试跑中…" : "运行试跑"}
                </button>
              </div>
            </div>

            {testResult && (
              <div className="section-stack" style={{ gap: 12, marginTop: 16 }}>
                <div className="chip-row">
                  <span className={`badge ${testResult.mode === "llm" ? "badge-L1" : "badge-teal"}`}>
                    {testResult.mode === "llm" ? `真实模型 · ${testResult.model}` : "本地模拟预览"}
                  </span>
                  <span className="badge badge-neutral">约 {testResult.estimatedTokens} tokens</span>
                  <span className="badge badge-neutral">{testResult.latencyMs}ms</span>
                  {testResult.simulatedScore !== undefined && (
                    <span className={`badge ${testResult.wouldSelect ? "badge-L1" : "badge-L2"}`}>
                      {testResult.simulatedScore} 分（{testResult.wouldSelect ? "入选" : "淘汰"}）
                    </span>
                  )}
                </div>

                <pre className="code-block" style={{ whiteSpace: "pre-wrap", maxHeight: 220, overflowY: "auto" }}>
                  {testResult.output}
                </pre>

                <div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setShowExpanded((v) => !v)}
                  >
                    {showExpanded ? "收起展开后的完整提示词" : "查看展开后的完整提示词"}
                  </button>
                  {showExpanded && (
                    <pre
                      className="code-block"
                      style={{ whiteSpace: "pre-wrap", maxHeight: 240, overflowY: "auto", marginTop: 8 }}
                    >
                      {testResult.expandedPrompt}
                    </pre>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
