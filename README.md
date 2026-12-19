<div align="center">

<img src="docs/assets/hero-banner.svg" alt="AIHOT Studio — 面向 AIHOT 的自动化全场景编排与运营控制面" width="100%" />

<br />

[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A524-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![Fastify](https://img.shields.io/badge/Fastify-5-000000?style=flat-square&logo=fastify&logoColor=white)](https://fastify.dev/)
[![Zero Intrusion](https://img.shields.io/badge/AIHOT-Zero%20Intrusion-0f5c66?style=flat-square)](https://github.com/KKKKhazix/AIHOT)
[![Zero CLI](https://img.shields.io/badge/Start%20Flow-Zero--CLI%20One--Click-177245?style=flat-square)](#快速上手)

**[架构总览](#架构总览) · [设计原则](#设计原则) · [核心功能与实拍](#核心功能) · [快速上手](#快速上手) · [文档与致谢](#文档与致谢)**

</div>

---

> [!NOTE]
> **给 [KKKKhazix/AIHOT](https://github.com/KKKKhazix/AIHOT) 用户的核心价值**：
> 不用再为每个新行业拉分支、改几十个配置源码、手动敲命令起停部署。**AIHOT Studio** 用一套零改动引擎底座，让你在浏览器里 **选蓝图 → 点启动 → 看驾驶舱**，全自动运行并运营 N 个完全隔离的行业热点站。

| 维度 | 传统多分支维护 | **AIHOT Studio v2** |
|---|---|---|
| **新增行业场景** | 拉分支 → 改源码 → 手动部署 | **5 套行业蓝图** / 导入分享包 / 分支提取 / AI 生成，30 秒建站 |
| **起停与 Worker 控制** | 手敲多条终端/Docker 命令 | **零命令行一键起停**（自动建库、检出副本、分配端口、滑动开关 Worker） |
| **修改信源 / 提示词** | 盲改文件 → 重建 → 碰运气 | **信源健康体检** + **提示词在线试跑** + **L1 / L2 / L3 分级热生效** |
| **多站运营监控** | 分别连库、翻日志、估成本 | **统一驾驶舱**：24h 抓取量、精选通过率、模型调用/费用、在线日志弹窗 |
| **上游发版升级** | 逐分支痛苦解冲突 | 零侵入上游，发版前一键干跑兼容性巡检 |

---

## 架构总览

<div align="center">
  <img src="docs/assets/architecture.svg" alt="AIHOT Studio v2 架构总览图" width="100%" />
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
| **零侵入上游** | 不改 AIHOT 核心代码，编译器自动补齐默认品牌件并输出标准 `site/` 与 `industry/`。 |
| **场景彻底隔离** | 每个场景独享独立库、端口/域名、API 与 Worker 进程，单站故障绝不扩散。 |
| **声明式可复现** | 全部配置收敛为 `Scene Bundle`（JSON + Markdown），支持一键导出分享与回滚。 |
| **最小化扰动** | 自动 Diff 精准选择 `L1 / L2 / L3`，先过校验与体检再切流，告别盲改与停机。 |

---

## 核心功能

### 1. 场景工坊：5 套内置行业蓝图 & 分享包导入导出

支持 **行业蓝图**（`智讯日报` / `律界热点` / `财研早报` / `开源雷达` / `芯闻前沿`）、**分支提取**（只读 `git archive`）、**AI 智能生成**、**导入分享包** 与 **克隆**。未运行的场景卡片直接提供 **「启动」** 快捷按钮（首次自动发布 `v1` 并拉起），运行中一键 **「打开站点」**。

<div align="center">
  <img src="docs/screenshots/scenes.png" alt="AIHOT Studio 场景工坊实拍图（场边、芯闻前沿、AI行业动态三站全部在线）" width="100%" />
  <br />
  <img src="docs/screenshots/blueprints.png" alt="AIHOT Studio 新建场景行业蓝图选择器实拍图" width="100%" />
  <br />
  <sub><em>实拍：上方为三站同时在线的「场景工坊」与底部蓝图快捷栏，下方为「新建场景 · 行业蓝图」卡片选择器</em></sub>
</div>

---

### 2. 6 步流程化工作台：信源健康体检 & 提示词在线试跑

串联 **`① 站点品牌 → ② 信源配置 → ③ 提示词 → ④ 分类与精选 → ⑤ 模块与密钥 → ⑥ 校验与发布`**：

- 节点实时状态图标（绿勾已完成 / 红叹号有错 / 琥珀待完善 / `选配` 可跳过），所有长说明收进标题旁 **`ⓘ`** 气泡，免配项统一折叠在节点底部。
- **信源健康体检**：并发探测 RSS / Atom / 网页 / JSON 信源连通性、耗时、条目数与最新标题，支持「仅看异常」筛选。
- **提示词在线试跑**：直接用编辑器内未保存草稿展开 `{{> 引用}}`、估算 Token 并调用大模型（或本地模拟评分），先看效果再发布。

<div align="center">
  <img src="docs/screenshots/workspace.png" alt="AIHOT Studio 6 步流程化配置工作台实拍图" width="100%" />
  <br />
  <img src="docs/screenshots/prompt-test.png" alt="AIHOT Studio 提示词在线试跑弹窗实拍图" width="100%" />
  <br />
  <sub><em>实拍：上方为 6 步流程化工作台（必配 3/3 · 校验通过），下方为「提示词在线试跑」结果预览</em></sub>
</div>

---

### 3. 驾驶舱：零命令行一键起停、Worker 开关与实时 KPI

统一纳管 **本机进程（无 Docker）** 与 **Docker / SSH** 双模节点，把运营数据与运维动作汇聚在一页：

- **4 格实时 KPI**：跨场景聚合 `24h 抓取量`、`24h 精选通过率`、`24h 模型调用与费用`、`在线场景与信源健康`。
- **零命令行控制**：行内自带 **`Worker` 滑动开关**（点击即切），规整双排按钮提供 **打开站点 / 停止（或启动） / 重启 / 日志 / 配置**。
- 下方收敛弹窗式 **宿主机管理**（配一次本机仓库与 PG 连接即可全自动建库与检出）与发版前 **引擎兼容性干跑巡检**。

<div align="center">
  <img src="docs/screenshots/ops.png" alt="AIHOT Studio 驾驶舱实拍图（4 格 KPI、双排操作按钮、Worker 滑动开关）" width="100%" />
  <br />
  <img src="docs/screenshots/ops-logs.png" alt="AIHOT Studio 在线运行日志弹窗实拍图" width="100%" />
  <br />
  <sub><em>实拍：上方为「驾驶舱」实时聚合 3 个场景（333 篇抓取 · 1049 次调用），下方为在线日志弹窗</em></sub>
</div>

---

### 4. 一套引擎底座，实时驱动 3 个行业热点站

以下 3 个完全不同行业的站点均由**同一份未修改的 AIHOT 引擎代码**驱动，独立数据库、独立信源、独立分类与模块，全部在 AIHOT Studio 中一键拉起并在线抓取精选：

<table>
  <tr>
    <th width="33.3%">AI行业动态（<code>:3001</code> · 18 信源）</th>
    <th width="33.3%">场边 NBA（<code>:3002</code> · 11 信源）</th>
    <th width="33.3%">芯闻前沿（<code>:3003</code> · 蓝图直启）</th>
  </tr>
  <tr>
    <td><img src="docs/screenshots/site-ai.png" alt="AI行业动态站点实拍图" width="100%" /></td>
    <td><img src="docs/screenshots/site-nba.png" alt="场边 NBA 站点实拍图（已实时抓到多条 NBA 热点与精选）" width="100%" /></td>
    <td><img src="docs/screenshots/site-chips.png" alt="芯闻前沿 半导体与硬件站点实拍图（由内置蓝图一键创建并启动）" width="100%" /></td>
  </tr>
  <tr>
    <td align="center"><sub>挂载「模型榜单」「重置监控」，24h 精选 30 条</sub></td>
    <td align="center"><sub>独立 NBA 分类与皮肤，24h 精选 17 条</sub></td>
    <td align="center"><sub>内置蓝图 30 秒建站直启，独立芯片/具身栏目</sub></td>
  </tr>
</table>

---

## 快速上手

> [!IMPORTANT]
> **前置要求**：`Node.js >= 24.0.0`（AIHOT 引擎要求 Node 24；使用 nvm 可先执行 `nvm use 24`）、`Git`、一份本地 [AIHOT](https://github.com/KKKKhazix/AIHOT) 仓库，以及运行中的 **PostgreSQL 17**（本机安装或 Docker 容器均可）。

### 零命令行 3 步起站（推荐）

**① 启动 AIHOT Studio 控制面**

```bash
git clone https://github.com/huhua1990/AIHOT-Studio.git
cd AIHOT-Studio
npm install
npm run start
```

浏览器打开 **`http://127.0.0.1:4100`**。

**② 在「驾驶舱 → 宿主机管理」配置一次本机环境**

点击默认节点 **`本机开发环境`** 右侧的 **「编辑」**，将运行方式设为 **`本机进程（无 Docker）`** 并填写：
- **AIHOT 引擎仓库路径**：如 `/Users/huhua/study/ai/AIHOT`
- **默认引擎分支**：如 `dev`
- **起始端口**：如 `3001`（多场景自动递增分配）
- **PostgreSQL 管理连接**：如 `postgres://aihot:aihot@127.0.0.1:5432`
- **PG 容器名（选填）**：若本机未装 `psql` 且 PG 跑在 Docker 容器中，填入容器名（如 `aihot-dev-db`）

**③ 在「场景工坊」选蓝图创建并点「启动」**

1. 点击右上角 **「+ 新建场景」**（可选 **5 套行业蓝图 / 分支提取 / 智能生成 / 导入分享包 / 克隆**）。
2. 在场景卡片上直接点击 **「启动」** —— 控制面会自动完成 **发布 `v1` → 创建独立数据库 → `git worktree` 检出独立运行副本 → 分配端口 → 拉起 Sidecar & 站点**！
3. 切到 **「驾驶舱」** 即可实时查看 24h 抓取/精选/调用数据、查看日志，并通过滑动开关随时开启或关闭后台 **Worker**。

> [!TIP]
> 精简蓝图、默认模板或 AI 生成的场景包无需手动补全 35 份提示词或品牌文件 —— 编译器会自动兜底生成 `Logo.tsx` / 报头 SVG，Sidecar 启动时也会从引擎底座仅补齐缺失文件，绝不覆盖你在 Studio 中的任何定制。

<details>
<summary><strong>🛠️ 进阶：手动命令行启动 Sidecar</strong></summary>

<br />

如需在独立主机或指定进程中手动托管 Sidecar，可使用内置初始化脚本并在第 6 步 **「宿主机接入与维护」** 中复制启动命令：

```bash
# 初始化本机场景运行副本（基于 git worktree，不修改原 AIHOT 仓库）
npm run init:local -- --scene ai --ref dev --port 3001

# 启动本机 Sidecar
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
npm run sidecar
```

</details>

<details>
<summary><strong>🐳 生产环境：Docker + Caddy 多场景部署</strong></summary>

<br />

生产环境推荐 **单一 `aihot-base` 镜像 + 共享 PostgreSQL 17（分库） + Caddy 2 动态域名路由**。完整模板与分库脚本见 [deploy/README.md](deploy/README.md)。

```bash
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
| `npm run studio -- extract / validate / compile` | CLI：无损提取、校验、确定性编译场景包 |
| `npm run typecheck` | 全仓库 TypeScript 类型检查 |
| `npm test` | 运行全量 36 项自动化测试 |

</details>

<details>
<summary><strong>📁 工程目录结构</strong></summary>

<br />

```text
AIHOT-Studio/
├── apps/
│   ├── control-api/      # Fastify 控制面（编排/蓝图/体检/试跑/驾驶舱/日志/SSE）
│   ├── control-web/      # React 19 前端（场景工坊/6步工作台/插件库/驾驶舱）
│   └── sidecar/          # 双模代理（本机进程 & Docker 执行器 + L1 同步）
├── packages/
│   ├── bundle-schema/    # Scene Bundle 类型定义、IO 与确定性哈希
│   ├── compiler/         # 确定性编译器（含默认 Logo/报头兜底生成）
│   ├── extractor/        # AIHOT 分支逆向无损提取器（git archive）
│   ├── orchestrator/     # AI 场景生成、SelectBench 评测、兼容性巡检、宿主机适配
│   ├── protocol/         # L1/L2/L3 Diff 分级算法与控制面 ↔ Sidecar 协议
│   └── validator/        # Schema、提示词引用、正则与跨文件一致性校验
├── registry/modules/     # 可插拔公共插件注册表（module-meta.json）
├── deploy/               # Docker 基础镜像、共享 PG 17、Caddy 与场景模板
├── scripts/              # studio.ts CLI、init-local-scene.ts 初始化脚本
├── tests/                # 36 项单元与端到端测试套件
└── docs/                 # 架构、规范、协议文档及 SVG/实拍截图资产
```

</details>

---

## 文档与致谢

| 文档 | 说明 |
|---|---|
| [架构设计](docs/architecture.md) | 总体架构、覆盖挂载策略、数据库设计与上游升级流程 |
| [场景包与模块规范](docs/scene-bundle-spec.md) | `Scene Bundle` 目录映射、编译器规则与校验明细 |
| [Sidecar 与分级热生效协议](docs/hot-reload-protocol.md) | L1/L2/L3 执行顺序、`worker` 优雅排水、原子切换与回滚 |
| [分阶段实施计划](docs/implementation-plan.md) | Phase 1~4 基础工程拆解与验收标准 |
| [Docker 多场景部署模板](deploy/README.md) | 基础镜像构建、共享 PG 17 与 Caddy 路由配置 |

### 里程碑

- [x] **Phase 1**：`Scene Bundle` Schema、确定性编译器、分支无损提取、`studio` CLI
- [x] **Phase 2**：Sidecar 分级生效（L1 热同步 / L2 优雅排水 / L3 增量构建）、原子切换与回滚缓存
- [x] **Phase 3**：控制面平台、6 步流程化工作台、插件库、AES-256-GCM 密钥托管、SSE 推送
- [x] **Phase 4**：AI 场景生成、门槛样本校准、兼容性干跑巡检、本机无 Docker 与 Docker/SSH 双模适配器
- [x] **Phase 5**：**零命令行一键起停与 Worker 开关** · **5 套行业蓝图与分享包导入** · **信源健康体检与提示词在线试跑** · **多场景运营驾驶舱**

---

<div align="center">

感谢上游开源项目 **[KKKKhazix/AIHOT](https://github.com/KKKKhazix/AIHOT)** 奠定优秀的内容采集、归聚与出版底座。

本仓库与上游完全解耦，不包含任何上游业务源码与生产密钥。欢迎通过 Issue / PR 分享你的行业蓝图与公共插件！

</div>
