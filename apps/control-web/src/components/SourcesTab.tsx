import { useMemo, useState } from "react";
import type { SerializedSceneBundle, SourceDef } from "../api.ts";
import { IconPlus, InfoTip, OptionalSection } from "./ui.tsx";

export interface SourcesTabProps {
  bundle: SerializedSceneBundle;
  onChange: (next: SerializedSceneBundle) => void;
}

const EMPTY_SOURCE: SourceDef = {
  id: "",
  name: "",
  kind: "rss",
  config: { feedUrl: "" },
  tier: "T1",
  owner_entity_id: null,
  participation_mode: "editorial",
  interval_minutes: 60,
  tags: [],
  site_fulltext: false,
  syndicate_fulltext: false,
  enabled: true,
};

const KIND_LABELS: Record<string, string> = {
  rss: "RSS 订阅",
  web_list: "网页列表",
  json_list: "JSON 接口",
  x_search: "社交搜索",
  mp_account: "公众号",
  external: "外部推送",
};

const MODE_LABELS: Record<string, string> = {
  editorial: "精选编辑",
  hot_signal: "热点信号",
  isolated: "独立展示",
};

const TIER_LABELS: Record<string, string> = {
  T1: "T1 官方一手",
  T1_5: "T1.5 准官方",
  T2: "T2 媒体与个人",
  EXCLUDE_MP: "不进精选",
};

