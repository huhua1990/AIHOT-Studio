# 架构设计

本文档记录 `AIHOT-Studio` 的核心架构决策、组件拓扑、隔离与挂载方案、控制面数据结构以及上游 AIHOT 引擎同步策略。

## 1. 已确认的核心决策与非目标

### 已确认决策

| 维度 | 选型 | 理由 |
|---|---|---|
| **运行与隔离形态** | 控制面插件平台 + 按场景独立运行实例 | 天然隔离数据库、pg-boss 队列、付费预算熔断、缓存和 MCP/RSS 出口，无需改造 AIHOT 支持多租户 |
| **AIHOT 对接方式** | Sidecar 落盘 + 分级生效 / 滚动重启（零侵入） | 规避改造 80+ 处 `@aihot/site`、`@aihot/industry` 静态导入，未来同步上游开源更新几乎零冲突 |
| **场景插件抽象** | 声明式场景配置包（`site/` + `industry/`）+ 可插拔公共模块库（`modules/`） | 新场景纯配置化扩展，通用功能模块一次开发、多场景按需勾选传参复用 |
| **底层编排底座** | 单机 / 少量宿主机 + Docker Compose + Caddy + 共享 PostgreSQL（按场景分库） | 适合几到几十个业务场景，部署与排障成本远低于 Kubernetes |
| **配置存储与版本** | 控制面 DB 存草稿与不可变发布快照 + 标准场景包导入/导出 | 兼顾 Web UI 可视化运维、一键回滚与本地 AI Agent 批量生成/调优场景 |
| **发布与安全门禁** | 轻量模式（Schema 校验 + 提示词语法/引用检查 + 直接发布 + 人工快照回滚） | 复杂度最低、迭代最快 |
| **项目边界** | 独立仓库/独立服务（Node 24 + TS + Fastify + PG + React） | 与上游 AIHOT 仓库彻底解耦 |

### 明确的非目标（当前阶段不做）

- 不在 AIHOT 引擎内实现单进程多租户路由或运行时 Proxy 壳；
- 不支持每个场景自带完全任意的专属业务代码模块（定制代码统一收敛为公共模块库）；
- 不强制要求 SelectBench 样本评测或双人审批作为发布阻断门禁；
- 不在初期引入 Kubernetes Operator 或复杂分布式调度。

## 2. 总体架构图

```mermaid
flowchart TB
  subgraph CP["控制面：AIHOT Studio (独立服务)"]
    UI["Web 控制台 (场景 / 提示词 / 模块 / 发布与回滚)"]
    API["Control Plane API (Fastify + 校验器 + 编译器)"]
    CPDB[("控制面 PostgreSQL (草稿 / 快照 / 模块 / 密钥)")]
    STORE[("素材与快照存储 (本地卷或 S3)")]
    UI --> API
    API --> CPDB
    API --> STORE
  end

  subgraph GW["统一接入层"]
    Caddy["Caddy 2 反向代理 (动态加载 Caddyfile.d)"]
  end

  subgraph PG["共享数据底座"]
    SharedPG[("PostgreSQL 17 (按场景独立 Database 与 Role)")]
  end

  subgraph S1["场景实例 A (Compose Project: scene-ai)"]
    SC1["scene-sidecar (监听 / 校验 / 落盘 / 分级生效)"]
    VOL1[("挂载卷: releases/vN 与 current 软链")]
    API1["aihot-api (API + Web SSR)"]
    WK1["aihot-worker (pg-boss)"]
    SC1 -->|"原子切换"| VOL1
    VOL1 --> API1
    VOL1 --> WK1
  end

  subgraph S2["场景实例 B (Compose Project: scene-nba)"]
    SC2["scene-sidecar"]
    VOL2[("挂载卷: releases/vN 与 current 软链")]
    API2["aihot-api"]
    WK2["aihot-worker"]
    SC2 -->|"原子切换"| VOL2
    VOL2 --> API2
    VOL2 --> WK2
  end

  API -.->|"SSE / Webhook 推送 Release 事件"| SC1
  API -.->|"SSE / Webhook 推送 Release 事件"| SC2
  SC1 -->|"L1 同步: Admin API / DB"| API1
  SC2 -->|"L1 同步: Admin API / DB"| API2
  Caddy --> API1
  Caddy --> API2
  API1 & WK1 --> SharedPG
  API2 & WK2 --> SharedPG
```

