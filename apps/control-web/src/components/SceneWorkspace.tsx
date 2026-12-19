import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { studioApi, type ModuleMeta, type SceneDetailResponse, type SerializedSceneBundle } from "../api.ts";
import { EditorialTab } from "./EditorialTab.tsx";
import { ModulesSecretsTab } from "./ModulesSecretsTab.tsx";
import { OverviewPublishTab } from "./OverviewPublishTab.tsx";
import { PromptsTab } from "./PromptsTab.tsx";
import { SiteBrandTab } from "./SiteBrandTab.tsx";
import { SourcesTab } from "./SourcesTab.tsx";
import { IconAlert, IconArrowLeft, IconArrowRight, IconCheck, IconCircle, InfoTip } from "./ui.tsx";

export interface SceneWorkspaceProps {
  sceneId: string;
  initialTab?: string;
  modules: ModuleMeta[];
  onBack: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

type WsTab = "site" | "sources" | "prompts" | "editorial" | "modules" | "overview";
type StepStatus = "done" | "incomplete" | "error" | "optional";

interface StepMeta {
  key: WsTab;
  label: string;
  optional: boolean;
}

interface StepState {
  status: StepStatus;
  sub: string;
  reason: string;
}

const WORKFLOW_STEPS: StepMeta[] = [
  { key: "site", label: "站点品牌", optional: false },
  { key: "sources", label: "信源配置", optional: false },
  { key: "prompts", label: "提示词", optional: false },
  { key: "editorial", label: "分类与精选", optional: true },
  { key: "modules", label: "模块与密钥", optional: true },
  { key: "overview", label: "校验与发布", optional: false },
];

const INCLUDE_RE = /\{\{>\s*([A-Za-z][\w.-]*)\s*\}\}/g;

const DIFF_LABELS: Record<string, string> = {
  L1: "L1 · 热同步",
  L2: "L2 · 轻量切换",
  L3: "L3 · 增量构建",
};

function countMissingPromptRefs(prompts: Record<string, string>): number {
  let missing = 0;
  for (const content of Object.values(prompts)) {
    INCLUDE_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = INCLUDE_RE.exec(content)) !== null) {
      if (!(m[1] in prompts)) missing += 1;
    }
  }
  return missing;
}

function hasErrorMatching(detail: SceneDetailResponse, keywords: string[]): boolean {
  const errors = detail.validation?.errors ?? [];
  return errors.some((e) => {
    const f = e.file.toLowerCase();
    return keywords.some((kw) => f.includes(kw));
  });
}

