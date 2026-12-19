<div align="center">

# AIHOT Studio

**面向 [AIHOT](https://github.com/KKKKhazix/AIHOT) 的自动化全场景编排与插件控制面**

*一套引擎底座 · N 个行业热点站 · 纯配置化发布 · 零侵入上游代码*

![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A524-339933?logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Fastify](https://img.shields.io/badge/Fastify-5-000000?logo=fastify&logoColor=white)
![Upstream](https://img.shields.io/badge/AIHOT-Zero%20Intrusion-0f5c66)

[快速上手](#快速上手) · [框架思路](#框架思路与架构设计) · [功能亮点](#核心功能说明) · [页面展示](#页面功能展示) · [文档索引](#文档与规范)

</div>

---

## 为什么需要 AIHOT Studio？

如果你正在用开源项目 **[KKKKhazix/AIHOT](https://github.com/KKKKhazix/AIHOT)** 搭建不止一个行业热点站（比如 AI、法律、金融、NBA、科技硬件……），很快会遇到同样的痛点：每开一个新行业，就要拉一条新分支、手动改几十个 `site/` 与 `industry/` 文件、重新构建部署，一旦上游发版还要逐个分支痛苦合并。

**AIHOT Studio** 把这套手工作坊升级为**自动化全场景控制面**：

| 维度 | 传统多分支维护 | 使用 AIHOT Studio |
|---|---|---|
| **新增行业场景** | 拉分支 → 改代码 → 手动部署 | 模板 / 克隆 / 分支提取 / AI 生成，分钟级建站 |
| **修改信源** | 改文件 → 跑脚本或重启 | **L1 零重启热同步**（差异更新 DB，保留历史归属） |
| **调整提示词/门槛** | 改源码 → 重建镜像 → 停机 | **L2 轻量切换**（免前端构建，优雅排水重启） |
| **品牌/模块变更** | 手动维护多套编译产物 | **L3 增量构建** + 不可变快照 + 一键回滚 |
| **与上游 AIHOT 关系** | 强耦合、合并冲突多 | **零侵入**，无需改动 AIHOT 核心代码，发版前可干跑巡检 |
| **运行与调试** | 强依赖 Docker 全家桶 | 同时支持 **本机进程（无 Docker）** 与 **Docker + SSH** 双模运维 |

---

## 框架思路与架构设计

AIHOT Studio 采用 **「控制面编排 + 声明式场景包 + 确定性编译器 + 双模 Sidecar 生效」** 的解耦架构：

```mermaid
flowchart LR
  subgraph CP["AIHOT Studio 控制面"]
    WEB["控制台 Web (React)"] --> API["控制面 API (Fastify)"]
    API --> VAL["Schema / 引用校验器"]
    VAL --> COMP["确定性编译器"]
    COMP --> REL["不可变快照 (tar.gz)"]
  end

  REL -->|"SSE 推送 + 拉取校验"| SC["Sidecar 代理"]

  subgraph RT["运行态（双模可选）"]
    SC -->|"RUNTIME_MODE=local"| LOC["本机进程模式 (无 Docker)"]
    SC -->|"RUNTIME_MODE=docker"| DOC["Docker Compose 模式"]
  end

  LOC --> AI["场景 A: AI (独立库 + 端口 3001)"]
  LOC --> NBA["场景 B: NBA (独立库 + 端口 3002)"]
  DOC --> PROD["生产多场景 (共享 PG 17 + Caddy 网关)"]
```

### 四大核心设计原则

1. **零侵入对接上游 AIHOT**
   不改造 AIHOT 核心的 80+ 处 `@aihot/site` / `@aihot/industry` 静态导入。编译后的标准产物由 Sidecar 自动装配进独立运行副本或容器挂载卷，上游 `KKKKhazix/AIHOT` 发版时直接平滑升级。
2. **场景彻底隔离，故障不扩散**
   每个场景拥有独立的配置快照、独立 PostgreSQL 数据库（共享 PG 17 实例，按场景分库）、独立端口/域名、独立 `api` 与 `worker` 进程以及独立预算熔断。
3. **声明式场景包（Scene Bundle）+ 可插拔模块**
   站点品牌、信源、提示词、分类词典、精选门槛与启用模块全部抽象为标准 JSON + Markdown；可复用业务能力沉淀在 `registry/modules/`，按需勾选并参数化注入。
4. **分级热生效，最小化扰动**

   基于发布快照的自动 Diff 结果，每次发布只触发最小必要动作：

   | 级别 | 触发变更范围 | 执行动作 | 扰动程度 |
   |---|---|---|---|
   | **L1** | 仅信源列表 (`sources.json`) | Sidecar 差异同步进 PostgreSQL（新增/更新/暂停，不物理删历史） | **0 重启、0 构建** |
   | **L2** | 提示词、精选门槛、词典、模型预设 | 同步快照后切换 `api`，优雅排水重启 `worker`（尊重 `515s` 排水窗口） | **免前端构建，秒级切换** |
   | **L3** | 站名/域名/品牌、页面、启用模块或引擎版本 | 增量构建 `@aihot/web`（按需重生成报头）、执行数据库迁移并切换重启 | **自动校验通过后原子切换** |

---

## 核心功能说明

### 1. 四种方式创建场景
- **分支提取**：基于 `git archive` 只读提取本地 AIHOT 仓库任意分支（如 `dev`、`nba`），**绝不修改原仓库工作区**。
- **AI 智能生成**：输入一段行业描述与精选偏好，配置 `LLM_API_KEY` 自动生成完整场景骨架；未配置时自动降级为本地规则生成。
- **默认模板**：基于预置行业模板快速初始化可编辑草稿。
- **克隆场景**：一键复制已有场景的信源、提示词与配置，快速衍生同类子站。

### 2. 6 步流程化配置工作台
- 告别平铺菜单与大段说明干扰，将所有配置串联为直观流程：
  `① 站点品牌 → ② 信源配置 → ③ 提示词 → ④ 分类与精选（选配） → ⑤ 模块与密钥（选配） → ⑥ 校验与发布`
- **实时状态诊断**：每个节点自动显示绿勾（已完成）、红叹号（校验错误或缺失引用）、琥珀虚线（待完善/待发布）、灰圈 `选配` 角标（可跳过），打开场景自动定位到首个待处理步骤。
- **免配项集中分层**：默认已就绪的进阶字段（引擎版本、高级 JSON、门槛样本校准、深层词典、密钥与接入参数）统一折叠收拢，并逐项说明默认行为，按需展开。
- **精细化校验**：发布前自动执行 Schema 校验、提示词 `{{> 引用}}` 完整性与循环引用检测、正则语法检查、模块注册表校验与跨文件一致性提示。

### 3. 公共模块库与安全密钥
- 扫描 `registry/modules/*/module-meta.json` 动态注册公共模块（内置示例：`模型榜单`、`重置监控`），按场景勾选并填写参数，编译期自动装配。
- 实例密钥采用 **AES-256-GCM** 加密存储，接口与界面永久脱敏，导出场景包时自动剔除密钥。

### 4. 双模运维中心（本机进程 & Docker）
- **运行场景统一视图**：支持按 `全部 / 本机进程 / Docker 容器` 筛选，集中展示每个场景的运行方式、线上版本、心跳时间、可点击访问地址、Worker 状态与运行目录。
- **在线运维动作**：每个场景直接支持 **打开站点**、**在线查看日志**（API 日志 / Worker 日志 / 部署事件流水）、**一键优雅重启**（通过 SSE 推送至 Sidecar）和 **进入配置**。
- **宿主机管理**：支持弹窗新增/编辑 `本机进程（无 Docker）`、`本机 Docker` 与 `SSH 远程 Docker` 节点。
- **引擎兼容性干跑巡检**：上游 AIHOT 发版前，输入目标版本号即可在隔离临时目录中对所有纳管场景一键执行校验与编译预检。

---

## 页面功能展示

控制台采用「现代报刊编辑部 × 精密仪器感」视觉风格（暖纸底色、墨绿/朱砂语义色、内联 SVG 图标、`ⓘ` 气泡收纳说明）：

| 页面 | 核心视图与交互亮点 |
|---|---|
| **场景** | 场景卡片网格，顶部光条随运行状态变色（运行中翠绿 / 异常朱砂 / 待连接墨绿 / 草稿暖灰）；展示线上版本、信源数、提示词数、中文模块标签、发布状态（`已发布` / `有待发布变更` / `草稿`）与快捷入口。 |
| **6 步工作台** | 顶部横向流程管线实时展示配置进度（`必配 X/3`）、预计变更级别（`L1/L2/L3`）、校验状态与底部「上一步 / 跳过并继续 / 立即发布」引导条；内置提示词引用点击跳转、门槛样本校准（SelectBench）、变更文件预览、不可变快照发布历史与一键回滚。 |
| **模块** | 公共模块注册中心，以卡片展示所有可复用扩展模块的版本、功能说明与可配置参数字段。 |
| **运维** | 置顶「运行场景」总览表（支持运行方式筛选、一键重启、日志弹窗查看 API/Worker/部署事件），下方衔接「宿主机管理」（弹窗维护本机与远程 SSH 节点）与「引擎兼容性干跑巡检」。 |

> 提示：可以在这里补充你的控制台截图，推荐放置位置 `docs/screenshots/{scenes,workspace,ops}.png`。

---

## 快速上手

### 环境要求

- **Node.js >= 24.0.0**（AIHOT 引擎同样要求 Node 24；使用 nvm 可先执行 `nvm use 24`）
- **PostgreSQL 17**（本机安装或 Docker 容器运行均可）
- **Git**（用于无损提取分支与创建独立运行副本）
- 一份本地 AIHOT 仓库（如 `/Users/huhua/study/ai/AIHOT`）

---

### 路线 A：无 Docker 本机全链路极速实战（推荐体验）

无需把 AIHOT 打进 Docker 镜像，直接在 macOS / Linux 本机跑通 **Studio 控制面 → Sidecar → 多场景热更新**：

#### 1. 安装依赖并启动控制面

```bash
git clone https://github.com/huhua1990/AIHOT-Studio.git
cd AIHOT-Studio
npm install
npm run start
```

打开浏览器访问 **`http://127.0.0.1:4100`**。

#### 2. 在控制台创建并发布场景

1. 点击右上角 **「+ 新建场景」→「分支提取」**。
2. 填写本地 AIHOT 仓库路径（如 `/Users/huhua/study/ai/AIHOT`）、分支（如 `dev`）、场景标识（如 `ai`）和域名。
3. 进入工作台核对必填项并点击 **「发布版本」**，生成 `v1`。
4. 在第 6 步 **「校验与发布」→「宿主机接入与维护」** 中切到 **「本机进程（无 Docker）」**，即可看到可直接复制的启动命令。

#### 3. 准备独立数据库与运行副本

假设你使用本机 PostgreSQL 17（或已运行 `postgres:17-alpine` Docker 容器，如 `aihot-dev-db`）：

```bash
# 示例：在已有的 PostgreSQL 17 容器中为 ai 场景创建独立空库
docker exec aihot-dev-db psql -U aihot -d postgres -c "CREATE DATABASE aihot_ai OWNER aihot;"

# 一键初始化本机场景运行副本（基于 git worktree，不修改原 AIHOT 仓库，并独立安装依赖）
npm run init:local -- --scene ai --ref dev --port 3001
```

按需检查 `/Users/huhua/study/ai/aihot-scenes/ai/.env`，确保 `DATABASE_URL` 指向刚创建的 `aihot_ai` 数据库。

#### 4. 启动本机 Sidecar（自动构建、迁移、同步信源并拉起站点）

```bash
RUNTIME_MODE=local \
SCENE_ID=ai \
CONTROL_PLANE_URL=http://127.0.0.1:4100 \
SIDECAR_TOKEN=<从工作台第6步复制的Token> \
SCENE_DIR=/Users/huhua/study/ai/aihot-scenes/ai \
ENGINE_DIR=/Users/huhua/study/ai/aihot-scenes/ai/engine \
API_PORT=3001 \
DATABASE_URL=postgres://aihot:aihot@127.0.0.1:5432/aihot_ai \
PG_CONTAINER=aihot-dev-db \
RUN_WORKER=false \
POLL_INTERVAL_MS=15000 \
npm run sidecar
```

> 说明：
> - 本机已安装 `psql` 时可省略 `PG_CONTAINER`；未装本机 `psql` 但 PG 跑在 Docker 中时，传入 `PG_CONTAINER=<容器名>` 即可自动通过 `docker exec` 执行 L1 信源同步。
> - `RUN_WORKER=false` 默认关闭后台抓取与大模型调用，确认需要抓取总结时改为 `RUN_WORKER=true`。

启动完成后：
- 刷新 `http://127.0.0.1:4100`，**「场景」** 和 **「运维」** 页会显示该场景绿色 **「运行中」**。
- 访问 **`http://127.0.0.1:3001`** 即可打开由 Studio 驱动的 AIHOT 站点。
- 同理再执行一次 `npm run init:local -- --scene nba --ref dev --port 3002` 并指向独立库 `aihot_nba`，即可用**同一份引擎底座**同时运行 `ai`（`3001`）与 `nba`（`3002`）双场景！

---

### 路线 B：Docker + Caddy 生产多场景部署

生产环境推荐使用 **单一 `aihot-base` 基础镜像 + 共享 PostgreSQL 17（按场景分库）+ Caddy 2 动态域名路由**。完整步骤、Compose 模板与分库脚本见 [deploy/README.md](deploy/README.md)。

```bash
# 在纯净 AIHOT 仓库根目录构建一次通用基础镜像，所有场景复用
docker build -f /path/to/AIHOT-Studio/deploy/base-image/Dockerfile.base -t aihot-base:1.0.0 .
```

---

### 常用命令速查

| 命令 | 说明 |
|---|---|
| `npm run start` | 构建前端并启动控制面服务（默认 `http://127.0.0.1:4100`） |
| `npm run dev:api` / `npm run dev:web` | 开发态分别启动后端 API 与 Vite 前端 |
| `npm run init:local -- --scene <id> --ref <ref> --port <port>` | 初始化无 Docker 本机场景运行副本（基于 `git worktree`） |
| `npm run sidecar` | 启动 Sidecar（支持 `RUNTIME_MODE=local` / `docker`） |
| `npm run studio -- extract ...` | CLI：从 AIHOT 仓库无损提取 `Scene Bundle` |
| `npm run studio -- validate --bundle <dir>` | CLI：执行场景包完整校验 |
| `npm run studio -- compile --bundle <dir> --out <dir>` | CLI：确定性编译生成 `site/` 与 `industry/` |
| `npm run typecheck` | 全仓库 TypeScript 类型检查（含前端） |
| `npm test` | 运行全量自动化测试套件 |

---

## 工程结构

```text
AIHOT-Studio/
├── apps/
│   ├── control-api/      # 控制面后端（Fastify、场景/版本/密钥/日志/重启/SSE）
│   ├── control-web/      # 控制面前端（React 19、6 步工作台、双模运维中心）
│   └── sidecar/          # 部署与热更新代理（Docker & 本机进程双执行器 + L1 同步）
├── packages/
│   ├── bundle-schema/    # Scene Bundle 类型定义、IO 与哈希工具
│   ├── compiler/         # JSON + Markdown -> TS/MD 确定性编译器
│   ├── extractor/        # AIHOT 分支逆向无损提取器（git archive）
│   ├── orchestrator/     # AI 场景生成、SelectBench 评测、兼容性巡检、宿主机适配器
│   ├── protocol/         # L1/L2/L3 Diff 分级算法与控制面 ↔ Sidecar 协议
│   └── validator/        # Schema、提示词引用、正则与跨文件一致性校验
├── registry/
│   └── modules/          # 公共可插拔模块注册表（module-meta.json）
├── deploy/               # Docker 基础镜像、共享 PG 17、Caddy 与场景模板
├── scripts/              # studio.ts CLI、init-local-scene.ts 本机初始化脚本
├── tests/                # 编译、校验、Diff、Sidecar、控制面端到端与本地模式测试
└── docs/                 # 深度架构、规范与协议文档
```

---

## 文档与规范

| 文档 | 内容 |
|---|---|
| [架构设计](docs/architecture.md) | 总体架构图、目录与覆盖策略、数据库设计、上游引擎升级流程 |
| [场景包与模块规范](docs/scene-bundle-spec.md) | `Scene Bundle` 目录映射、编译器规则、模块参数规范与校验规则 |
| [Sidecar 与分级热生效协议](docs/hot-reload-protocol.md) | L1/L2/L3 执行顺序、`worker` 优雅排水、原子切换与回滚协议 |
| [分阶段实施计划](docs/implementation-plan.md) | Phase 1~4 工程拆解与验收标准 |
| [Docker 多场景部署模板](deploy/README.md) | 基础镜像构建、共享 PG 17、Caddy 路由与分库脚本指引 |

---

## 已完成里程碑

- [x] **Phase 1 — 编译器与提取原型**：`Scene Bundle` Schema、确定性编译器、分支无损提取、`studio` CLI
- [x] **Phase 2 — Sidecar 与分级生效**：L1 信源热同步（支持本机 `psql` 与 `PG_CONTAINER`）、L2 轻量切换、L3 增量构建、原子切换与回滚缓存
- [x] **Phase 3 — 控制面与精致工作台**：场景管理、6 步流程化配置台、公共模块库、AES-256-GCM 密钥托管、SSE 实时推送
- [x] **Phase 4 — 生态与双模运维**：AI 辅助生成草稿、门槛样本校准、兼容性干跑巡检、**本机无 Docker 与 Docker/SSH 双模运维中心**（含在线日志与一键优雅重启）

---

## 与上游仓库的关系 & 致谢

- **上游引擎**：[KKKKhazix/AIHOT](https://github.com/KKKKhazix/AIHOT) — 感谢 AIHOT 开源社区提供优秀的内容采集、归聚与出版引擎。
- **解耦声明**：本仓库不包含任何上游业务源码与生产密钥，可独立部署、独立升级。

欢迎通过 Issue 或 Pull Request 交流场景模板、公共模块与多宿主机编排最佳实践！