## 3. 宿主机目录与资源隔离布局

```text
/srv/aihot-platform/
├── shared/
│   ├── postgres/                      # 共享 PostgreSQL 17 数据目录与初始化脚本
│   ├── caddy/
│   │   ├── Caddyfile                  # 主配置: import Caddyfile.d/*.caddy
│   │   └── Caddyfile.d/
│   │       ├── studio.caddy           # 控制面域名路由
│   │       ├── ai.caddy               # 场景 ai 域名路由与 HTTPS
│   │       └── nba.caddy              # 场景 nba 域名路由与 HTTPS
│   └── studio/                        # AIHOT-Studio 控制面服务与快照存储
│       ├── docker-compose.yml
│       └── storage/                   # brand 素材与 Release tarball
└── scenes/
    ├── ai/                            # Compose Project: scene-ai
    │   ├── docker-compose.yml         # 由控制面渲染生成
    │   ├── .env                       # 由控制面解密生成（指向 aihot_ai）
    │   ├── releases/
    │   │   ├── v1/                    # 不可变快照（site/ + industry/ + web-build/）
    │   │   └── v2/
    │   ├── current -> releases/v2     # 原子软链
    │   ├── state.json                 # Sidecar 本地已应用版本与哈希状态
    │   └── data/                      # AIHOT_DATA_DIR（备份、OG 缓存等）
    └── nba/                           # Compose Project: scene-nba
        └── ...
```

### 网络与数据库隔离规则

1. **Docker 网络**：
   - `aihot-edge`（外部桥接网络）：仅 Caddy 与各场景 `api` 加入，用于统一反向代理；
   - `aihot-db`（内部桥接网络）：共享 PostgreSQL 与各场景 `setup` / `api` / `worker`、`studio` 加入，不对宿主机暴露数据库端口；
   - `aihot-control`（内部桥接网络）：`studio` 控制面与各场景 `scene-sidecar` 通信。
2. **PostgreSQL 隔离**：
   - 每个场景创建独立数据库 `aihot_<sceneId>` 与专属 Role `aihot_<sceneId>`，仅授予该库的读写与 `CREATEDB`（仅测试按需）以外的最小权限，避免跨场景误访问。

## 4. 通用基础镜像与挂载覆盖

所有场景复用同一套从上游 AIHOT 构建的通用基础镜像 `aihot-base:<engine-version>`：

1. **镜像内容**：
   - 上游 AIHOT 引擎完整运行时代码（`apps/api`、`apps/worker`、`packages/*`、`scripts/*`、`database/migrations/*`、`node_modules`）；
   - 预装的公共模块库 `modules/*`（默认不写入任何 `site/modules/` 启用项，保持干净底座）；
   - 报头字生成所需的字体依赖（可选缓存 `@fontsource/noto-sans-sc` 包，用于 L3 自动生成 `nameplates/`）。
2. **运行时挂载覆盖**：
   - `releases/current/site` → `/app/site:ro`
   - `releases/current/industry` → `/app/industry:ro`
   - `releases/current/web-build` → `/app/apps/web/build:ro`（L3 增量构建产物）
   - `data/` → `/data`（对应 `AIHOT_DATA_DIR`）
3. **新增并启动一个场景的标准生命周期**：
   1. 在共享 PG 中幂等创建 `aihot_<sceneId>` 数据库与专属账号；
   2. 编译 `Release v1`（渲染 `site/`、`industry/`、`.env`），执行首次 `apps/web` 构建（若含品牌字或自定义模块）；
   3. 渲染 `scenes/<sceneId>/docker-compose.yml`；
   4. 执行 `setup` 容器（`node scripts/migrate.ts && node scripts/seed.ts`），完成主迁移 + 启用模块迁移 + 初始信源导入；
   5. 启动 `api`、`worker` 与 `scene-sidecar`；
   6. 写入 `Caddyfile.d/<sceneId>.caddy` 并执行 `caddy reload`，零停机签发 HTTPS 证书并上线。

