<div align="center">

<img src="docs/assets/hero-banner.svg" alt="AIHOT Studio — 面向 AIHOT 的自动化全场景编排与插件控制面" width="100%" />

<br />

[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A524-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![Fastify](https://img.shields.io/badge/Fastify-5-000000?style=flat-square&logo=fastify&logoColor=white)](https://fastify.dev/)
[![Zero Intrusion](https://img.shields.io/badge/AIHOT-Zero%20Intrusion-0f5c66?style=flat-square)](https://github.com/KKKKhazix/AIHOT)
[![Dual Runtime](https://img.shields.io/badge/Runtime-Local%20%26%20Docker-c84b31?style=flat-square)](#快速上手)

**[架构总览](#架构总览) · [设计原则](#设计原则) · [核心功能与实拍](#核心功能) · [快速上手](#快速上手) · [文档索引](#文档与致谢)**

</div>

---

> [!NOTE]
> **给 [KKKKhazix/AIHOT](https://github.com/KKKKhazix/AIHOT) 用户的核心价值**：
> 不用再为每个新行业拉分支、改几十个配置源码、手动重构建部署。**AIHOT Studio** 用一套零改动引擎底座，通过可视化控制面自动化编排并运行 N 个完全隔离的行业热点站。

| 维度 | 传统多分支维护 | **AIHOT Studio** |
|---|---|---|
| **新增行业场景** | 拉分支 → 改源码 → 手动部署 | 分支提取 / AI 生成 / 模板 / 克隆，分钟级建站 |
| **修改信源** | 改文件 → 跑脚本或重启 | **L1** 零重启热同步（保留历史归属） |
| **调整提示词 / 门槛** | 改源码 → 重建镜像 → 停机 | **L2** 轻量切换（免前端构建，优雅排水） |
| **品牌 / 模块变更** | 手动维护多套编译产物 | **L3** 增量构建 + 不可变快照 + 一键回滚 |
| **上游发版升级** | 逐分支痛苦解冲突 | 零侵入上游，发版前一键干跑兼容性巡检 |
| **本地调试体验** | 强依赖 Docker 全家桶 | **本机进程（无 Docker）** & **Docker / SSH** 双模一线支持 |

---

## 架构总览

<div align="center">
  <img src="docs/assets/architecture.svg" alt="AIHOT Studio 四层架构总览图" width="100%" />
</div>

<br />

每次点击「发布」，系统自动对比前后快照并按**最小扰动原则**分级执行：

| 级别 | 触发变更范围 | Sidecar 执行动作 | 扰动程度 |
| :---: |---|---|---|
| **`L1`** | 仅信源列表 (`sources.json`) | 差异同步进场景 PostgreSQL（新增/更新/暂停） | **0 重启 · 0 构建** |
| **`L2`** | 提示词、精选门槛、词典、模型预设 | 切换产物 → 重启 API → 优雅排水重启 Worker | **免构建 · 秒级生效** |
| **`L3`** | 站名/域名/品牌、页面、启用模块、引擎版本 | 增量构建前端 → 执行迁移 → 原子切换重启 | **先校验后切换** |

---

## 设计原则

| 原则 | 一句话说明 |
| :--- | :--- |
| **零侵入上游** | 不改 AIHOT 核心代码，编译器输出标准 `site/` 与 `industry/`，上游发版可平滑升级。 |
| **场景彻底隔离** | 每个场景独享数据库、端口/域名、API 与 Worker 进程，单站故障绝不扩散。 |
| **声明式可复现** | 全部配置收敛为标准 `Scene Bundle`（JSON + Markdown），支持校验、导出与回滚。 |
| **最小化扰动** | 自动 Diff 精准选择 `L1 / L2 / L3`，先过校验再切流，杜绝无谓停机。 |

---

## 核心功能

### 1. 多场景统一纳管与四种建站方式

支持 **分支提取**（只读 `git archive`，绝不污染原仓库）、**AI 智能生成**（无密钥自动降级本地骨架）、**默认模板** 与 **场景克隆**。卡片顶部光条随运行状态着色，模块标签自动映射中文名，发布状态一目了然。

<div align="center">
  <img src="docs/screenshots/scenes.png" alt="AIHOT Studio 场景总览实拍图（场边 NBA 与 MyHOT AI 双在线）" width="100%" />
  <br />
  <sub><em>实拍：同一套引擎底座同时驱动「场边（NBA · v1）」与「MyHOT（AI · v2）」两个独立在线场景</em></sub>
</div>

---

### 2. 6 步流程化配置工作台

摒弃平铺菜单与大段提示横幅，串联 **`① 站点品牌 → ② 信源配置 → ③ 提示词 → ④ 分类与精选 → ⑤ 模块与密钥 → ⑥ 校验与发布`**：

- 节点实时状态图标（绿勾已完成 / 红叹号有错 / 琥珀待完善 / `选配` 可跳过），进入自动定位到首个待处理步骤。
- 所有规则说明收纳进标题旁的 **`ⓘ`** 气泡图标；默认就绪的进阶字段、门槛校准、深层词典、AES-256-GCM 密钥与接入配置统一折叠在节点底部，按需展开。
- 内置提示词 `{{> 引用}}` 一键跳转、缺失/循环引用拦截、变更预览、不可变快照历史与一键回滚。

<div align="center">
  <img src="docs/screenshots/workspace.png" alt="AIHOT Studio 6 步流程化配置工作台实拍图" width="100%" />
  <br />
  <sub><em>实拍：顶部横向 6 步流程管线实时展示必配进度（3/3）、校验状态与线上版本，底部集中收纳免配项</em></sub>
</div>

---

### 3. 双模运维中心（本机进程 & Docker 容器）

将 **「运行场景」** 置顶为运维核心，统一纳管 **本机进程（无 Docker）** 与 **Docker / SSH** 节点：

- 顶部一键筛选 **`全部 / 本机进程 / Docker 容器`**，差异化展示可点击站点地址、Worker 状态、运行目录与最近心跳。
- 单场景直接支持 **打开站点 / 查看日志 / 一键优雅重启（SSE 推送）/ 进入配置**，下方提供弹窗式宿主机管理与发版前 **引擎兼容性干跑巡检**。

<div align="center">
  <img src="docs/screenshots/ops.png" alt="AIHOT Studio 双模运维中心实拍图" width="100%" />
  <br />
  <img src="docs/screenshots/ops-logs.png" alt="AIHOT Studio 在线运行日志弹窗实拍图" width="100%" />
  <br />
  <sub><em>实拍：上方为双模运行场景与宿主机总览，下方为弹窗在线查看 API / Worker 日志与部署事件流水</em></sub>
</div>

---

### 4. 一套引擎底座，实时驱动多行业热点站

下方两张截图均来自**同一份未修改的 AIHOT 引擎代码**，通过 AIHOT Studio 下发不同场景包独立运行，数据库、信源、分类、品牌与扩展模块完全隔离：

<table>
  <tr>
    <th width="50%">MyHOT（AI 行业 · <code>:3001</code> · <code>aihot_ai</code> · 18 信源）</th>
    <th width="50%">场边（NBA 热点 · <code>:3002</code> · <code>aihot_nba</code> · 11 信源）</th>
  </tr>
  <tr>
    <td><img src="docs/screenshots/site-ai.png" alt="MyHOT AI 站点实拍效果（含已抓取真实热点与模型榜单、重置监控模块）" width="100%" /></td>
    <td><img src="docs/screenshots/site-nba.png" alt="场边 NBA 站点实拍效果（独立分类：赛事/交易/伤病/联盟/热议/吃瓜）" width="100%" /></td>
  </tr>
  <tr>
    <td align="center"><sub>挂载「模型榜单」「重置监控」模块，Worker 已实时抓取并精选 6 条动态</sub></td>
    <td align="center"><sub>独立 NBA 分类与品牌皮肤，按需关闭 Worker（零额外大模型消耗）</sub></td>
  </tr>
</table>

---

## 快速上手

> [!IMPORTANT]
> **前置要求**：`Node.js >= 24.0.0`（AIHOT 引擎同样要求 Node 24；使用 nvm 可先执行 `nvm use 24`）、`Git`、一份本地 [AIHOT](https://github.com/KKKKhazix/AIHOT) 仓库，以及可用的 **PostgreSQL 17**（本机安装或 Docker 容器均可）。

### 极速体验：无 Docker 本机全链路（3 步跑通）

**① 启动 AIHOT Studio 控制面**

```bash
git clone https://github.com/huhua1990/AIHOT-Studio.git
cd AIHOT-Studio
npm install
npm run start
```

打开浏览器访问 **`http://127.0.0.1:4100`** → 点击 **「+ 新建场景」→「分支提取」** 导入本地 AIHOT 仓库并点击 **「发布版本」**。

**② 创建独立空库并初始化本机运行副本**

```bash
# 示例：使用本机 Docker 中的 PostgreSQL 17 容器为场景建库
docker exec aihot-dev-db psql -U aihot -d postgres -c "CREATE DATABASE aihot_ai OWNER aihot;"

# 基于 git worktree 检出独立副本并安装依赖（完全不修改原 AIHOT 仓库）
npm run init:local -- --scene ai --ref dev --port 3001
```

**③ 复制工作台第 6 步的「本机进程（无 Docker）」启动命令运行 Sidecar**

```bash
RUNTIME_MODE=local \
SCENE_ID=ai \
CONTROL_PLANE_URL=http://127.0.0.1:4100 \
SIDECAR_TOKEN=<从工作台第6步复制> \
SCENE_DIR=/path/to/aihot-scenes/ai \
ENGINE_DIR=/path/to/aihot-scenes/ai/engine \
API_PORT=3001 \
DATABASE_URL=postgres://aihot:aihot@127.0.0.1:5432/aihot_ai \
PG_CONTAINER=aihot-dev-db \
RUN_WORKER=false \
POLL_INTERVAL_MS=15000 \
npm run sidecar
```

> [!TIP]
> - **想体验多场景？** 再执行一次 `npm run init:local -- --scene nba --ref dev --port 3002` 并指向独立库 `aihot_nba`，即可同时运行 `3001` 与 `3002` 两个独立行业站。
> - **想开启后台抓取与总结？** 将 `RUN_WORKER=false` 改为 `RUN_WORKER=true` 即可。
> - **本机已安装 `psql`？** 可直接省略 `PG_CONTAINER` 参数。

<details>
<summary><strong>🐳 生产环境：Docker + Caddy 多场景部署</strong></summary>

<br />

生产环境推荐 **单一 `aihot-base` 镜像 + 共享 PostgreSQL 17（分库） + Caddy 2 动态域名路由**。完整模板与分库脚本见 [deploy/README.md](deploy/README.md)。

```bash
# 在纯净 AIHOT 仓库根目录构建一次通用基础镜像，所有场景复用
docker build -f /path/to/AIHOT-Studio/deploy/base-image/Dockerfile.base -t aihot-base:1.0.0 .
```

</details>

<details>
<summary><strong>⌨️ 常用命令与 CLI 速查</strong></summary>

<br />

| 命令 | 说明 |
|---|---|
| `npm run start` | 构建前端并启动控制面（默认 `http://127.0.0.1:4100`） |
| `npm run dev:api` / `npm run dev:web` | 开发态分别启动后端 API 与 Vite 前端 |
| `npm run init:local -- --scene <id> --ref <ref> --port <port>` | 初始化无 Docker 本机运行副本 |
| `npm run sidecar` | 启动 Sidecar（支持 `RUNTIME_MODE=local` / `docker`） |
| `npm run studio -- extract ...` | CLI：从 AIHOT 仓库无损提取 `Scene Bundle` |
| `npm run studio -- validate --bundle <dir>` | CLI：校验场景包 Schema 与引用完整性 |
| `npm run studio -- compile --bundle <dir> --out <dir>` | CLI：确定性编译生成 `site/` 与 `industry/` |
| `npm run typecheck` | 全仓库 TypeScript 类型检查 |
| `npm test` | 运行全量自动化测试套件 |

</details>

<details>
<summary><strong>📁 工程目录结构</strong></summary>

<br />

```text
AIHOT-Studio/
├── apps/
│   ├── control-api/      # Fastify 控制面后端（场景/版本/密钥/日志/重启/SSE）
│   ├── control-web/      # React 19 前端（场景/6步工作台/模块/双模运维中心）
│   └── sidecar/          # 双模代理（本机进程 & Docker 执行器 + L1 信源同步）
├── packages/
│   ├── bundle-schema/    # Scene Bundle 类型定义、IO 与确定性哈希
│   ├── compiler/         # JSON + Markdown -> TS/MD 确定性编译器
│   ├── extractor/        # AIHOT 分支逆向无损提取器（git archive）
│   ├── orchestrator/     # AI 场景生成、SelectBench 评测、兼容性巡检、宿主机适配
│   ├── protocol/         # L1/L2/L3 Diff 分级算法与通信协议
│   └── validator/        # Schema、提示词引用、正则与跨文件一致性校验
├── registry/modules/     # 可插拔公共模块注册表（module-meta.json）
├── deploy/               # Docker 基础镜像、共享 PG 17、Caddy 与场景模板
├── scripts/              # studio.ts CLI、init-local-scene.ts 初始化脚本
├── tests/                # 编译、校验、Diff、Sidecar、本地模式与 E2E 测试
└── docs/                 # 架构、规范、协议文档及矢量图/实拍截图资产
```

</details>

---

## 文档与致谢

| 文档 | 说明 |
|---|---|
| [架构设计](docs/architecture.md) | 总体架构、覆盖挂载策略、数据库设计与上游升级流程 |
| [场景包与模块规范](docs/scene-bundle-spec.md) | `Scene Bundle` 目录映射、编译器规则与校验明细 |
| [Sidecar 与分级热生效协议](docs/hot-reload-protocol.md) | L1/L2/L3 执行顺序、`worker` 优雅排水、原子切换与回滚 |
| [分阶段实施计划](docs/implementation-plan.md) | Phase 1~4 任务拆解与交付验收 |
| [Docker 多场景部署模板](deploy/README.md) | 基础镜像构建、共享 PG 17 与 Caddy 路由配置 |

### 里程碑

- [x] **Phase 1**：`Scene Bundle` Schema、确定性编译器、分支无损提取、`studio` CLI
- [x] **Phase 2**：Sidecar 分级生效（L1 热同步 / L2 优雅排水 / L3 增量构建）、原子切换与回滚缓存
- [x] **Phase 3**：控制面平台、6 步流程化工作台、公共模块库、AES-256-GCM 密钥托管、SSE 推送
- [x] **Phase 4**：AI 场景生成、门槛样本校准、兼容性干跑巡检、本机无 Docker 与 Docker/SSH 双模运维中心

---

<div align="center">

感谢上游开源项目 **[KKKKhazix/AIHOT](https://github.com/KKKKhazix/AIHOT)** 奠定优秀的内容采集、归聚与出版底座。

本仓库与上游完全解耦，不包含任何上游业务源码与生产密钥。欢迎通过 Issue / PR 分享你的行业场景模板与公共模块！

</div>
