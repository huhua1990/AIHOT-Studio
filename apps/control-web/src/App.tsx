import { useCallback, useEffect, useState } from "react";
import { studioApi, type ModuleMeta, type SceneSummary } from "./api.ts";
import { AuditHostsView } from "./components/AuditHostsView.tsx";
import { ModuleCatalog } from "./components/ModuleCatalog.tsx";
import { NewSceneModal } from "./components/NewSceneModal.tsx";
import { SceneOverview } from "./components/SceneOverview.tsx";
import { SceneWorkspace } from "./components/SceneWorkspace.tsx";

export function App() {
  const [view, setView] = useState<"scenes" | "modules" | "audit" | "workspace">("scenes");
  const [scenes, setScenes] = useState<SceneSummary[]>([]);
  const [modules, setModules] = useState<ModuleMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeSceneId, setActiveSceneId] = useState<string | null>(null);
  const [initialTab, setInitialTab] = useState<string | undefined>(undefined);
  const [newModal, setNewModal] = useState<{ open: boolean; mode?: "extract" | "template"; ref?: string }>({
    open: false,
  });
  const [toast, setToast] = useState<{ msg: string; isError: boolean } | null>(null);

  const notify = useCallback((msg: string, isError = false) => {
    setToast({ msg, isError });
    window.setTimeout(() => {
      setToast((curr) => (curr?.msg === msg ? null : curr));
    }, 3200);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const [sRes, mRes] = await Promise.all([studioApi.listScenes(), studioApi.listModules()]);
      setScenes(sRes.scenes);
      setModules(mRes.modules);
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  function openScene(id: string, tab?: string) {
    setActiveSceneId(id);
    setInitialTab(tab);
    setView("workspace");
  }

  return (
    <div>
      <header className="topbar">
        <button
          type="button"
          className="brand"
          onClick={() => {
            setView("scenes");
            void refresh();
          }}
        >
          <span className="brand-mark">S</span>
          <span>
            <span className="brand-title">AIHOT Studio</span>
            <span className="brand-sub">Multi-Scene Control Plane</span>
          </span>
        </button>

        <nav className="nav-pills">
          <button
            type="button"
            className={`nav-pill ${view === "scenes" || view === "workspace" ? "active" : ""}`}
            onClick={() => {
              setView("scenes");
              void refresh();
            }}
          >
            场景总览
          </button>
          <button
            type="button"
            className={`nav-pill ${view === "modules" ? "active" : ""}`}
            onClick={() => setView("modules")}
          >
            公共模块库
          </button>
          <button
            type="button"
            className={`nav-pill ${view === "audit" ? "active" : ""}`}
            onClick={() => setView("audit")}
          >
            巡检与宿主机
          </button>
        </nav>

        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => setNewModal({ open: true, mode: "extract", ref: "dev" })}
        >
          + 新建场景
        </button>
      </header>

      {view === "scenes" && (
        <SceneOverview
          scenes={scenes}
          loading={loading}
          onOpenScene={openScene}
          onOpenNewModal={(mode, ref) => setNewModal({ open: true, mode, ref })}
        />
      )}

      {view === "modules" && <ModuleCatalog modules={modules} />}

      {view === "audit" && <AuditHostsView onNotify={notify} />}

      {view === "workspace" && activeSceneId && (
        <SceneWorkspace
          sceneId={activeSceneId}
          initialTab={initialTab}
          modules={modules}
          onBack={() => {
            setView("scenes");
            void refresh();
          }}
          onNotify={notify}
        />
      )}

      {newModal.open && (
        <NewSceneModal
          scenes={scenes}
          initialMode={newModal.mode}
          initialRef={newModal.ref}
          onClose={() => setNewModal({ open: false })}
          onCreated={(id) => {
            setNewModal({ open: false });
            void refresh();
            openScene(id, "overview");
          }}
          onNotify={notify}
        />
      )}

      {toast && <div className={`toast ${toast.isError ? "error" : ""}`}>{toast.msg}</div>}
    </div>
  );
}
