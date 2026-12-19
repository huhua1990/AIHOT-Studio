import { stableStringify, type ModuleMeta, type SceneBundle } from "@aihot-studio/bundle-schema";
import { formatTsValue, GENERATED_HEADER } from "./format.ts";

export function renderSiteTs(bundle: SceneBundle): string {
  const s = bundle.site;
  const tpl = s.SEO_TITLES.templates;
  return `${GENERATED_HEADER}import type { Founder } from "@aihot/contracts/site-config";

export const ENGLISH = ${formatTsValue(s.ENGLISH)};

export const EDITION_TIMES = ${formatTsValue(s.EDITION_TIMES)};

export const EDITION_WHEN = {
  daily: \`每天 \${EDITION_TIMES.daily}\`,
  weekly: \`每周一 \${EDITION_TIMES.weekly}\`,
  monthly: \`每月 1 日 \${EDITION_TIMES.monthly}\`,
};

export const SITE = ${formatTsValue(s.SITE)} as const;

export const POLICY = ${formatTsValue(s.POLICY)} as const;

export const NAV = ${formatTsValue(s.NAV)};

export const ITEM_COPY = ${formatTsValue(s.ITEM_COPY)};

export const ABOUT = ${formatTsValue(s.ABOUT)} as const;

export const AGENT = ${formatTsValue(s.AGENT)};

export const REPORTS = ${formatTsValue(s.REPORTS)};

export const ALERTS = ${formatTsValue(s.ALERTS)};

export const SOURCE_DEFAULTS = ${formatTsValue(s.SOURCE_DEFAULTS)};

export const COMMUNITY_FEEDS: { dev: string[]; hn: string[] } = ${formatTsValue(s.COMMUNITY_FEEDS)};

export const CARDS: Record<string, { kicker: string; title: string; subtitle: string; accent?: "hot" | "amber" }> = ${formatTsValue(s.CARDS)};

export const ACCESS: { ratePerMinute: number | null; userAgent: string | null } = ${formatTsValue(s.ACCESS)};

export const DEPLOYMENT = ${formatTsValue(s.DEPLOYMENT)} as const;

export const FEED_COPY: { allLeavesOut: string[] } = ${formatTsValue(s.FEED_COPY)};

export const PUBLIC_CATEGORIES = ${formatTsValue(s.PUBLIC_CATEGORIES)} as const;

export function withSubject(noun: string): string {
  return /[A-Za-z0-9]$/.test(SITE.subject) ? \`\${SITE.subject} \${noun}\` : \`\${SITE.subject}\${noun}\`;
}

export function subjectAfter(text: string, noun?: string): string {
  const gap = /^[A-Za-z0-9]/.test(SITE.subject) ? " " : "";
  return \`\${text}\${gap}\${noun ? withSubject(noun) : SITE.subject}\`;
}

const LATEST_REPORT_TEMPLATES = ${formatTsValue(tpl.latestReport)};
const TOPIC_SEO_TEMPLATES = ${formatTsValue(tpl.topic)};

export const SEO_TITLES = {
  hot: ${JSON.stringify(s.SEO_TITLES.hot)},
  all: ${JSON.stringify(s.SEO_TITLES.all)},
  agent: ${JSON.stringify(s.SEO_TITLES.agent)},
  about: ${JSON.stringify(s.SEO_TITLES.about)},
  latestReport: (kind: "daily" | "weekly" | "monthly", date: string): string =>
    LATEST_REPORT_TEMPLATES[kind].replaceAll("{date}", date),
  topic: (name: string, group: "company" | "field" | "genre", updated: string | null): string => {
    const base = group === "company" ? TOPIC_SEO_TEMPLATES.company : TOPIC_SEO_TEMPLATES.other;
    const suffix = updated ? TOPIC_SEO_TEMPLATES.updatedSuffix.replaceAll("{updated}", updated) : "";
    return \`\${base.replaceAll("{name}", name)}\${suffix}\`;
  },
};

export type { Founder };
`;
}

export function renderModelsTs(bundle: SceneBundle): string {
  return `${GENERATED_HEADER}import type { ModelPreset } from "@aihot/contracts/site-config";
export type { ModelPreset } from "@aihot/contracts/site-config";

export const PRESETS: Record<string, ModelPreset> = ${formatTsValue(bundle.models.PRESETS)};

export const DEFAULTS: Record<string, string> = ${formatTsValue(bundle.models.DEFAULTS)};
`;
}

export function renderSitePackageJson(enabledMeta: ModuleMeta[]): string {
  const pkg: Record<string, unknown> = {
    name: "@aihot/site",
    private: true,
    type: "module",
    sideEffects: false,
    exports: {
      ".": "./site.ts",
      "./models": "./models.ts",
      "./modules": "./modules/index.ts",
      "./modules/server": "./modules/server.ts",
      "./modules/web": "./modules/web.ts",
      "./pages/*": "./pages/*",
      "./brand/*": "./brand/*",
    },
  };
  if (enabledMeta.length > 0) {
    const deps: Record<string, string> = {};
    for (const meta of [...enabledMeta].sort((a, b) => a.packageName.localeCompare(b.packageName))) {
      deps[meta.packageName] = "*";
    }
    pkg.dependencies = deps;
  }
  return stableStringify(pkg);
}

export function renderSiteTsconfig(): string {
  return stableStringify({
    extends: "../tsconfig.base.json",
    include: ["./**/*.ts", "./**/*.tsx"],
  });
}

export function renderSiteModulesIndexTs(enabledMeta: ModuleMeta[]): string {
  const items = enabledMeta.filter((m) => m.entries.module && m.exports.module);
  const imports = items.map((m) => `import { ${m.exports.module} } from ${JSON.stringify(m.entries.module)};`);
  const list = items.map((m) => `  ${m.exports.module},`);
  return `${GENERATED_HEADER}import type { ModuleDeclaration } from "@aihot/contracts/modules";
${imports.join("\n")}${imports.length ? "\n\n" : "\n"}export const MODULES: readonly ModuleDeclaration[] = [${list.length ? `\n${list.join("\n")}\n` : ""}];
`;
}

export function renderSiteModulesServerTs(enabledMeta: ModuleMeta[]): string {
  const items = enabledMeta.filter((m) => m.entries.server && m.exports.server);
  const imports = items.map((m) => `import { ${m.exports.server} } from ${JSON.stringify(m.entries.server)};`);
  const list = items.map((m) => `  ${m.exports.server},`);
  return `${GENERATED_HEADER}import type { ServerModule } from "@aihot/backend/modules";
${imports.join("\n")}${imports.length ? "\n\n" : "\n"}export const SERVER_MODULES: readonly ServerModule[] = [${list.length ? `\n${list.join("\n")}\n` : ""}];
`;
}

export function renderSiteModulesWebTs(enabledMeta: ModuleMeta[]): string {
  const items = enabledMeta.filter((m) => m.entries.web && m.exports.web);
  const imports = items.map((m) => `import { ${m.exports.web} } from ${JSON.stringify(m.entries.web)};`);
  const list = items.map((m) => `  ${m.exports.web},`);
  return `${GENERATED_HEADER}import type { WebModule } from "@aihot/web/modules";
${imports.join("\n")}${imports.length ? "\n\n" : "\n"}export const WEB_MODULES: readonly WebModule[] = [${list.length ? `\n${list.join("\n")}\n` : ""}];
`;
}

export function renderSiteModulesConfigTs(bundle: SceneBundle): string {
  return `${GENERATED_HEADER}export const MODULE_CONFIGS: Record<string, Record<string, unknown>> = ${formatTsValue(bundle.modules.enabled)};
`;
}
