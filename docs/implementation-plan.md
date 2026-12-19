# 分阶段实施计划

本文档规划 `AIHOT-Studio` 的目标工程结构以及 Phase 1 ~ Phase 4 的具体任务拆解、交付物与验收标准。

## 1. 目标工程目录结构

```text
AIHOT-Studio/
├── apps/
│   ├── control-api/          # 控制面后端（Node 24 + TS + Fastify + PostgreSQL）
│   │   └── src/
│   │       ├── routes/       # 场景、草稿、发布、回滚、模块、密钥、Sidecar 接口
│   │       ├── services/     # 编排、PG 分库、Caddy 配置生成、部署事件记录
│   │       └── db/           # 控制面数据库迁移与查询
│   ├── control-web/          # 控制面前端（React + Tailwind）
│   │   └── src/
│   │       ├── pages/        # 场景列表、配置表单、提示词编辑器、模块管理、发布历史、状态监控
│   │       └── components/
│   └── sidecar/              # 运行在每个场景旁的轻量守护进程（Node 24 + TS）
│       └── src/
│           ├── watcher.ts    # SSE 监听 + 30s 轮询兜底
│           ├── apply.ts      # SHA-256 校验、原子落盘、L1/L2/L3 执行器
│           ├── sync-sources.ts # L1 信源差异同步（upsert + pause）
│           └── docker.ts     # Docker Compose 重启与 worker 优雅排水控制
├── packages/
│   ├── bundle-schema/        # Scene Bundle 与 module-meta.json 的 JSON Schema / Zod 定义
│   ├── compiler/             # 确定性编译器（JSON → site/*.ts、industry/*.ts、site/modules/*）
│   ├── validator/            # 轻量校验器（Schema + 提示词语法/引用 + 跨文件一致性）
│   └── extractor/            # 逆向提取器（从现有 AIHOT 分支 site/ + industry/ 提取 Bundle）
├── deploy/
│   ├── studio/               # 控制面自身 Docker Compose 与示例环境变量
│   ├── shared-pg/            # 共享 PostgreSQL 17 编排模板
│   ├── caddy/                # 统一 Caddy 网关主模板
│   └── scene-template/       # 单场景 docker-compose.yml 渲染模板
├── docs/                     # 架构、规范、协议与计划文档
├── tests/                    # 编译器、校验器、提取器与协议契约测试
├── package.json              # npm workspaces
└── tsconfig.base.json
```

## 2. Phase 1：场景编译器与编排原型（约 1 周）

**目标**：在不开发控制面 UI 的前提下，先验证“标准 Scene Bundle → 编译渲染 → 单一基础镜像挂载覆盖 → 多场景共享 PG + Caddy 同机共存”的完整闭环。

### 任务拆解

1. **定义 Schema（`packages/bundle-schema`）**：
   - 对齐上游 AIHOT 当前的 `site/site.ts`、`site/models.ts`、`site/changelog.json`、`industry/taxonomy.ts`、`industry/english.ts`、`industry/topics.json`、`industry/sources.json`、`industry/selection.ts`、`industry/wording.ts`；
   - 定义 `manifest.json`、`modules.json` 与 `module-meta.json` Schema。
2. **实现确定性编译器（`packages/compiler`）**：
   - 实现 JSON → TS/MD/JSON 渲染器，保证输出字节级确定性；
   - 支持正则对象安全序列化；
   - 支持根据 `modules.json` 自动生成 `site/modules/{index,server,web}.ts`、`site/package.json` 依赖声明与模块参数文件。
3. **实现轻量校验器（`packages/validator`）**：
   - JSON Schema 校验；
   - 提示词 `{{> include}}` 存在性、无环检查及 `{{variable}}` 白名单校验；
   - `entityId`、`PUBLIC_CATEGORIES`、`owner_entity_id` 等跨文件 Warning 检查。
4. **实现逆向提取 CLI（`packages/extractor`）**：
   - 编写命令将现有 `AIHOT` 仓库的 `dev` 与 `nba` 两个分支提取为两份标准 `scene-bundle/`。
5. **构建基础镜像与编排模板（`deploy/`）**：
   - 验证 `aihot-base:<version>` 镜像打包公共 `modules/*` 后的挂载运行方式；
   - 提供共享 PG 17（建库脚本）、统一 Caddy 网关、单场景 `docker-compose.yml` 模板；
   - 在本地/测试机用同一基础镜像同时拉起 `ai` 与 `nba` 两个场景。

### 验收标准

- `dev` 与 `nba` 两个分支能无损提取为 `scene-bundle/`，并重新编译出与原站行为一致的 `site/` 与 `industry/`；
- 编译输出对 `AIHOT` 执行 `npm run typecheck` 通过；
- 同一宿主机上两个场景通过 Caddy 不同域名访问均正常响应，数据库、队列、缓存互不干扰；
- 重复编译同一份 Bundle 产生的 SHA-256 哈希完全一致。

## 3. Phase 2：Sidecar Agent 与分级热生效（约 1 周）

