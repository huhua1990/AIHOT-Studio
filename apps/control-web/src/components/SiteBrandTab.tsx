import { useEffect, useState } from "react";
import type { SerializedSceneBundle } from "../api.ts";

export interface SiteBrandTabProps {
  bundle: SerializedSceneBundle;
  onChange: (next: SerializedSceneBundle) => void;
}

export function SiteBrandTab({ bundle, onChange }: SiteBrandTabProps) {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [advancedText, setAdvancedText] = useState("");
  const [jsonErr, setJsonErr] = useState<string | null>(null);

  useEffect(() => {
    setAdvancedText(
      JSON.stringify(
        {
          ABOUT: bundle.site.ABOUT,
          REPORTS: bundle.site.REPORTS,
          PUBLIC_CATEGORIES: bundle.site.PUBLIC_CATEGORIES,
          POLICY: bundle.site.POLICY,
        },
        null,
        2,
      ),
    );
  }, [bundle.site]);

  function updateSiteField(key: string, value: unknown) {
    onChange({
      ...bundle,
      site: {
        ...bundle.site,
        SITE: { ...bundle.site.SITE, [key]: value },
      },
    });
  }

  function applyAdvancedJson() {
    try {
      const parsed = JSON.parse(advancedText) as Record<string, unknown>;
      setJsonErr(null);
      onChange({
        ...bundle,
        site: {
          ...bundle.site,
          ...parsed,
        },
      });
    } catch (err) {
      setJsonErr(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div className="section-stack">
      <div className="card">
        <div className="card-header">
          <h3>站点身份与域名</h3>
          <span className="badge badge-L3">变更触发 L3</span>
        </div>
        <div className="form-grid">
          <div className="field">
            <label>站名 (SITE.name)</label>
            <input
              className="input"
              value={bundle.site.SITE.name}
              onChange={(e) => updateSiteField("name", e.target.value)}
            />
          </div>
          <div className="field">
            <label>行业词 (SITE.subject)</label>
            <input
              className="input"
              value={bundle.site.SITE.subject}
              onChange={(e) => updateSiteField("subject", e.target.value)}
            />
          </div>
          <div className="field">
            <label>访问域名</label>
            <input
              className="input mono"
              value={bundle.manifest.domain}
              onChange={(e) => onChange({ ...bundle, manifest: { ...bundle.manifest, domain: e.target.value } })}
            />
          </div>
          <div className="field">
            <label>引擎版本 (engineVersion)</label>
            <input
              className="input mono"
              value={bundle.manifest.engineVersion}
              onChange={(e) => onChange({ ...bundle, manifest: { ...bundle.manifest, engineVersion: e.target.value } })}
            />
          </div>
          <div className="field full">
            <label>首页标题 (SITE.homeTitle)</label>
            <input
              className="input"
              value={bundle.site.SITE.homeTitle}
              onChange={(e) => updateSiteField("homeTitle", e.target.value)}
            />
          </div>
          <div className="field full">
            <label>一句话简介 (SITE.description)</label>
            <input
              className="input"
              value={bundle.site.SITE.description}
              onChange={(e) => updateSiteField("description", e.target.value)}
            />
          </div>
          <div className="field">
            <label>Tagline</label>
            <input
              className="input"
              value={bundle.site.SITE.tagline}
              onChange={(e) => updateSiteField("tagline", e.target.value)}
            />
          </div>
          <div className="field">
            <label>MCP 工具前缀</label>
            <input
              className="input mono"
              value={bundle.site.SITE.mcpPrefix}
              onChange={(e) => updateSiteField("mcpPrefix", e.target.value)}
            />
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h3>出刊时间与展示</h3>
        </div>
        <div className="form-grid">
          <div className="field">
            <label>日报时间（北京时间 HH:00 / HH:30）</label>
            <input
              className="input mono"
              value={bundle.site.EDITION_TIMES.daily}
              onChange={(e) =>
                onChange({
                  ...bundle,
                  site: { ...bundle.site, EDITION_TIMES: { ...bundle.site.EDITION_TIMES, daily: e.target.value } },
                })
              }
            />
          </div>
          <div className="field">
            <label>周报时间</label>
            <input
              className="input mono"
              value={bundle.site.EDITION_TIMES.weekly}
              onChange={(e) =>
                onChange({
                  ...bundle,
                  site: { ...bundle.site, EDITION_TIMES: { ...bundle.site.EDITION_TIMES, weekly: e.target.value } },
                })
              }
            />
          </div>
          <div className="field">
            <label>月报时间</label>
            <input
              className="input mono"
              value={bundle.site.EDITION_TIMES.monthly}
              onChange={(e) =>
                onChange({
                  ...bundle,
                  site: { ...bundle.site, EDITION_TIMES: { ...bundle.site.EDITION_TIMES, monthly: e.target.value } },
                })
              }
            />
          </div>
          <div className="field">
            <label>推荐理由文案 (ITEM_COPY.reasonLabel)</label>
            <input
              className="input"
              value={bundle.site.ITEM_COPY.reasonLabel}
              onChange={(e) =>
                onChange({
                  ...bundle,
                  site: { ...bundle.site, ITEM_COPY: { ...bundle.site.ITEM_COPY, reasonLabel: e.target.value } },
                })
              }
            />
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h3>高级站点配置 JSON</h3>
          <button type="button" className="btn btn-sm" onClick={() => setAdvancedOpen((v) => !v)}>
            {advancedOpen ? "收起" : "展开编辑"}
          </button>
        </div>
        {advancedOpen && (
          <div className="section-stack" style={{ gap: 10 }}>
            {jsonErr && <div className="callout error">JSON 解析错误：{jsonErr}</div>}
            <textarea
              className="textarea"
              style={{ minHeight: 280 }}
              value={advancedText}
              onChange={(e) => setAdvancedText(e.target.value)}
            />
            <div>
              <button type="button" className="btn btn-primary btn-sm" onClick={applyAdvancedJson}>
                应用 JSON 修改到草稿
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-header">
          <h3>品牌与页面资源</h3>
        </div>
        <div className="chip-row">
          {Object.keys(bundle.brandFiles).sort().map((k) => (
            <span key={k} className="badge badge-neutral">
              brand/{k}
            </span>
          ))}
          {Object.keys(bundle.pages).sort().map((k) => (
            <span key={k} className="badge badge-teal">
              pages/{k}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
