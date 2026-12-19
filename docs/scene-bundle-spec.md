# 场景插件包与模块规范

本文档定义 `AIHOT-Studio` 的核心契约：**标准场景插件包（Scene Bundle）**、与上游 AIHOT 文件的 1:1 映射、确定性编译器规则、公共 `modules/` 参数化规范以及发布前轻量校验规则。

## 1. 标准 `scene-bundle/` 目录结构

控制面内部以结构化 JSON + Markdown 存储场景配置，导出或导入的标准场景包目录结构如下：

```text
scene-bundle/
├── manifest.json            # 场景元信息：sceneId、domain、engineVersion、enabledModules[]
├── site.json                # 对应 site/site.ts
├── models.json              # 对应 site/models.ts
├── changelog.json           # 对应 site/changelog.json
├── taxonomy.json            # 对应 industry/taxonomy.ts
├── english.json             # 对应 industry/english.ts
├── topics.json              # 对应 industry/topics.json
├── sources.json             # 对应 industry/sources.json
├── selection.json           # 对应 industry/selection.ts
├── wording.json             # 对应 industry/wording.ts
├── modules.json             # 已启用的公共模块列表及各自参数对象
├── prompts/                 # 对应 industry/prompts/*.md（预筛、评分、写作、归组、周月报等）
├── pages/
│   ├── terms.md             # 对应 site/pages/terms.md
│   └── privacy.md           # 对应 site/pages/privacy.md
├── public/                  # 对应 site/public/（robots.txt、manifest.webmanifest、openapi-v1.json 等）
├── brand/                   # logo.svg、icon*.png、favicon.ico、wordmark*.svg、contact/qr-*
└── secrets.enc              # 加密存储的实例密钥（导出时可选剥离或仅保留键名模板 secrets.example.env）
```

> [!NOTE]
> `secrets.enc` 不进入 Git 版本库，也不写入普通 Release 快照；发布时由控制面在受控通道中单独解密渲染到目标场景的 `.env`。

## 2. Scene Bundle ↔ AIHOT 文件映射表

| Scene Bundle 文件 | AIHOT 目标路径 | 变更触发的生效级别 | 说明 |
|---|---|---|---|
| `site.json` | `site/site.ts` | **L3** | 站名、行业词、`EDITION_TIMES`、`NAV`、`PUBLIC_CATEGORIES`、`ABOUT`、`REPORTS`、`ITEM_COPY`、`DEPLOYMENT` 等 |
| `models.json` | `site/models.ts` | **L2** | `PRESETS` 具名模型与 `DEFAULTS` 各步骤路由 |
| `changelog.json` | `site/changelog.json` | **L3** | 更新日志条目与 `latestVersion` |
| `pages/*.md` | `site/pages/*.md` | **L3** | 使用规则与隐私说明模板（编译期由 Web `?raw` 打包） |
| `public/*` | `site/public/*` | **L2** | 网站根目录固定文件（`robots.txt`、`manifest.webmanifest`、`openapi-v1.json`、`.well-known/security.txt`） |
| `brand/*` | `site/brand/*` | **L3** | 图标、Wordmark、Logo 组件资产、关于页二维码 |
| `modules.json` | `site/modules/{index,server,web}.ts` + `site/package.json` + `site/modules/config.ts` | **L3** | 启用模块装配与参数注入 |
| `taxonomy.json` | `industry/taxonomy.ts` | **L3** | `CATEGORIES`、`RELEASE`、`PLAIN_TERMS`、`ITEM_TYPES`、标签词表、`ENTITIES`、防张冠李戴词典 |
| `english.json` | `industry/english.ts` | **L3** | 英文分类/标签/主题/单位映射 |
| `topics.json` | `industry/topics.json` | **L2** | 主题目录（`company` / `field` / `genre`） |
| `sources.json` | DB `sources` 表（Admin API 同步）+ `industry/sources.json` | **L1** | 初始导入与增量 upsert / pause 同步 |
| `selection.json` | `industry/selection.ts` | **L2** | T1/T1_5/T2 入选门槛、`classes`、`browseFloor` |
| `wording.json` | `industry/wording.ts` | **L2** | `READER_WORDING` 正则与替换规则 |
| `prompts/*.md` | `industry/prompts/*.md` | **L2** | 预筛、评分、写作、结构化、归组、综述、周月报提示词 |