**目标**：实现零侵入的自动化配置下发、L1/L2/L3 分级生效、优雅排水与一键回滚。

### 任务拆解

1. **实现 `apps/sidecar` 基础框架**：
   - 实现 SSE 订阅 + `30s` 轮询兜底、SHA-256 校验、`.staging` 暂存与原子软链切换、本地历史版本保留与清理。
2. **实现 Diff 分级计算器**：
   - 对比目标与当前版本的 `manifest` 文件哈希，自动判定 `L1` / `L2` / `L3` 以及 `requiresNameplates`、`requiresMigrate`。
3. **实现 L1 信源同步器（`sync-sources.ts`）**：
   - 对接 AIHOT 后台/运维接口实现 `sources.json` 的增量 `upsert` 与缺失项 `pause`；
   - 保证幂等执行且不破坏历史抓取记录。
4. **实现 L2 / L3 执行器与优雅排水（`apply.ts`、`docker.ts`）**：
   - L2：复用 `web-build` → 切链 → 重启 `api` → `worker` 优雅排水重启（尊重 `515s`）；
   - L3：可选运行 `scripts/nameplates.ts` → 隔离构建 `apps/web` → 可选运行 `scripts/migrate.ts` → 切链 → 滚动重启 → 必要时 `caddy reload`；
   - 实现连续发布合并（Coalescing）与失败状态上报。
5. **实现回滚验证流程**：
   - 验证从 `vN` 一键回滚至 `v(N-1)` 时的缓存命中、原子切换与状态恢复。

### 验收标准

- 仅改 `sources.json`：触发 L1，0 重启，数秒内新信源入库、已删信源变更为暂停；
- 仅改 `prompts/selection-score.md` 或 `selection.json`：触发 L2，0 构建，`api` 在 5 秒内生效，`worker` 无强制强杀、在途任务回执完整；
- 修改 `site.json` 站名或启用/停用公共模块：触发 L3，构建成功前旧版本持续可用，构建完成后原子切换且新页面/模块正常访问；
- 回滚到历史版本能快速恢复线上状态，且失败构建不会污染 `current` 软链。

## 4. Phase 3：控制面平台 API 与 Web 控制台（约 2 周）

**目标**：交付可视化的多场景插件维护平台，完成从“命令行工具”到“团队可日常自助运维平台”的升级。

### 任务拆解

1. **搭建 `apps/control-api`**：
   - 完成控制面 PG 迁移（`scenes`、`scene_drafts`、`scene_releases`、`scene_secrets`、`module_registry`、`deploy_events`、`sidecar_heartbeats`）；
   - 实现场景 CRUD 与一键开站编排（建库、渲染 Compose、写 Caddy 配置）；
   - 实现草稿编辑（乐观锁）、轻量校验接口、不可变 Release 编译发布、回滚、标准 Bundle 导入/导出；
   - 实现密钥 AES-256-GCM 加密存储与 Sidecar 专属 Token 鉴权接口（含 SSE 事件流）。
2. **搭建 `apps/control-web`**：
   - 场景总览页：各场景状态、域名、当前版本、Sidecar 心跳、`api`/`worker` 状态；
   - 可视化配置编辑器：站点文案、分类标签、主题、门槛、模型路由、信源列表；
   - 提示词编辑器：Markdown 编辑、实时占位符与 `{{> include}}` 语法校验、Diff 预览；
   - 模块市场与勾选页：读取 `module_registry`，根据 `configSchema` 动态渲染参数表单；
   - 发布与回滚页：展示每次变更级别（L1/L2/L3）、校验报告、部署日志流与一键回滚按钮；
   - 密钥管理与场景包导入/导出入口。
3. **公共模块整理与注册**：
   - 将现有 `leaderboard`、`reset-monitor` 补充 `module-meta.json` 并录入 `module_registry`，验证多场景按需开启。

### 验收标准

- 在 Web 控制台可独立完成“新建场景 → 勾选模块与配置参数 → 编辑提示词/信源 → 校验 → 发布 → 查看上线状态”全流程；
- 校验存在 Error（如损坏的 `{{> missing}}`）时阻断发布并精准提示位置；
- 支持从 ZIP/目录导入已有场景包，并支持导出当前场景包（不含明文密钥）；
- 密钥在 UI 与日志中脱敏显示。

## 5. Phase 4：生态增强（按需演进）

- **AI 辅助创建新场景**：输入行业定位、关注信源和精选偏好，由 LLM 自动生成标准 `Scene Bundle` 草稿导入平台，人工微调后发布；
- **可选 SelectBench 评测集成**：在平台内发起指定场景的样本评测任务，辅助校准评分提示词与门槛；
- **多宿主机扩展**：抽象 `HostAdapter`，将单机 Docker Compose 编排平滑扩展至多台宿主机管理；
- **上游版本兼容性巡检**：新引擎版本发布时自动跑一遍所有线上场景的“干跑编译检查”，提前暴露缺失字段或模块不兼容风险。
