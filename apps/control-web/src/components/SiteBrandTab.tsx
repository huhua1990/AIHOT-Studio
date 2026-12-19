import { useEffect, useState } from "react";
import type { SerializedSceneBundle } from "../api.ts";
import { InfoTip, OptionalSection } from "./ui.tsx";

export interface SiteBrandTabProps {
  bundle: SerializedSceneBundle;
  onChange: (next: SerializedSceneBundle) => void;
}

export function SiteBrandTab({ bundle, onChange }: SiteBrandTabProps) {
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

  const brandKeys = Object.keys(bundle.brandFiles).sort();
  const pageKeys = Object.keys(bundle.pages).sort();

  return (
    <div className="section-stack">
      <div className="card">
        <div className="card-header">
          <div className="title-with-tip">
            <h3>基础身份与出刊时间</h3>
            <InfoTip
              title="发布影响：L3 增量构建"
              content="修改站名、域名、简介或出刊文案后，发布时会触发增量构建与报头更新。必填项包括站名、行业词、访问域名、首页标题与一句话简介。"
            />
          </div>
          <span className="badge badge-L3">变更触发 L3</span>
        </div>

        <div className="form-grid">
          <div className="field">
            <label>站名 *</label>
            <input
              className="input"
              placeholder="例如：AIHOT / 律界热点"
              value={bundle.site.SITE.name}
              onChange={(e) => updateSiteField("name", e.target.value)}
            />
          </div>
          <div className="field">
            <label>行业词 *</label>
            <input
              className="input"
              placeholder="例如：AI / 法律 / NBA"
              value={bundle.site.SITE.subject}
              onChange={(e) => updateSiteField("subject", e.target.value)}
            />
          </div>
          <div className="field">
            <label>访问域名 *</label>
            <input
              className="input mono"
              placeholder="例如：ai.example.com"
              value={bundle.manifest.domain}
              onChange={(e) => onChange({ ...bundle, manifest: { ...bundle.manifest, domain: e.target.value } })}
            />
          </div>
          <div className="field">
            <label>副标语</label>
            <input
              className="input"
              value={bundle.site.SITE.tagline}
              onChange={(e) => updateSiteField("tagline", e.target.value)}
            />
          </div>
          <div className="field full">
            <label>首页标题 *</label>
            <input
              className="input"
              value={bundle.site.SITE.homeTitle}
              onChange={(e) => updateSiteField("homeTitle", e.target.value)}
            />
          </div>
          <div className="field full">
            <label>一句话简介 *</label>
            <input
              className="input"
              value={bundle.site.SITE.description}
              onChange={(e) => updateSiteField("description", e.target.value)}
            />
          </div>
          <div className="field">
            <label>
              日报时间
              <InfoTip content="使用北京时间，格式如 08:00 或 08:30。" />
            </label>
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
        </div>
      </div>

      <OptionalSection
        title="进阶字段与品牌资源"
        summary="以下配置已内置合理默认值，常规场景无需修改即可正常发布；如有定制需求再展开调整。"
        items={[
          { name: "引擎版本", desc: `当前沿用 ${bundle.manifest.engineVersion}` },
          { name: "工具前缀", desc: `默认「${bundle.site.SITE.mcpPrefix || "自动"}」` },
          { name: "推荐理由文案", desc: `默认「${bundle.site.ITEM_COPY.reasonLabel}」` },
          { name: "高级站点 JSON", desc: "关于页、报告、分类合并与策略" },
          { name: "品牌与页面资源", desc: `已内置 ${brandKeys.length} 份品牌 / ${pageKeys.length} 份页面` },
        ]}
      >
        <div className="form-grid">
          <div className="field">
            <label>引擎版本</label>
            <input
              className="input mono"
              value={bundle.manifest.engineVersion}
              onChange={(e) => onChange({ ...bundle, manifest: { ...bundle.manifest, engineVersion: e.target.value } })}
            />
          </div>
          <div className="field">
            <label>
              工具前缀
              <InfoTip content="对外暴露检索工具时的命名前缀，一般与场景标识保持一致。" />
            </label>
            <input
              className="input mono"
              value={bundle.site.SITE.mcpPrefix}
              onChange={(e) => updateSiteField("mcpPrefix", e.target.value)}
            />
          </div>
          <div className="field full">
            <label>推荐理由文案</label>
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

        <div className="field">
          <label>高级站点配置（JSON）</label>
          {jsonErr && <div className="callout error">JSON 解析错误：{jsonErr}</div>}
          <textarea
            className="textarea"
            style={{ minHeight: 240 }}
            value={advancedText}
            onChange={(e) => setAdvancedText(e.target.value)}
          />
          <div style={{ marginTop: 6 }}>
            <button type="button" className="btn btn-primary btn-sm" onClick={applyAdvancedJson}>
              应用 JSON 到草稿
            </button>
          </div>
        </div>

        <div>
          <div style={{ fontSize: 12.5, fontWeight: 600, color: "var(--ink-soft)", marginBottom: 8 }}>
            已打包的品牌与页面资源
          </div>
          <div className="chip-row">
            {brandKeys.map((k) => (
              <span key={k} className="badge badge-neutral">
                品牌 / {k}
              </span>
            ))}
            {pageKeys.map((k) => (
              <span key={k} className="badge badge-teal">
                页面 / {k}
              </span>
            ))}
          </div>
        </div>
      </OptionalSection>
    </div>
  );
}
