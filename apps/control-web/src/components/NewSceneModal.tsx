import { useState } from "react";
import { studioApi, type SceneSummary } from "../api.ts";
import { InfoTip } from "./ui.tsx";

export interface NewSceneModalProps {
  scenes: SceneSummary[];
  initialMode?: "extract" | "template" | "clone" | "ai";
  initialRef?: string;
  onClose: () => void;
  onCreated: (sceneId: string) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const MODE_TIPS: Record<"extract" | "ai" | "template" | "clone", string> = {
  extract: "以只读方式从本地仓库指定分支提取配置，不会改动原工作区。",
  ai: "若已配置大模型密钥将自动智能生成；未配置时自动降级为本地骨架生成。",
  template: "基于内置默认行业模板初始化一套完整可编辑草稿。",
  clone: "完整复制已有场景的信源、提示词与配置，适合快速衍生新子站。",
};

export function NewSceneModal({
  scenes,
  initialMode = "extract",
  initialRef = "dev",
  onClose,
  onCreated,
  onNotify,
}: NewSceneModalProps) {
  const [mode, setMode] = useState<"extract" | "template" | "clone" | "ai">(initialMode);
  const [sceneId, setSceneId] = useState(initialMode === "extract" ? (initialRef === "nba" ? "nba" : "ai") : "");
  const [domain, setDomain] = useState(
    initialMode === "extract" ? (initialRef === "nba" ? "nba.example.com" : "ai.example.com") : "",
  );
  const [name, setName] = useState("");
  const [subject, setSubject] = useState("");
  const [industryPrompt, setIndustryPrompt] = useState("");
  const [repoPath, setRepoPath] = useState("/Users/huhua/study/ai/AIHOT");
  const [ref, setRef] = useState(initialRef);
  const [sourceSceneId, setSourceSceneId] = useState(scenes[0]?.id ?? "");
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const payload: Record<string, unknown> = { mode, sceneId: sceneId.trim(), domain: domain.trim() };
      if (mode === "template") {
        payload.name = name.trim();
        payload.subject = subject.trim();
      } else if (mode === "ai") {
        payload.industryPrompt = industryPrompt.trim();
        if (name.trim()) payload.name = name.trim();
        if (subject.trim()) payload.subject = subject.trim();
      } else if (mode === "extract") {
        payload.repoPath = repoPath.trim();
        payload.ref = ref.trim();
      } else {
        payload.sourceSceneId = sourceSceneId;
        if (name.trim()) payload.name = name.trim();
        if (subject.trim()) payload.subject = subject.trim();
      }
      const res = await studioApi.createScene(payload);
      onNotify(res.generation ? res.generation.summary : `已创建场景「${res.scene.id}」`);
      onCreated(res.scene.id);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="title-with-tip">
            <h2>新建场景</h2>
            <InfoTip title="当前创建方式说明" content={MODE_TIPS[mode]} />
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            关闭
          </button>
        </div>

        <div className="segmented">
          <button type="button" className={mode === "extract" ? "active" : ""} onClick={() => setMode("extract")}>
            分支提取
          </button>
          <button type="button" className={mode === "ai" ? "active" : ""} onClick={() => setMode("ai")}>
            智能生成
          </button>
          <button type="button" className={mode === "template" ? "active" : ""} onClick={() => setMode("template")}>
            默认模板
          </button>
          <button
            type="button"
            className={mode === "clone" ? "active" : ""}
            disabled={scenes.length === 0}
            onClick={() => setMode("clone")}
          >
            克隆场景
          </button>
        </div>

        <form onSubmit={handleSubmit} className="form-grid">
          {mode === "extract" && (
            <>
              <div className="field full">
                <label>快速预设</label>
                <div className="chip-row">
                  <button
                    type="button"
                    className={`btn btn-sm ${ref === "dev" ? "btn-primary" : ""}`}
                    onClick={() => {
                      setRef("dev");
                      setSceneId("ai");
                      setDomain("ai.example.com");
                    }}
                  >
                    AI 场景
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${ref === "nba" ? "btn-primary" : ""}`}
                    onClick={() => {
                      setRef("nba");
                      setSceneId("nba");
                      setDomain("nba.example.com");
                    }}
                  >
                    NBA 场景
                  </button>
                </div>
              </div>
              <div className="field">
                <label>本地仓库路径</label>
                <input className="input mono" value={repoPath} onChange={(e) => setRepoPath(e.target.value)} required />
              </div>
              <div className="field">
                <label>代码分支</label>
                <input className="input mono" value={ref} onChange={(e) => setRef(e.target.value)} required />
              </div>
            </>
          )}

          {mode === "clone" && (
            <div className="field full">
              <label>源场景</label>
              <select
                className="select"
                value={sourceSceneId}
                onChange={(e) => setSourceSceneId(e.target.value)}
                required
              >
                {scenes.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.displayName}（{s.subject}）
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="field">
            <label>
              场景标识
              <InfoTip content="仅支持英文小写字母、数字与短横线，创建后作为唯一标识使用。" />
            </label>
            <input
              className="input mono"
              placeholder="如：law / finance / nba"
              value={sceneId}
              onChange={(e) => setSceneId(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label>访问域名</label>
            <input
              className="input mono"
              placeholder="如：law.example.com"
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              required
            />
          </div>

          {mode === "ai" && (
            <div className="field full">
              <label>行业简述与精选偏好</label>
              <textarea
                className="textarea"
                style={{ minHeight: 110, fontFamily: "var(--sans)" }}
                placeholder="例如：打造法律合规热点站，重点关注新法规正式公布、重大监管处罚与典型判决，过滤律所营销软文与课程广告。"
                value={industryPrompt}
                onChange={(e) => setIndustryPrompt(e.target.value)}
                required
              />
            </div>
          )}

          {mode !== "extract" && (
            <>
              <div className="field">
                <label>站名{mode === "clone" || mode === "ai" ? "（选填）" : ""}</label>
                <input
                  className="input"
                  placeholder="例如：律界热点"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required={mode === "template"}
                />
              </div>
              <div className="field">
                <label>行业词{mode === "clone" || mode === "ai" ? "（选填）" : ""}</label>
                <input
                  className="input"
                  placeholder="例如：法律 / 金融 / NBA"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  required={mode === "template"}
                />
              </div>
            </>
          )}

          <div className="field full row-between" style={{ marginTop: 6, justifyContent: "flex-end", gap: 10 }}>
            <button type="button" className="btn" onClick={onClose}>
              取消
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? "创建中…" : "确认创建"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
