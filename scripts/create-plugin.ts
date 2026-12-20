import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SAFE_ID_RE = /^[a-z0-9][a-z0-9-]*$/;

export interface ScaffoldPluginOptions {
  name: string;
  displayName?: string;
  description?: string;
  outDir?: string;
}

export interface ScaffoldPluginResult {
  pluginDir: string;
  meta: Record<string, unknown>;
}

function toCamelCase(slug: string): string {
  return slug.replace(/-([a-z0-9])/g, (_m, c: string) => c.toUpperCase());
}

export async function scaffoldPlugin(opts: ScaffoldPluginOptions): Promise<ScaffoldPluginResult> {
  const name = opts.name.trim().toLowerCase();
  if (!SAFE_ID_RE.test(name)) {
    throw new Error(`插件标识 "${opts.name}" 非法，请使用小写字母、数字和连字符（如 my-radar）`);
  }

  const displayName = opts.displayName?.trim() || name;
  const description = opts.description?.trim() || `AIHOT Studio 社区扩展插件：${displayName}`;
  const outRoot = path.resolve(opts.outDir?.trim() || "./plugins");
  const pluginDir = path.join(outRoot, name);
  const camel = toCamelCase(name);
  const pkgName = `@aihot-community/${name}`;

  const meta = {
    name,
    packageName: pkgName,
    version: "1.0.0",
    displayName,
    description,
    engineCompat: ">=1.0.0",
    entries: {
      module: `${pkgName}/module`,
      server: `${pkgName}/server`,
      web: `${pkgName}/web`,
    },
    exports: {
      module: `${camel}Module`,
      server: `${camel}ServerModule`,
      web: `${camel}WebModule`,
    },
    envKeys: [],
    configSchema: {
      type: "object",
      properties: {
        title: {
          type: "string",
          description: "插件页面标题",
          default: displayName,
        },
        syncCron: {
          type: "string",
          description: "定时任务 Cron 表达式（Asia/Shanghai）",
          default: "0 */6 * * *",
        },
      },
      required: [],
    },
  };

  const exampleCode = `// ${displayName} (${pkgName}) 入口示例
export const ${camel}Module = {
  name: "${name}",
  pages: [
    { path: "${name}", file: "web/index.tsx" },
  ],
  apiPaths: [/^\\/api\\/site\\/${name}(?:\\/|$)/],
};

export const ${camel}ServerModule = {
  name: "${name}",
  async register(app: unknown, config: { title?: string; syncCron?: string }) {
    console.log("[plugin:${name}] registered", config);
    return app;
  },
};

export const ${camel}WebModule = {
  name: "${name}",
  title: "${displayName}",
};
`;

  const readme = `# ${displayName} (\`${name}\`)

> ${description}

## 文件结构

- \`module-meta.json\`：AIHOT Studio 插件清单与参数 Schema（安装时强制校验）。
- \`module.example.ts\`：前后端模块入口示例。

## 安装到 AIHOT Studio

1. 将本目录推送到任意公开 Git 仓库（支持子目录安装）。
2. 打开 AIHOT Studio → **插件库** → 点击右上角 **「+ 安装插件 / 蓝图」**。
3. 填入 Git 仓库 URL 或直接粘贴 \`module-meta.json\` 内容，即可一键安装到所有场景按需启用。

## 参数说明

| 字段 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| \`title\` | string | \`${displayName}\` | 插件页面标题 |
| \`syncCron\` | string | \`0 */6 * * *\` | 定时任务 Cron 表达式 |
`;

  await mkdir(pluginDir, { recursive: true });
  await writeFile(path.join(pluginDir, "module-meta.json"), `${JSON.stringify(meta, null, 2)}\n`, "utf8");
  await writeFile(path.join(pluginDir, "module.example.ts"), exampleCode, "utf8");
  await writeFile(path.join(pluginDir, "README.md"), readme, "utf8");

  return { pluginDir, meta };
}

function parseCliArgs(argv: string[]): ScaffoldPluginOptions {
  let name = "";
  let displayName: string | undefined;
  let description: string | undefined;
  let outDir: string | undefined;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--display-name" && argv[i + 1]) {
      displayName = argv[++i];
    } else if (arg === "--description" && argv[i + 1]) {
      description = argv[++i];
    } else if (arg === "--out-dir" && argv[i + 1]) {
      outDir = argv[++i];
    } else if (!arg.startsWith("-") && !name) {
      name = arg;
    }
  }
  return { name, displayName, description, outDir };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const opts = parseCliArgs(process.argv.slice(2));
  if (!opts.name) {
    console.error('用法: npm run create:plugin -- <plugin-name> [--display-name "显示名称"] [--out-dir "./plugins"]');
    process.exit(1);
  }
  scaffoldPlugin(opts)
    .then((res) => {
      console.log(`已生成 AIHOT Studio 插件脚手架：${res.pluginDir}`);
      console.log(`  - module-meta.json`);
      console.log(`  - module.example.ts`);
      console.log(`  - README.md`);
    })
    .catch((err) => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exit(1);
    });
}
