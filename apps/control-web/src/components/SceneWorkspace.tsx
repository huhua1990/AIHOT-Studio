import { useCallback, useEffect, useState } from "react";
import { studioApi, type ModuleMeta, type SceneDetailResponse, type SerializedSceneBundle } from "../api.ts";
import { EditorialTab } from "./EditorialTab.tsx";
import { ModulesSecretsTab } from "./ModulesSecretsTab.tsx";
import { OverviewPublishTab } from "./OverviewPublishTab.tsx";
import { PromptsTab } from "./PromptsTab.tsx";
import { SiteBrandTab } from "./SiteBrandTab.tsx";
import { SourcesTab } from "./SourcesTab.tsx";

export interface SceneWorkspaceProps {
  sceneId: string;
  initialTab?: string;
  modules: ModuleMeta[];
  onBack: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

type WsTab = "overview" | "site" | "sources" | "prompts" | "editorial" | "modules";

export function SceneWorkspace({ sceneId, initialTab, modules, onBack, onNotify }: SceneWorkspaceProps) {
  const [tab, setTab] = useState<WsTab>((initialTab as WsTab) || "overview");
  const [detail, setDetail] = useState<SceneDetailResponse | null>(null);
  const [bundle, setBundle] = useState<SerializedSceneBundle | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await studioApi.getScene(sceneId);
      setDetail(res);
      setBundle(res.draft.bundle);
      setDirty(false);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  }, [sceneId, onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  function handleBundleChange(next: SerializedSceneBundle) {
    setBundle(next);
    setDirty(true);
  }

  async function saveDraft(): Promise<boolean> {
    if (!detail || !bundle) return false;
    setBusy(true);
    try {
      const res = await studioApi.saveDraft(sceneId, detail.draft.revision, bundle);
      setDetail({
        ...detail,
        draft: { ...detail.draft, revision: res.revision, bundle, updatedAt: res.updatedAt },
        validation: res.validation,
        diff: res.diff,
      });
      setDirty(false);
      onNotify(`草稿已保存（rev ${res.revision}）`);
      return true;
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function saveAndPublish() {
    if (dirty) {
      const ok = await saveDraft();
      if (!ok) return;
    }
    setBusy(true);
    try {
      const res = await studioApi.publish(sceneId);
      onNotify(`已发布 v${res.release.version}（${res.release.diffLevel}）`);
      await load();
      setTab("overview");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  }

  async function handleRollback(releaseId: string) {
    try {
      await studioApi.rollback(sceneId, releaseId);
      onNotify("已推送回滚指令至 Sidecar");
      await load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  }

  async function handleDelete() {
    if (!window.confirm(`确定从控制面删除场景「${sceneId}」？`)) return;
    try {
      await studioApi.deleteScene(sceneId);
      onNotify(`已删除场景「${sceneId}」`);
      onBack();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  }

  async function refreshSecrets() {
    const res = await studioApi.getScene(sceneId);
    setDetail(res);
  }

  if (!detail || !bundle) {
    return (
      <div className="page-wrap">
        <div className="empty-panel">
          <p>正在加载场景工作台…</p>
        </div>
      </div>
    );
  }

  const errCount = detail.validation?.errors.length ?? 0;
  const diffLevel = detail.diff?.level ?? "none";

  const tabs: Array<{ key: WsTab; label: string; count?: string | number }> = [
    { key: "overview", label: "发布与状态", count: detail.releases.length ? `v${detail.releases[0].version}` : "0" },
    { key: "site", label: "站点与品牌" },
    { key: "sources", label: "信源管理", count: bundle.sources.sources?.length ?? 0 },
    { key: "prompts", label: "提示词", count: Object.keys(bundle.prompts ?? {}).length },
    { key: "editorial", label: "分类与精选" },
    { key: "modules", label: "模块与密钥", count: Object.keys(bundle.modules.enabled ?? {}).length },
  ];

  return (
    <div>
      <div className="workspace-bar">
        <div className="ws-identity">
          <button type="button" className="btn btn-ghost btn-sm" onClick={onBack}>
            ← 返回总览
          </button>
          <div>
            <span className="ws-title">{detail.scene.displayName}</span>
            <span className="mono" style={{ marginLeft: 10, fontSize: 12, color: "var(--ink-muted)" }}>
              {detail.scene.id} · {detail.scene.domain} · rev {detail.draft.revision}
            </span>
          </div>
        </div>

        <div className="ws-actions">
          <span className={`badge ${errCount > 0 ? "badge-L3" : "badge-L1"}`}>
            {errCount > 0 ? `${errCount} 个校验错误` : "校验通过"}
          </span>
          {diffLevel !== "none" && <span className={`badge badge-${diffLevel}`}>预计 {diffLevel}</span>}
          {dirty && <span className="badge badge-L2">未保存</span>}
          <button type="button" className="btn btn-sm" disabled={busy || !dirty} onClick={() => void saveDraft()}>
            保存草稿
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={busy || (!dirty && errCount > 0)}
            onClick={() => void saveAndPublish()}
          >
            {busy ? "处理中…" : dirty ? "保存并发布" : "发布新版本"}
          </button>
        </div>
      </div>

      <div className="ws-layout">
        <aside className="ws-sidebar">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              className={`ws-tab ${tab === t.key ? "active" : ""}`}
              onClick={() => setTab(t.key)}
            >
              <span>{t.label}</span>
              {t.count !== undefined && <span className="tab-count">{t.count}</span>}
            </button>
          ))}
        </aside>

        <main>
          {tab === "overview" && (
            <OverviewPublishTab
              detail={detail}
              onRollback={handleRollback}
              onDeleteScene={handleDelete}
              onCopy={(text, label) => {
                void navigator.clipboard?.writeText(text);
                onNotify(`已复制 ${label}`);
              }}
            />
          )}
          {tab === "site" && <SiteBrandTab bundle={bundle} onChange={handleBundleChange} />}
          {tab === "sources" && <SourcesTab bundle={bundle} onChange={handleBundleChange} />}
          {tab === "prompts" && <PromptsTab bundle={bundle} onChange={handleBundleChange} />}
          {tab === "editorial" && (
            <EditorialTab sceneId={sceneId} bundle={bundle} onChange={handleBundleChange} onNotify={onNotify} />
          )}
          {tab === "modules" && (
            <ModulesSecretsTab
              sceneId={sceneId}
              bundle={bundle}
              modules={modules}
              secrets={detail.secrets}
              onChange={handleBundleChange}
              onRefreshSecrets={refreshSecrets}
              onNotify={onNotify}
            />
          )}
        </main>
      </div>
    </div>
  );
}
