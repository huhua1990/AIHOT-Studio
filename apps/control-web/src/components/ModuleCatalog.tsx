import type { ModuleMeta } from "../api.ts";
import { IconPuzzle, InfoTip } from "./ui.tsx";

export function ModuleCatalog({ modules }: { modules: ModuleMeta[] }) {
  return (
    <div className="page-wrap">
      <header className="page-head">
        <div className="page-head-title">
          <h1>插件库</h1>
          <InfoTip
            title="可复用公共模块"
            content="一次开发、多场景按需勾选启用并注入参数。所有模块均自动扫描注册表，编译时自动装配到对应场景中。"
          />
        </div>
        <div className="page-head-meta">
          <span className="badge badge-neutral">共 {modules.length} 个</span>
        </div>
      </header>

      <div className="module-grid">
        {modules.map((mod) => (
          <div key={mod.name} className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div className="row-between">
              <div className="title-with-tip">
                <span
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: 8,
                    display: "grid",
                    placeItems: "center",
                    background: "var(--teal-tint)",
                    color: "var(--teal)",
                  }}
                >
                  <IconPuzzle size={15} />
                </span>
                <h3 style={{ fontSize: 19 }}>{mod.displayName}</h3>
              </div>
              <span className="badge badge-teal">v{mod.version}</span>
            </div>
            <p style={{ color: "var(--ink-soft)", margin: 0 }}>{mod.description}</p>
            <div className="chip-row" style={{ marginTop: "auto", paddingTop: 4 }}>
              {Object.keys(mod.configSchema.properties ?? {}).map((prop) => (
                <span key={prop} className="badge badge-neutral">
                  {prop}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