## 3. 确定性编译器（Compiler）规则

由于上游 AIHOT 直接导入 TypeScript 文件（例如 `site/site.ts`、`industry/taxonomy.ts`、`industry/selection.ts`），编译器负责把结构化 JSON **确定性地**渲染为合法且格式稳定的 TS/MD/JSON 文件。

### 3.1 渲染原则

1. **相同输入必得相同字节输出**：对象键排序固定、缩进统一（2 空格）、换行统一为 `\n`，确保 SHA-256 哈希可准确驱动 Diff 与分级生效。
2. **正则与函数安全序列化**：`wording.json` 或 `taxonomy.json` 中的正则以 `{ "source": "...", "flags": "..." }` 描述，编译器校验 `new RegExp(source, flags)` 合法后输出字面量，禁止在 JSON 中执行任意 JS 代码。
3. **保留 AIHOT 导出签名**：生成的 `site/site.ts`、`site/models.ts`、`industry/taxonomy.ts`、`industry/selection.ts`、`industry/wording.ts`、`industry/english.ts` 必须严格匹配上游 AIHOT 的导出名与类型约束；对于 JSON 未提供的新增可选字段，由当前 `engineVersion` 对应的编译器模板填入安全默认值。
4. **报头字（Nameplates）触发标记**：当检测到 `site.json` 中的行业词（影响日报/周报/月报报头文字）与上一版本不同时，编译器在构建元数据 `build-meta.json` 中标记 `regenerateNameplates: true`，指示 Sidecar 在 L3 构建前运行 `node scripts/nameplates.ts package`。

### 3.2 模块装配生成规则（`site/modules/*`）

上游 AIHOT 框架通过 `site/modules/` 下的三份清单发现启用的模块：

- `site/modules/index.ts` → 导出 `MODULES: readonly ModuleDeclaration[]`
- `site/modules/server.ts` → 导出 `SERVER_MODULES: readonly ServerModule[]`
- `site/modules/web.ts` → 导出 `WEB_MODULES: readonly WebModule[]`

当场景在 `modules.json` 中勾选了 `["leaderboard", "reset-monitor"]` 并传入参数时，编译器自动生成：

```ts
// site/modules/index.ts (由 AIHOT-Studio Compiler 自动生成，请勿手工修改)
import type { ModuleDeclaration } from "@aihot/contracts/modules";
import { leaderboardModule } from "@aihot/leaderboard/module";
import { resetMonitorModule } from "@aihot/reset-monitor/module";

export const MODULES: readonly ModuleDeclaration[] = [
  leaderboardModule,
  resetMonitorModule,
];
```

同理生成 `site/modules/server.ts` 与 `site/modules/web.ts`，并在 `site/package.json` 的 `dependencies` 中写入对应模块包名；模块参数则写入：

1. 环境变量 `AIHOT_MODULE_<NAME>_CONFIG`（JSON 字符串，适合运行时可调参数）或
2. `site/modules/config.ts`（适合前端构建期需读取的展示参数）。

若场景未启用任何模块，三份清单均输出空数组 `[]`。

## 4. 公共模块库（`modules/`）参数化规范

针对现有 `dev` 分支中的 `modules/leaderboard`、`modules/reset-monitor` 等功能模块，迁入平台公共模块库时只需补充一份 `module-meta.json`：