function computeStepStates(
  detail: SceneDetailResponse,
  bundle: SerializedSceneBundle,
  dirty: boolean,
): Record<WsTab, StepState> {
  // 1. 站点品牌
  const siteErr = hasErrorMatching(detail, ["site", "manifest"]);
  const siteRequiredMissing =
    !bundle.site.SITE.name?.trim() ||
    !bundle.site.SITE.subject?.trim() ||
    !bundle.manifest.domain?.trim() ||
    !bundle.site.SITE.homeTitle?.trim() ||
    !bundle.site.SITE.description?.trim();
  const site: StepState = siteErr
    ? { status: "error", sub: "校验有误", reason: "站点或清单配置存在校验错误，请修正后再发布" }
    : siteRequiredMissing
      ? { status: "incomplete", sub: "待完善", reason: "站名、行业词、域名、首页标题或简介尚未填完" }
      : { status: "done", sub: "已完成", reason: "站点基础身份与出刊信息已就绪" };

  // 2. 信源配置
  const sourceCount = bundle.sources.sources?.length ?? 0;
  const sourceErr = hasErrorMatching(detail, ["source"]);
  const sources: StepState = sourceErr
    ? { status: "error", sub: "校验有误", reason: "信源配置存在校验错误，请检查" }
    : sourceCount === 0
      ? { status: "incomplete", sub: "待添加", reason: "尚未添加任何信源，至少需要 1 个信源" }
      : { status: "done", sub: `${sourceCount} 个信源`, reason: `已配置 ${sourceCount} 个信源` };

  // 3. 提示词
  const promptCount = Object.keys(bundle.prompts ?? {}).length;
  const missingRefs = countMissingPromptRefs(bundle.prompts ?? {});
  const promptErr = hasErrorMatching(detail, ["prompt"]) || missingRefs > 0;
  const prompts: StepState = promptErr
    ? {
        status: "error",
        sub: missingRefs > 0 ? `缺 ${missingRefs} 处引用` : "校验有误",
        reason: missingRefs > 0 ? `提示词存在 ${missingRefs} 处缺失的子引用` : "提示词文件存在校验错误",
      }
    : promptCount === 0
      ? { status: "incomplete", sub: "待补充", reason: "尚未配置任何提示词文件" }
      : { status: "done", sub: `${promptCount} 份模板`, reason: `已就绪 ${promptCount} 份提示词模板` };

  // 4. 分类与精选（选配）
  const editorialErr = hasErrorMatching(detail, ["selection", "taxonomy", "topic", "english", "model"]);
  const editorial: StepState = editorialErr
    ? { status: "error", sub: "校验有误", reason: "分类、精选门槛或词典配置存在校验错误" }
    : { status: "optional", sub: "默认就绪", reason: "已预置默认精选门槛与词典，可直接跳过" };

  // 5. 模块与密钥（选配）
  const enabledCount = Object.keys(bundle.modules.enabled ?? {}).length;
  const secretCount = detail.secrets.length;
  const moduleErr = hasErrorMatching(detail, ["module"]);
  const modules: StepState = moduleErr
    ? { status: "error", sub: "校验有误", reason: "模块配置存在校验错误，请检查参数" }
    : enabledCount > 0 || secretCount > 0
      ? {
          status: "done",
          sub: `${enabledCount} 模块 · ${secretCount} 密钥`,
          reason: `已启用 ${enabledCount} 个模块，配置 ${secretCount} 项密钥`,
        }
      : { status: "optional", sub: "默认就绪", reason: "无需挂载模块或密钥也可正常运行，按需开启" };

  // 6. 校验与发布
  const errCount = detail.validation?.errors.length ?? 0;
  const hasPublished = Boolean(detail.scene.activeReleaseId);
  const hasPendingDiff = Boolean(detail.diff && detail.diff.level !== "none");
  const overview: StepState =
    errCount > 0
      ? { status: "error", sub: `${errCount} 个错误`, reason: `共有 ${errCount} 个校验错误阻断发布` }
      : hasPublished && !dirty && !hasPendingDiff
        ? {
            status: "done",
            sub: detail.releases[0] ? `线上 v${detail.releases[0].version}` : "已发布",
            reason: "当前草稿与线上版本一致，无待发布变更",
          }
        : {
            status: "incomplete",
            sub: hasPublished ? "待发布变更" : "待首次发布",
            reason: hasPublished ? "检测到未发布变更，确认无误后点击发布" : "完成前序必填配置后即可发布首个版本",
          };

  return { site, sources, prompts, editorial, modules, overview };
}

function renderStepIcon(status: StepStatus, index: number, isActive: boolean) {
  if (status === "error") return <IconAlert size={16} />;
  if (status === "done") return <IconCheck size={15} />;
  if (isActive) return <span>{index + 1}</span>;
  if (status === "optional") return <IconCircle size={12} />;
  return <span>{index + 1}</span>;
}

