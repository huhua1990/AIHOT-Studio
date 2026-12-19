import type { ModuleMeta } from "../api.ts";

export function ModuleCatalog({ modules }: { modules: ModuleMeta[] }) {
  return (
    <div className="page-wrap">
      <section className="hero">
        <div>
          <div className="hero-kicker">Reusable Module Registry</div>
          <h1>公共模块库</h1>
          <p>
            一次开发、多场景按需勾选启用并注入参数。所有模块均读取自 <code>registry/modules/*/module-meta.json</code>，
            编译时自动装配到 <code>site/modules/&#123;index,server,web&#125;.ts</code>。
          </p>
        </div>
      </section>

      <div className="module-grid">
        {modules.map((mod) => (
          <div key={mod.name} className="card">
            <div className="row-between" style={{ marginBottom: 8 }}>
              <h3 style={{ fontSize: 20 }}>{mod.displayName}</h3>
              <span className="badge badge-teal">v{mod.version}</span>
            </div>
            <div className="mono" style={{ fontSize: 12, color: "var(--ink-muted)", marginBottom: 10 }}>
              {mod.packageName}
            </div>
            <p style={{ color: "var(--ink-soft)", margin: "0 0 14px" }}>{mod.description}</p>
            <div className="chip-row">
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