```json
{
  "name": "leaderboard",
  "packageName": "@aihot/leaderboard",
  "version": "1.0.0",
  "displayName": "模型榜单",
  "description": "抓取并展示模型能力与价格榜单页面",
  "engineCompat": ">=1.0.0",
  "entries": {
    "module": "@aihot/leaderboard/module",
    "server": "@aihot/leaderboard/server",
    "web": "@aihot/leaderboard/web"
  },
  "exports": {
    "module": "leaderboardModule",
    "server": "leaderboardServerModule",
    "web": "leaderboardWebModule"
  },
  "envKeys": ["LEADERBOARD_SOURCE_URL"],
  "configSchema": {
    "type": "object",
    "properties": {
      "title": { "type": "string", "default": "模型榜" },
      "sourceUrl": { "type": "string", "format": "uri" },
      "syncCron": { "type": "string", "default": "0 */6 * * *" }
    },
    "required": ["sourceUrl"]
  }
}
```

### 模块接入约束

- 模块自身的数据库迁移必须继续放在 `modules/<name>/migrations/` 下，使用独立且不冲突的文件名（从 `0055` 起遵循上游单条在线语句约束）；
- 场景新增启用模块时，Sidecar 在切换 `api`/`worker` 前自动执行一次 `node scripts/migrate.ts`；
- 停用某个模块时，默认**保留**其历史数据库表与数据（不自动执行 `DROP TABLE`），便于随时重新启用或手动清理。

## 5. 发布前轻量校验规范

在控制面点击“发布”时，同步执行以下毫秒级轻量校验：

### 5.1 Error 级别（阻断发布）

1. **JSON Schema 校验**：校验 `manifest.json`、`site.json`、`models.json`、`changelog.json`、`taxonomy.json`、`english.json`、`topics.json`、`sources.json`、`selection.json`、`wording.json`、`modules.json` 的类型、必填项与枚举合法性。
2. **提示词模板校验**（对齐 AIHOT `packages/backend/src/editorial/prompts.ts`）：
   - `{{> file}}` 引用的目标 `prompts/<file>.md` 必须存在；
   - `{{> file}}` 包含关系不得出现循环引用；
   - `{{variable}}` 必须在对应步骤允许的变量白名单内（含全局内置 `siteName`）。
3. **正则语法校验**：校验 `wording.json` 与 `taxonomy.json` 中所有正则均可正常编译。
4. **模块依赖校验**：`modules.json` 中的每个模块必须存在于 `module_registry`，且参数通过该模块的 `configSchema` 校验。

### 5.2 Warning 级别（提示但不阻断）

1. **主题实体引用**：`topics.json` 中 `company` 主题的 `entityId` 是否存在于 `taxonomy.json` 的 `ENTITIES`；
2. **公开分类映射**：`site.json` 中 `PUBLIC_CATEGORIES` 引用的分类 key 是否存在于 `taxonomy.json` 的 `CATEGORIES`；
3. **信源归属实体**：`sources.json` 中 `owner_entity_id` 是否存在于 `ENTITIES`；
4. **分类/标签与提示词同步提醒**：当 `taxonomy.json` 中的 `CATEGORIES` 或 `ITEM_TYPES` 发生变化但 `prompts/structure.md`、`prompts/content-understanding.md`、`prompts/selection-score.md` 未同步变更时发出提醒。

## 6. 双向导入与导出流程

1. **逆向提取（AIHOT 分支 → Scene Bundle）**：
   - 提供 CLI 脚本 `studio extract --repo <path> --out <bundle-dir>`，可从现有 `dev`、`nba` 等分支读取 `site/` 与 `industry/` 导出为标准 `scene-bundle/`；
   - 随后在控制面“导入场景包”即可完成存量业务迁移。
2. **导出给 AI Agent 调优（Scene Bundle → 本地目录 / ZIP）**：
   - 在控制面点击“导出场景包”（自动剥离明文密钥），交给本地 AI Agent（如 Claude Code、Codex）批量编辑 `prompts/*.md`、`taxonomy.json` 或 `sources.json`；
   - 修改完成后上传导回控制面创建新草稿 → 跑轻量校验 → 一键发布。