export function SceneWorkspace({ sceneId, initialTab, modules, onBack, onNotify }: SceneWorkspaceProps) {
  const validInitial = WORKFLOW_STEPS.some((s) => s.key === initialTab) ? (initialTab as WsTab) : undefined;
  const [tab, setTab] = useState<WsTab>(validInitial || "site");
  const autoLocatedRef = useRef(Boolean(validInitial));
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
      if (!autoLocatedRef.current) {
        const states = computeStepStates(res, res.draft.bundle, false);
        const firstAttention = WORKFLOW_STEPS.find(
          (s) => states[s.key].status === "error" || states[s.key].status === "incomplete",
        );
        setTab(firstAttention ? firstAttention.key : "overview");
        autoLocatedRef.current = true;
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  }, [sceneId, onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  const stepStates = useMemo(() => {
    if (!detail || !bundle) return null;
    return computeStepStates(detail, bundle, dirty);
  }, [detail, bundle, dirty]);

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
      onNotify(`草稿已保存（#${res.revision}）`);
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
      onNotify(`已发布 v${res.release.version}（${DIFF_LABELS[res.release.diffLevel] ?? res.release.diffLevel}）`);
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
    if (!window.confirm(`确定从控制面删除场景「${detail?.scene.displayName ?? sceneId}」？`)) return;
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

  if (!detail || !bundle || !stepStates) {
    return (
      <div className="page-wrap">
        <div className="empty-panel">
          <p>正在加载场景配置…</p>
        </div>
      </div>
    );
  }

  const errCount = detail.validation?.errors.length ?? 0;
  const diffLevel = detail.diff?.level ?? "none";
  const requiredStepKeys: WsTab[] = ["site", "sources", "prompts"];
  const requiredDoneCount = requiredStepKeys.filter((k) => stepStates[k].status === "done").length;

  const activeIndex = WORKFLOW_STEPS.findIndex((s) => s.key === tab);
  const currentStep = WORKFLOW_STEPS[activeIndex] ?? WORKFLOW_STEPS[0];
  const prevStep = activeIndex > 0 ? WORKFLOW_STEPS[activeIndex - 1] : null;
  const nextStep = activeIndex < WORKFLOW_STEPS.length - 1 ? WORKFLOW_STEPS[activeIndex + 1] : null;

  return (
    <div>
      <div className="workspace-bar">
        <div className="ws-identity">
          <button type="button" className="btn btn-ghost btn-sm" onClick={onBack}>
            <IconArrowLeft size={14} />
            返回
          </button>
          <div>
            <span className="ws-title">{detail.scene.displayName}</span>
            <span className="ws-sub-meta">
              <span className="mono">{detail.scene.domain}</span> · 草稿 #{detail.draft.revision}
            </span>
          </div>
        </div>

        <div className="ws-actions">
          <span className={`badge ${requiredDoneCount === 3 ? "badge-L1" : "badge-L2"}`}>
            必配 {requiredDoneCount}/3
          </span>
          <span className={`badge ${errCount > 0 ? "badge-L3" : "badge-L1"}`}>
            {errCount > 0 ? `${errCount} 个校验错误` : "校验通过"}
          </span>
          {diffLevel !== "none" && (
            <span className={`badge badge-${diffLevel}`}>
              {DIFF_LABELS[diffLevel] ?? diffLevel}
              <InfoTip
                align="right"
                title="预计发布影响级别"
                content={
                  <>
                    <strong>L1</strong> 仅热同步信源，零重启；<strong>L2</strong> 轻量切换提示词或门槛，免构建；
                    <strong>L3</strong> 涉及品牌、站点结构或模块，需增量构建切换。
                  </>
                }
              />
            </span>
          )}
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
            {busy ? "处理中…" : dirty ? "保存并发布" : "发布版本"}
          </button>
        </div>
      </div>

      <div className="ws-pipeline-wrap">
        <div className="ws-pipeline-inner">
          <nav className="ws-pipeline" aria-label="场景配置流程">
            {WORKFLOW_STEPS.map((step, idx) => {
              const st = stepStates[step.key];
              const isActive = step.key === tab;
              return (
                <button
                  key={step.key}
                  type="button"
                  className={`step-node ${st.status} ${isActive ? "active" : ""}`}
                  title={st.reason}
                  aria-current={isActive ? "step" : undefined}
                  onClick={() => setTab(step.key)}
                >
                  <span className="step-circle">{renderStepIcon(st.status, idx, isActive)}</span>
                  <span className="step-label-row">
                    <span>{step.label}</span>
                    {step.optional && <span className="step-opt-tag">选配</span>}
                  </span>
                  <span className="step-sub">{st.sub}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </div>

      <main className="ws-main-wrap" key={tab}>
        {tab === "site" && <SiteBrandTab bundle={bundle} onChange={handleBundleChange} />}
        {tab === "sources" && (
          <SourcesTab sceneId={sceneId} bundle={bundle} onChange={handleBundleChange} onNotify={onNotify} />
        )}
        {tab === "prompts" && (
          <PromptsTab sceneId={sceneId} bundle={bundle} onChange={handleBundleChange} onNotify={onNotify} />
        )}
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

        <footer className="ws-step-footer">
          <div>
            {prevStep ? (
              <button type="button" className="btn btn-sm" onClick={() => setTab(prevStep.key)}>
                <IconArrowLeft size={13} />
                上一步：{prevStep.label}
              </button>
            ) : (
              <span className="ws-step-footer-info">第 1 / {WORKFLOW_STEPS.length} 步</span>
            )}
          </div>

          <span className="ws-step-footer-info">{stepStates[currentStep.key].reason}</span>

          <div>
            {nextStep ? (
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setTab(nextStep.key)}>
                {currentStep.optional ? `跳过，进入${nextStep.label}` : `下一步：${nextStep.label}`}
                <IconArrowRight size={13} />
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={busy || (!dirty && errCount > 0)}
                onClick={() => void saveAndPublish()}
              >
                {busy ? "处理中…" : dirty ? "保存并立即发布" : "立即发布"}
              </button>
            )}
          </div>
        </footer>
      </main>
    </div>
  );
}
