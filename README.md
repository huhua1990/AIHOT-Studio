<div align="center">

<img src="docs/assets/hero-banner.svg" alt="AIHOT Studio — 面向 AIHOT 的自动化全场景编排与运营控制面" width="100%" />

<br />

[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A524-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![Fastify](https://img.shields.io/badge/Fastify-5-000000?style=flat-square&logo=fastify&logoColor=white)](https://fastify.dev/)
[![Zero Intrusion](https://img.shields.io/badge/AIHOT-Zero%20Intrusion-0f5c66?style=flat-square)](https://github.com/KKKKhazix/AIHOT)
[![Catalog](https://img.shields.io/badge/Catalog-14%20Blueprints%20%C2%B7%209%20Plugins-c84b31?style=flat-square)](#5-开放插件生态--行业蓝图市场)
[![Multi-Tenant](https://img.shields.io/badge/Multi--Tenant-21%20Scenes%20%C2%B7%20395%20MB%20RSS-0f766e?style=flat-square)](#v4-原生多租户引擎与-21-场景实测对比)
[![Zero CLI](https://img.shields.io/badge/Start%20Flow-Zero--CLI%20One--Click-177245?style=flat-square)](#快速上手)

**[架构总览](#架构总览) · [v4 多租户引擎](#v4-原生多租户引擎与-21-场景实测对比) · [设计原则](#设计原则) · [核心功能与实拍](#核心功能) · [快速上手](#快速上手) · [文档与致谢](#文档与致谢)**

</div>

---

> [!NOTE]
> **给 [KKKKhazix/AIHOT](https://github.com/KKKKhazix/AIHOT) 用户的核心价值**：
> 不用再为每个新行业拉分支、改几十个配置源码、手动敲命令起停部署、手写推群脚本。**AIHOT Studio v4** 带来**原生多租户引擎**与零改动控制面，让你在浏览器里 **选蓝图 → 点启动 → 配推群 → 看驾驶舱**，用极低内存密度全自动运行并智能运营 N 个完全隔离的垂直行业热点站。

| 维度 | 传统多分支维护 | **AIHOT Studio v4** |
|---|---|---|
| **新增行业场景** | 拉分支 → 改源码 → 手动部署 | **14 套垂直行业蓝图**（按 4 大领域筛选）/ 分享包 / 分支提取 / AI 生成，30 秒建站 |
| **多场景资源与密度** | N 套独立进程与连接池（第 6 站即易打满连接） | **原生多租户 Schema-per-Scene**：21 场景仅 **2 进程 · 24 线程 · 394.7 MB RSS · 6 PG 连接** |
| **起停与 Worker 控制** | 手敲多条终端/Docker 命令 | **零命令行一键起停**（自动建库/Schema、检出副本、分配端口、滑动开关 Worker） |
| **调优与信源维护** | 盲改提示词 → 手动找源 → 死链堆积 | **AI 运营副驾驶**：提示词 **A/B 双栏对比** + **AI 发现信源** + **定时巡检自动静默死链** |
| **内容分发与告警** | 另写定时脚本接机器人 | **5 类全局推送通道**（飞书/钉钉/企微/Telegram/Webhook）+ 日报定时推群 + **3 类运维告警** |
| **插件与生态扩展** | 跨分支复制黏贴业务代码 | **9 个官方插件模块** + **Git URL / JSON 一键安装社区插件与蓝图** + `create:plugin` 脚手架 |
| **多站监控与升级** | 分别连库、翻日志、痛苦解冲突 | **统一驾驶舱**（24h 抓取/精选/调用/费用 + 在线日志）+ 上游发版一键兼容性巡检 |

---

## 架构总览

<div align="center">
  <img src="docs/assets/architecture.svg" alt="AIHOT Studio 架构总览图" width="100%" />
</div>

<br />

每次点击「发布」，系统自动对比前后快照并按**最小扰动原则**分级执行：

| 级别 | 触发变更范围 | Sidecar 执行动作 | 扰动程度 |
| :---: |---|---|---|
| **`L1`** | 仅信源列表 (`sources.json`) | 差异同步进场景 PostgreSQL（新增/更新/暂停） | **0 重启 · 0 构建** |
| **`L2`** | 提示词、精选门槛、词典、模型预设 | 切换产物 → 重启 API → 优雅排水重启 Worker | **免构建 · 秒级生效** |
| **`L3`** | 站名/域名/品牌、页面、启用模块、引擎版本 | 增量构建前端 → 执行迁移 → 原子切换重启 | **先校验后切换** |

---

## v4 原生多租户引擎与 21 场景实测对比

在传统「一场景一进程 + 一库」模式下，同时运行 6 个场景就会产生近 20 个 Node 进程、超过 200 条 OS 线程和 ~1.8 GB 内存开销，且 PostgreSQL 连接池极易触顶。**AIHOT Studio v4**（配套引擎 `multi-tenant` 分支）引入 **Schema-per-Scene** 原生多租户架构：

- **数据层强隔离**：共享单个 PostgreSQL 实例与统一连接池，每个场景独享独立 Schema（`scene_<id>`），并由 `public.mt_scenes` 注册表集中托管；禁用跨 Schema 预编译语句冲突（`prepare: false`），杜绝串库风险。
- **运行时单进程复用**：只需 **1 个 `mt-api` + 1 个 `mt-worker`** 两个常驻 Node 进程，通过 `AsyncLocalStorage` 绑定当前请求的场景上下文、`Host` 路由与任务队列 `__sceneId`，在 `site/`、`industry/`、提示词覆盖与缓存键层面完全隔离。
- **毫秒级热重载**：通过 `/internal/mt/scenes/:id/sync` 与 `/worker` 控制接口完成新场景接入、配置热更新（`L1/L2/L3`）与 Worker 开关，**无需重启进程或重新构建前端**。
- **三模自由共存**：驾驶舱「宿主机管理」同时支持 `本机进程`、`Docker / SSH` 与 **`多租户共享`** 三种运行模式，支持按节点平滑迁移。

以下为本机真实 PostgreSQL 17 环境下的压测对比（旧版 6 场景基线 vs v4 多租户 21 场景实测）：

| 压测指标 | 旧版多进程模式（6 场景基线） | **v4 原生多租户引擎（21 场景实测）** |
|---|---|---|
| **在线场景数** | 6（第 6 站触发 `too many clients already`） | **21**（21 Schema × 166 迁移 = **3,486 次**，10.6s 全部完成） |
| **Node 进程数** | 19 | **2**（`mt-api` + `mt-worker`） |
| **OS 线程数** | 222 | **24**（`12` + `12`） |
| **Node 内存 RSS** | 1,811.6 MB（另加 PG 671.5 MB） | **394.7 MB**（`254.3 MB` + `140.4 MB`） |
| **PG 连接数** | 打满默认上限 | **6**（`aihot-jobs=2`, `postgres.js=4`，受控上限 ≤ 24） |
| **新增第 21 场景冷接入** | 需独立建库、检出、构建与拉起进程 | **587 ms**（全量建 Schema 均耗时 **529 ms/场景**） |
| **配置热更新（v2）** | 重启对应 API / Worker | **9 ms**（0 重启 · 0 构建） |
| **并发 `Host` 隔离校验** | 进程级隔离 | **40 / 40 通过（0 串库）** |

将既有独立场景数据库（如 `aihot_ai`）无损迁移至多租户共享库 `aihot_mt` 只需一行命令：

```bash
node scripts/migrate-db-to-schema.ts \
  --scene ai \
  --source-db postgres://aihot:aihot@127.0.0.1:5432/aihot_ai \
  --target-db postgres://aihot:aihot@127.0.0.1:5432/aihot_mt \
  --pg-container aihot-dev-db \
  --force
```

详见架构设计文档：[docs/multitenant-engine-design.md](docs/multitenant-engine-design.md)。

---

## 设计原则

| 原则 | 一句话说明 |
| :--- | :--- |
| **零侵入上游** | 不改 AIHOT 核心代码，编译器自动补齐默认品牌件并输出标准 `site/` 与 `industry/`。 |
| **场景彻底隔离** | 每个场景独享独立库、端口/域名、API 与 Worker 进程，单站故障绝不扩散。 |
| **声明式可复现** | 全部配置收敛为 `Scene Bundle`（JSON + Markdown），支持蓝图复用、分享导出与回滚。 |
| **最小化扰动** | 自动 Diff 精准选择 `L1 / L2 / L3`，先过校验与体检再切流，告别盲改与停机。 |
| **安全默认加密** | 密钥、Webhook URL、Bot Token 与签名秘钥统一采用 **AES-256-GCM** 加密托管并脱敏展示。 |

---

## 核心功能

### 1. 场景工坊：30 秒创建与一键启停

支持 **行业蓝图**、**分支提取**（只读 `git archive`）、**AI 智能生成**、**导入分享包** 与 **克隆**。未运行的场景卡片直接提供 **「启动」** 快捷按钮（首次自动发布 `v1` 并拉起），运行中一键 **「打开站点」**。

<div align="center">
  <img src="docs/screenshots/scenes.png" alt="AIHOT Studio 场景工坊实拍图（场边、芯闻前沿、AI行业动态三站全部在线）" width="100%" />
  <br />
  <sub><em>实拍：三站同时在线的「场景工坊」与快捷蓝图栏</em></sub>
</div>

---

### 2. 6 步工作台 & AI 运营副驾驶

串联 **`① 站点品牌 → ② 信源配置 → ③ 提示词 → ④ 分类与精选 → ⑤ 模块与密钥 → ⑥ 校验与发布`**：

- **提示词 A/B 双栏对比评测**（v3.2）：左栏基准版本 A（只读），右栏实验版本 B（可编辑），并发实测并直观展示 **Token 变化、评分变化、入选判定是否翻转**，确认更优后一键采纳写入草稿。
- **AI 自动发现行业新信源**（v3.2）：按主题推荐高质量 RSS/Atom 订阅源（优先大模型，无 Key 时回退内置领域库），自动去重并并发体检，预选健康源一键入库。
- **自动巡检与死链治理**（v3.2）：定时检测已启用信源，连续失败达到阈值自动在草稿中静默停用；单次体检后也支持 **「静默 N 个失败源」** 快捷按钮。

<div align="center">
  <img src="docs/screenshots/workspace.png" alt="AIHOT Studio 6 步流程化配置工作台实拍图" width="100%" />
  <br />
  <img src="docs/screenshots/ab-compare.png" alt="AIHOT Studio 提示词 A/B 双栏对比评测实拍图" width="100%" />
  <br />
  <sub><em>实拍：上方为 6 步流程化工作台，下方为「提示词 A/B 双栏对比评测」弹窗（实时计算 Token 与判定差异）</em></sub>
</div>

---

### 3. 驾驶舱：零命令行一键起停、Worker 开关与实时 KPI

统一纳管 **本机进程（无 Docker）** 与 **Docker / SSH** 双模节点：

- **4 格实时 KPI**：跨场景聚合 `24h 抓取量`、`24h 精选通过率`、`24h 模型调用与费用`、`在线场景与信源健康`。
- **零命令行控制**：行内自带 **`Worker` 滑动开关**（点击即切），规整双排按钮提供 **打开站点 / 停止（或启动） / 重启 / 日志 / 配置**。
- 下方收敛弹窗式 **宿主机管理** 与上游发版前的 **引擎兼容性干跑巡检**。

<div align="center">
  <img src="docs/screenshots/ops.png" alt="AIHOT Studio 驾驶舱实拍图（4 格 KPI、双排操作按钮、Worker 滑动开关）" width="100%" />
  <br />
  <img src="docs/screenshots/ops-logs.png" alt="AIHOT Studio 在线运行日志弹窗实拍图" width="100%" />
  <br />
  <sub><em>实拍：上方为「驾驶舱」多场景实时大盘，下方为在线 API / Worker 日志弹窗</em></sub>
</div>

---

### 4. 多渠道分发与运维告警中心（v3.1）

保持顶部 3 导航简洁不变，在 **驾驶舱** 统一管理全局推送通道与运维告警规则，各场景按需勾选复用：

- **5 类自适应排版通道**：**飞书机器人**（交互式卡片 + 可选 HMAC 加签）、**钉钉机器人**（Markdown + 可选加签）、**企业微信机器人**（Markdown）、**Telegram Bot**（HTML 转义防注入）、**通用 Webhook**（结构化 JSON + `X-AIHOT-Signature-256`）。
- **日报与精选定时/手动推送**：在场景工作台「模块与密钥 → 内容自动分发」中设置推送模式（`日报与精选 / 仅精选热点 / 仅日报正文`）、条数上限与每日 `HH:mm` 定时计划；直接只读提取场景 PG 库，支持**弹窗预览真实日报内容**后再发送。
- **3 类主动运维告警**：实例心跳异常、信源连续失败数达阈值、24h 模型费用超预算；内置冷却时间防轰炸，完整保留最近 100 条发送记录。

<div align="center">
  <img src="docs/screenshots/distribution.png" alt="AIHOT Studio 分发与告警中心实拍图" width="100%" />
  <br />
  <sub><em>实拍：驾驶舱内的「分发与告警中心」（推送通道 / 运维告警 / 发送记录三段胶囊切换）</em></sub>
</div>

---

### 5. 开放插件生态 & 行业蓝图市场（v3.3）

「插件库」升级为可交互生态中心，内建 **`插件模块（9）`** 与 **`行业蓝图市场（14）`** 双视图：

- **9 个官方内置插件模块**：`新番放送日历`、`CVE 漏洞雷达`、`分发工作台`、`电车车型与销量榜`、`GitHub & Skill 飙升榜`、`模型榜单`、`NBA 赛况与榜单`、`政策与政令时间线`、`重置监控`。
- **14 套垂直与深入行业蓝图**（均配真实 `https://` RSS/Atom 信源、分类体系与定制提示词）：
  - **科技开发（6）**：`智讯日报`（AI）、`开源雷达`、`芯闻前沿`（半导体与硬件）、`漏洞哨兵`（网络安全/CVE）、`GitHub 趋势雷达`、`Agent Skill 情报站`（Skill & MCP）
  - **商业政经（5）**：`律界热点`、`财研早报`、`白宫风向标`（特朗普与美国政经）、`地缘能源眼`（国际博弈与能源矿产）、`链上合规志`（Web3 与加密监管）
  - **产业消费（1）**：`电车前线`（新能源汽车与智驾）
  - **文娱生活（2）**：`番剧情报局`（动漫与二次元）、`游界情报`（游戏产业与独立游戏）
- **社区安装与脚手架**：支持从 **Git 仓库 URL（含分支/子目录）** 或 **JSON 清单** 一键安装社区插件到隔离目录 `.data/studio/community/`，卸载前自动检测场景引用保护；支持导入社区蓝图或将任意场景 **「保存为社区蓝图」**；开发者可用 `npm run create:plugin -- <name>` 一行生成插件脚手架。

<div align="center">
  <img src="docs/screenshots/marketplace-modules.png" alt="AIHOT Studio 插件模块 9 个内置模块实拍图" width="100%" />
  <br />
  <img src="docs/screenshots/marketplace-blueprints.png" alt="AIHOT Studio 行业蓝图市场 14 套垂直蓝图实拍图" width="100%" />
  <br />
  <sub><em>实拍：上方为 9 个官方插件模块网格，下方为按 4 大领域筛选的 14 套垂直行业蓝图市场</em></sub>
</div>

---

### 6. 一套引擎底座，实时驱动 3 个行业热点站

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
    <td align="center"><sub>挂载「模型榜单」「重置监控」，实时抓取精选</sub></td>
    <td align="center"><sub>独立 NBA 分类与皮肤，独立数据库隔离</sub></td>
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

**③ 选蓝图建站并点「启动」**

1. 在 **「插件库 → 行业蓝图市场」** 挑选任意一套（14 套可选，含动漫、新能源车、特朗普政经、GitHub 热点、Agent Skill 等），点击 **「基于此蓝图建站」**。
2. 在场景卡片上直接点击 **「启动」** —— 控制面会自动完成 **发布 `v1` → 创建独立数据库 → `git worktree` 检出独立运行副本 → 分配端口 → 拉起 Sidecar & 站点**！
3. 切到 **「驾驶舱」** 开启 **Worker** 开关，按需在 **「分发与告警中心」** 添加飞书/钉钉/企微/Telegram/Webhook 通道。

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
| `npm run create:plugin -- <name> [--display-name "名称"]` | 生成标准社区插件脚手架（`module-meta.json` / 示例 / README） |
| `npm run init:local -- --scene <id> --ref <ref> --port <port>` | 初始化无 Docker 本机运行副本 |
| `node scripts/migrate-db-to-schema.ts --scene <id> --source-db <url> --target-db <url> [--pg-container <name>] [--force]` | 将独立场景 PG 库无损迁移至共享库 `scene_<id>` Schema |
| `npm run sidecar` | 启动 Sidecar（支持 `RUNTIME_MODE=local` / `docker`） |
| `npm run studio -- extract / validate / compile` | CLI：无损提取、校验、确定性编译场景包 |
| `npm run typecheck` | 全仓库 TypeScript 类型检查 |
| `npm test` | 运行全量 51 项自动化测试 |

</details>

<details>
<summary><strong>📁 工程目录结构</strong></summary>

<br />

```text
AIHOT-Studio/
├── apps/
│   ├── control-api/      # Fastify 控制面（编排/蓝图/体检/A-B评测/发现信源/分发告警/生态市场/驾驶舱/SSE）
│   ├── control-web/      # React 19 前端（场景工坊/6步工作台/插件库与蓝图市场/驾驶舱）
│   └── sidecar/          # 双模代理（本机进程 & Docker 执行器 + L1 同步）
├── packages/
│   ├── bundle-schema/    # Scene Bundle 类型定义、IO 与确定性哈希
│   ├── compiler/         # 确定性编译器（含默认 Logo/报头兜底生成）
│   ├── extractor/        # AIHOT 分支逆向无损提取器（git archive）
│   ├── orchestrator/     # AI 场景生成、SelectBench 评测、兼容性巡检、宿主机适配
│   ├── protocol/         # L1/L2/L3 Diff 分级算法与控制面 ↔ Sidecar 协议
│   └── validator/        # Schema、提示词引用、正则与跨文件一致性校验
├── registry/modules/     # 9 个官方内置插件清单（module-meta.json）
├── deploy/               # Docker 基础镜像、共享 PG 17、Caddy 与场景模板
├── scripts/              # studio.ts CLI、init-local-scene.ts、migrate-db-to-schema.ts、create-plugin.ts
├── tests/                # 51 项单元与端到端测试套件
└── docs/                 # 架构、规范、协议文档及 SVG/实拍截图资产
```

</details>

---

## 文档与致谢

| 文档 | 说明 |
|---|---|
| [架构设计](docs/architecture.md) | 总体架构、覆盖挂载策略、数据库设计与上游升级流程 |
| [多租户引擎架构设计](docs/multitenant-engine-design.md) | v4 Schema-per-Scene 原生多租户架构、上下文隔离与控制协议 |
| [场景包与模块规范](docs/scene-bundle-spec.md) | `Scene Bundle` 目录映射、编译器规则与校验明细 |
| [Sidecar 与分级热生效协议](docs/hot-reload-protocol.md) | L1/L2/L3 执行顺序、`worker` 优雅排水、原子切换与回滚 |
| [分阶段实施计划](docs/implementation-plan.md) | Phase 1~4 基础工程拆解与验收标准 |
| [Docker 多场景部署模板](deploy/README.md) | 基础镜像构建、共享 PG 17 与 Caddy 路由配置 |

### 里程碑

- [x] **Phase 1~2**：`Scene Bundle` Schema、确定性编译器、分支提取、Sidecar 分级热生效（L1/L2/L3）与回滚
- [x] **Phase 3~4**：控制面平台、6 步工作台、AES-256-GCM 密钥托管、AI 生成、兼容性干跑巡检、双模适配
- [x] **v2（Phase 5）**：零命令行一键起停与 Worker 开关 · 行业蓝图与分享包 · 信源体检与提示词试跑 · 多场景驾驶舱
- [x] **v3.1**：**多渠道分发与运维告警中心**（飞书 / 钉钉 / 企微 / Telegram / Webhook · 日报预览与定时推群 · 3 类告警防轰炸）
- [x] **v3.2**：**AI 运营副驾驶**（提示词 A/B 双栏对比评测 · AI 自动发现行业信源与体检 · 定时巡检自动静默死链）
- [x] **v3.3**：**开放插件生态与蓝图市场**（9 个官方内置插件 · 14 套垂直行业蓝图按 4 大领域筛选 · Git URL 一键安装 · `create:plugin` 脚手架）
- [x] **v4（Phase 4.1～4.4）**：**原生多租户引擎**（Schema-per-Scene 强隔离 · 2 进程 / 24 线程 / 394.7 MB RSS 实测支撑 21 场景 · 9 ms 热重载 · 独立库迁移 CLI · 驾驶舱三模共存）

---

<div align="center">

感谢上游开源项目 **[KKKKhazix/AIHOT](https://github.com/KKKKhazix/AIHOT)** 奠定优秀的内容采集、归聚与出版底座。

本仓库与上游完全解耦，不包含任何上游业务源码与生产密钥。欢迎通过 Issue / PR 分享你的行业蓝图与公共插件！

</div>
