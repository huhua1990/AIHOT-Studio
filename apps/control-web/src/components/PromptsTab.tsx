import { useMemo, useState } from "react";
import type { SerializedSceneBundle } from "../api.ts";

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
      <div className="callout warn">
        仅修改提示词后发布将走 <strong>L2 轻量重启</strong>：免前端构建，<code>api</code> 快速切换、<code>worker</code> 优雅排水。
        点击下方 <code>&#123;&#123;&gt; 引用&#125;&#125;</code> 标签可直接跳转查看对应子提示词。
      </div>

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
                {name}.md
              </button>
            ))}
          </div>
          <div style={{ padding: 8, borderTop: "1px solid var(--border)", display: "flex", gap: 6 }}>
            <input
              className="input mono"
              placeholder="新建文件名"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
            />
            <button type="button" className="btn btn-sm" onClick={addPrompt}>
              +
            </button>
          </div>
        </div>

        <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="row-between">
            <h3 className="mono" style={{ fontSize: 16 }}>
              prompts/{activeName || "—"}.md
            </h3>
            <span className="badge badge-L2">L2</span>
          </div>

          {referencedIncludes.length > 0 && (
            <div className="chip-row">
              <span style={{ fontSize: 12, color: "var(--ink-muted)", alignSelf: "center" }}>引用：</span>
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
                    {"{{> "}{ref}{"}}"}{exists ? "" : " (缺失)"}
                  </button>
                );
              })}
            </div>
          )}

          <textarea
            className="textarea"
            style={{ flex: 1, minHeight: 420 }}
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
    </div>
  );
}