export function SourcesTab({ bundle, onChange }: SourcesTabProps) {
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<SourceDef | null>(null);
  const [configText, setConfigText] = useState("{}");
  const [isNew, setIsNew] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const sources = bundle.sources.sources ?? [];
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sources;
    return sources.filter(
      (s) => s.id.toLowerCase().includes(q) || s.name.toLowerCase().includes(q) || s.kind.toLowerCase().includes(q),
    );
  }, [sources, query]);

  function openAdd() {
    setIsNew(true);
    setEditing({ ...EMPTY_SOURCE });
    setConfigText(JSON.stringify(EMPTY_SOURCE.config, null, 2));
    setErr(null);
  }

  function openEdit(s: SourceDef) {
    setIsNew(false);
    setEditing({ ...s });
    setConfigText(JSON.stringify(s.config ?? {}, null, 2));
    setErr(null);
  }

  function saveEdit() {
    if (!editing) return;
    if (!editing.id.trim() || !editing.name.trim()) {
      setErr("信源标识和名称不能为空");
      return;
    }
    let parsedConfig: Record<string, unknown>;
    try {
      parsedConfig = JSON.parse(configText) as Record<string, unknown>;
    } catch (e) {
      setErr(`抓取配置 JSON 无效：${e instanceof Error ? e.message : String(e)}`);
      return;
    }
    const nextItem: SourceDef = { ...editing, id: editing.id.trim(), name: editing.name.trim(), config: parsedConfig };
    const nextList = isNew
      ? [...sources, nextItem]
      : sources.map((s) => (s.id === editing.id ? nextItem : s));
    onChange({
      ...bundle,
      sources: { ...bundle.sources, sources: nextList },
    });
    setEditing(null);
  }

  function removeSource(id: string) {
    onChange({
      ...bundle,
      sources: { ...bundle.sources, sources: sources.filter((s) => s.id !== id) },
    });
  }

  return (
    <div className="section-stack">
      <div className="card">
        <div className="card-header">
          <div className="title-with-tip">
            <h3>信源列表（{sources.length}）</h3>
            <InfoTip
              title="L1 秒级热同步"
              content="仅修改信源后发布将走 L1 热生效：通过 Sidecar 差异同步到数据库（新增、更新或暂停，不物理删除历史记录），无需重启与构建。"
            />
            <span className="badge badge-L1">热同步 L1</span>
          </div>
          <div className="chip-row">
            <input
              className="input"
              style={{ width: 210 }}
              placeholder="搜索标识 / 名称 / 类型…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button type="button" className="btn btn-primary btn-sm" onClick={openAdd}>
              <IconPlus size={13} />
              新增信源
            </button>
          </div>
        </div>

        <div className="table-wrap">
          <table className="studio-table">
            <thead>
              <tr>
                <th>名称 / 标识</th>
                <th>类型</th>
                <th>分级</th>
                <th>参与模式</th>
                <th>周期</th>
                <th>全文</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((s) => (
                <tr key={s.id}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{s.name}</div>
                    <div className="mono" style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
                      {s.id}
                    </div>
                  </td>
                  <td>{KIND_LABELS[s.kind] ?? s.kind}</td>
                  <td>
                    <span className={`badge ${s.tier === "T1" ? "badge-L1" : s.tier === "T1_5" ? "badge-L2" : "badge-neutral"}`}>
                      {s.tier === "T1_5" ? "T1.5" : s.tier === "EXCLUDE_MP" ? "不进精选" : s.tier}
                    </span>
                  </td>
                  <td style={{ fontSize: 12.5 }}>{MODE_LABELS[s.participation_mode] ?? s.participation_mode}</td>
                  <td className="mono" style={{ fontSize: 12 }}>
                    {s.interval_minutes ?? 60} 分钟
                  </td>
                  <td style={{ fontSize: 12.5 }}>{s.site_fulltext ? "全文" : "摘要"}</td>
                  <td>
                    <div className="chip-row">
                      <button type="button" className="btn btn-sm" onClick={() => openEdit(s)}>
                        编辑
                      </button>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => removeSource(s.id)}>
                        移除
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={7} style={{ textAlign: "center", color: "var(--ink-muted)", padding: 28 }}>
                    {sources.length === 0 ? "尚未添加信源，点击右上角「新增信源」开始配置" : "没有匹配的信源"}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <OptionalSection
        title="默认抓取策略说明"
        summary="新增信源时已预置以下默认策略，常规场景仅填写标识、名称、类型与抓取地址即可。"
        items={[
          { name: "抓取周期", desc: "默认每 60 分钟轮询一次" },
          { name: "信源分级", desc: "默认按 T1 官方一手处理" },
          { name: "参与模式", desc: "默认「精选编辑」，进入主精选流" },
          { name: "全文展示", desc: "默认关闭，仅展示摘要与原文链接" },
        ]}
      />

      {editing && (
        <div className="modal-backdrop" onClick={() => setEditing(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>{isNew ? "新增信源" : `编辑信源 · ${editing.name || editing.id}`}</h2>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(null)}>
                关闭
              </button>
            </div>
            {err && (
              <div className="callout error" style={{ marginBottom: 12 }}>
                {err}
              </div>
            )}
            <div className="form-grid">
              <div className="field">
                <label>唯一标识</label>
                <input
                  className="input mono"
                  disabled={!isNew}
                  placeholder="如：openai-blog"
                  value={editing.id}
                  onChange={(e) => setEditing({ ...editing, id: e.target.value })}
                />
              </div>
              <div className="field">
                <label>名称</label>
                <input
                  className="input"
                  placeholder="如：OpenAI 官方博客"
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                />
              </div>
              <div className="field">
                <label>类型</label>
                <select
                  className="select"
                  value={editing.kind}
                  onChange={(e) => setEditing({ ...editing, kind: e.target.value })}
                >
                  {Object.entries(KIND_LABELS).map(([val, label]) => (
                    <option key={val} value={val}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>分级</label>
                <select
                  className="select"
                  value={editing.tier}
                  onChange={(e) => setEditing({ ...editing, tier: e.target.value })}
                >
                  {Object.entries(TIER_LABELS).map(([val, label]) => (
                    <option key={val} value={val}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>抓取间隔（分钟）</label>
                <input
                  className="input mono"
                  type="number"
                  value={editing.interval_minutes ?? 60}
                  onChange={(e) => setEditing({ ...editing, interval_minutes: Number(e.target.value) })}
                />
              </div>
              <div className="field">
                <label>参与模式</label>
                <select
                  className="select"
                  value={editing.participation_mode}
                  onChange={(e) => setEditing({ ...editing, participation_mode: e.target.value })}
                >
                  {Object.entries(MODE_LABELS).map(([val, label]) => (
                    <option key={val} value={val}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field full">
                <label>
                  抓取配置（JSON）
                  <InfoTip content="不同信源类型所需参数不同，例如 RSS 类型需填写 feedUrl 字段。" />
                </label>
                <textarea className="textarea" value={configText} onChange={(e) => setConfigText(e.target.value)} />
              </div>
              <div className="field full row-between">
                <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={Boolean(editing.site_fulltext)}
                    onChange={(e) => setEditing({ ...editing, site_fulltext: e.target.checked })}
                  />
                  站内展示全文（默认关闭）
                </label>
                <button type="button" className="btn btn-primary" onClick={saveEdit}>
                  应用到草稿
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
