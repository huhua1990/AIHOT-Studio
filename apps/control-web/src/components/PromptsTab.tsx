import { useMemo, useState } from "react";
import type { SerializedSceneBundle } from "../api.ts";
import { IconPlus, InfoTip, OptionalSection } from "./ui.tsx";

export interface PromptsTabProps {
  bundle: SerializedSceneBundle;
  onChange: (next: SerializedSceneBundle) => void;
}

const INCLUDE_RE = /\{\{>\s*([A-Za-z][\w.-]*)\s*\}\}/g;

export function PromptsTab({ bundle, onChange }: PromptsTabProps) {
  const names = useMemo(() => Object.keys(bundle.prompts).sort(), [bundle.prompts]);
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState<string>(names[0] ?? "");
  const [newName, setNewName] = useState("");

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
            <span className="badge badge-L2">轻量切换 L2</span>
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
          { name: "无构建切换", desc: "修改仅触发 L2 轻量重启，生效快" },
          { name: "版本留痕", desc: "每次发布自动保存快照，支持一键回滚" },
        ]}
      />
    </div>
  );
}
