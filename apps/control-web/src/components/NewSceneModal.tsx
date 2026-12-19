import { useEffect, useState } from "react";
import { studioApi, type BlueprintMeta, type SceneSummary, type SerializedSceneBundle } from "../api.ts";
import { InfoTip } from "./ui.tsx";

export type CreateSceneMode = "blueprint" | "extract" | "ai" | "import" | "clone" | "template";

export interface NewSceneModalProps {
  scenes: SceneSummary[];
  initialMode?: CreateSceneMode;
  initialRef?: string;
  initialBlueprintId?: string;
  onClose: () => void;
  onCreated: (sceneId: string) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const MODE_TIPS: Record<CreateSceneMode, string> = {
  blueprint: "内置开箱即用的行业蓝图，包含栏目分类、起始信源、门槛与针对性提示词，创建后可微调发布。",
  extract: "以只读方式从本地仓库指定分支提取配置，不会改动原工作区。",
  ai: "若已配置大模型密钥将自动智能生成；未配置时自动降级为本地骨架生成。",
  import: "上传通过「导出场景包」下载的 JSON 文件，一键复刻或导入社区分享的行业场景。",
  clone: "完整复制已有场景的信源、提示词与配置，适合快速衍生新子站。",
  template: "基于内置默认行业模板初始化一套完整可编辑草稿。",
};

export function NewSceneModal({
  scenes,
  initialMode = "blueprint",
  initialRef = "dev",
  initialBlueprintId,
  onClose,
  onCreated,
  onNotify,
}: NewSceneModalProps) {
  const [mode, setMode] = useState<CreateSceneMode>(initialMode);
  const [blueprints, setBlueprints] = useState<BlueprintMeta[]>([]);
  const [selectedBpId, setSelectedBpId] = useState<string>(initialBlueprintId ?? "");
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
  const [importedBundle, setImportedBundle] = useState<SerializedSceneBundle | null>(null);
  const [importErr, setImportErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    studioApi
      .listBlueprints()
      .then((res) => {
        if (!active) return;
        setBlueprints(res.blueprints);
        const target =
          (initialBlueprintId && res.blueprints.find((b) => b.id === initialBlueprintId)) || res.blueprints[0];
        if (target) {
          setSelectedBpId(target.id);
          if (initialMode === "blueprint") {
            setSceneId(target.defaultSceneId);
            setDomain(`${target.defaultSceneId}.example.com`);
            setName(target.name);
            setSubject(target.subject);
          }
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [initialBlueprintId, initialMode]);

  function selectBlueprint(bp: BlueprintMeta) {
    setSelectedBpId(bp.id);
    setSceneId(bp.defaultSceneId);
    setDomain(`${bp.defaultSceneId}.example.com`);
    setName(bp.name);
    setSubject(bp.subject);
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as SerializedSceneBundle | { bundle: SerializedSceneBundle };
      const bundle = ("bundle" in parsed && parsed.bundle ? parsed.bundle : parsed) as SerializedSceneBundle;
      if (!bundle.manifest || !bundle.site?.SITE) {
        throw new Error("缺少 manifest 或 site.SITE 字段，请确认是从 AIHOT Studio 导出的场景包");
      }
      setImportedBundle(bundle);
      setImportErr(null);
      const suggestedId = bundle.manifest.sceneId || "imported";
      setSceneId(suggestedId);
      setDomain(bundle.manifest.domain || `${suggestedId}.example.com`);
      setName(bundle.site.SITE.name || "");
      setSubject(bundle.site.SITE.subject || "");
    } catch (err) {
      setImportedBundle(null);
      setImportErr(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (mode === "import" && !importedBundle) {
      setImportErr("请先选择有效的场景包 JSON 文件");
      return;
    }
    if (mode === "blueprint" && !selectedBpId) {
      onNotify("请选择一个行业蓝图", true);
      return;
    }

    setBusy(true);
    try {
      const payload: Record<string, unknown> = { mode, sceneId: sceneId.trim(), domain: domain.trim() };
      if (mode === "blueprint") {
        payload.blueprintId = selectedBpId;
        if (name.trim()) payload.name = name.trim();
        if (subject.trim()) payload.subject = subject.trim();
      } else if (mode === "import") {
        payload.bundle = importedBundle;
        if (name.trim()) payload.name = name.trim();
        if (subject.trim()) payload.subject = subject.trim();
      } else if (mode === "template") {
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
      <div className="modal" style={{ maxWidth: 680 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="title-with-tip">
            <h2>新建场景</h2>
            <InfoTip title="当前创建方式说明" content={MODE_TIPS[mode]} />
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            关闭
          </button>
        </div>

        <div className="segmented" style={{ gridTemplateColumns: "repeat(5, 1fr)" }}>
          <button type="button" className={mode === "blueprint" ? "active" : ""} onClick={() => setMode("blueprint")}>
            行业蓝图
          </button>
          <button type="button" className={mode === "extract" ? "active" : ""} onClick={() => setMode("extract")}>
            分支提取
          </button>
          <button type="button" className={mode === "ai" ? "active" : ""} onClick={() => setMode("ai")}>
            智能生成
          </button>
          <button type="button" className={mode === "import" ? "active" : ""} onClick={() => setMode("import")}>
            导入包
          </button>
          <button
            type="button"
            className={mode === "clone" ? "active" : ""}
            disabled={scenes.length === 0}
            onClick={() => setMode("clone")}
          >
            克隆
          </button>
        </div>

        <form onSubmit={handleSubmit} className="form-grid">
          {mode === "blueprint" && (
            <div className="field full">
              <label>选择行业蓝图</label>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                  gap: 10,
                  maxHeight: 240,
                  overflowY: "auto",
                  padding: 2,
                }}
              >
                {blueprints.map((bp) => {
                  const active = bp.id === selectedBpId;
                  return (
                    <button
                      key={bp.id}
                      type="button"
                      onClick={() => selectBlueprint(bp)}
                      style={{
                        textAlign: "left",
                        padding: "11px 13px",
                        borderRadius: "var(--radius-sm)",
                        border: active ? "1.6px solid var(--teal)" : "1px solid var(--border)",
                        background: active ? "var(--teal-tint)" : "var(--surface-warm)",
                        display: "flex",
                        flexDirection: "column",
                        gap: 5,
                        cursor: "pointer",
                      }}
                    >
                      <div className="row-between" style={{ width: "100%", gap: 6 }}>
                        <strong style={{ fontSize: 13.5, color: "var(--ink)" }}>{bp.name}</strong>
                        <span className="badge badge-neutral" style={{ fontSize: 10.5, padding: "1px 7px" }}>
                          {bp.sourceCount} 信源
                        </span>
                      </div>
                      <span style={{ fontSize: 11.5, color: "var(--ink-soft)", lineHeight: 1.4 }}>{bp.tagline}</span>
                      <div className="chip-row" style={{ gap: 4 }}>
                        {bp.categories.map((cat) => (
                          <span
                            key={cat}
                            style={{
                              fontSize: 10,
                              padding: "1px 6px",
                              borderRadius: 999,
                              background: active ? "#ffffff" : "var(--bg-subtle)",
                              color: "var(--ink-soft)",
                            }}
                          >
                            {cat}
                          </span>
                        ))}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {mode === "import" && (
            <div className="field full">
              <label>选择场景包 JSON 文件</label>
              <input className="input" type="file" accept=".json,application/json" onChange={handleFileChange} />
              {importErr && <div className="callout error" style={{ marginTop: 6 }}>{importErr}</div>}
              {importedBundle && (
                <div className="callout ok" style={{ marginTop: 6 }}>
                  已解析：<strong>{importedBundle.site.SITE.name}</strong>（{importedBundle.site.SITE.subject}）·{" "}
                  {importedBundle.sources?.sources?.length ?? 0} 个信源 ·{" "}
                  {Object.keys(importedBundle.prompts ?? {}).length} 份提示词
                </div>
              )}
            </div>
          )}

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
                style={{ minHeight: 100, fontFamily: "var(--sans)" }}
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
                <label>站名{mode !== "template" ? "（选填）" : ""}</label>
                <input
                  className="input"
                  placeholder="例如：律界热点"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required={mode === "template"}
                />
              </div>
              <div className="field">
                <label>行业词{mode !== "template" ? "（选填）" : ""}</label>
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