> [!NOTE]
> 由于 AIHOT 容器内 `apps/api` 和 `apps/worker` 由 Node 24 直接运行 TypeScript 源码，仅 `apps/web` 需要 Vite/React Router 构建产物，挂载覆盖时务必保证 `current` 是原子软链切换，且不要在运行中直接覆盖 `current/` 目录内文件。

## 5. 控制面 PostgreSQL 数据模型

控制面使用独立数据库（如 `aihot_studio`），核心表结构设计如下：

| 表名 | 核心字段 | 用途 |
|---|---|---|
| `scenes` | `id`, `slug`, `display_name`, `domain`, `engine_version`, `status`, `active_release_id`, `host_id`, `created_at`, `updated_at` | 场景注册表、绑定域名、当前引擎版本与线上激活版本 |
| `scene_drafts` | `scene_id`, `bundle_json`, `updated_by`, `updated_at`, `revision` | 可编辑草稿（结构化配置 JSON + 提示词引用/内容），乐观锁 `revision` 防并发覆盖 |
| `scene_releases` | `id`, `scene_id`, `version`, `manifest_hash`, `bundle_tar_path`, `diff_level`, `diff_summary`, `validation_report`, `created_by`, `created_at` | 不可变发布快照，记录每次编译产物的 SHA-256、变更级别（L1/L2/L3）和回滚依据 |
| `scene_secrets` | `scene_id`, `key`, `ciphertext`, `nonce`, `key_version`, `updated_at` | AES-256-GCM 加密存储的实例密钥（`LLM_API_KEY`、推送 Webhook、DB 密码等），不进入明文快照日志 |
| `module_registry` | `name`, `version`, `display_name`, `description`, `config_schema_json`, `env_keys`, `engine_compat`, `enabled` | 公共 `modules/` 模块元信息与参数 Schema 注册表 |
| `deploy_events` | `id`, `scene_id`, `release_id`, `phase`, `level`, `status`, `log_excerpt`, `started_at`, `finished_at` | 每次发布、L1/L2/L3 执行、健康检查和回滚的可观测审计记录 |
| `sidecar_heartbeats` | `scene_id`, `applied_release_id`, `applied_hash`, `engine_version`, `api_status`, `worker_status`, `last_seen_at` | Sidecar 心跳与当前实例实际运行状态 |

## 6. 上游 `KKKKhazix/AIHOT` 同步与灰度升级策略

1. **保持引擎仓库纯净**：单独维护一个跟踪 `KKKKhazix/AIHOT` `main` 分支的 `aihot-engine` 仓库（如需公共 `modules/`，以独立补丁或 CI 构建阶段拷贝叠加，避免污染引擎核心文件）。
2. **发版构建新镜像**：
   - 上游发布更新 → 拉取并合并 → CI/本地构建新镜像 `aihot-base:vX.Y`；
   - 运行引擎兼容性检查，比对上游 `site/site.ts`、`industry/taxonomy.ts`、`industry/selection.ts`、`site/models.ts` 是否新增或变更导出字段。
3. **编译器兼容升级**：
   - 若上游新增配置字段，在 `AIHOT-Studio` 的 **Compiler 模板**中补齐安全默认值，并同步更新 JSON Schema（老场景无需手动修改即可编译通过）。
4. **分场景灰度升级**：
   - 在控制面先将 1 个非核心场景的 `engine_version` 切到 `vX.Y`；
   - 触发该场景重新编译快照、`setup`（执行在线迁移）、L3 构建与滚动重启；
   - 观察 `smoke.ts` 与心跳正常后，再批量推进其余场景。
