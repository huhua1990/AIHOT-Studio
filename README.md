# AIHOT Studio

面向 [AIHOT](https://github.com/KKKKhazix/AIHOT) 开源引擎的**多场景插件维护与编排控制面**。

通过**独立控制面平台 + 按场景独立运行实例 + Sidecar 落盘与分级生效**，把原本需要“拉分支、改代码、重构建、手动部署”的单场景维护方式，升级为**在插件平台中纯配置化扩展多场景、支持配置发布与快速回滚、且对上游 AIHOT 核心代码零侵入**的通用框架。

## 核心原则

- **零侵入对接上游 AIHOT**：不改造 AIHOT 核心的 80+ 处 `@aihot/site` / `@aihot/industry` 静态导入。通过 Sidecar 将编译产物（`site/`、`industry/`）以原子软链挂载进容器，上游 `KKKKhazix/AIHOT` 发版时可直接合并更新。
- **场景隔离，故障不扩散**：每个场景拥有独立的 Docker Compose Project、独立 PostgreSQL 数据库（共享 PG 17 实例，按场景分库）、独立 pg-boss 队列、独立预算熔断和独立域名，彻底避免多租户改造风险。
- **声明式场景包 + 可插拔公共模块库**：每个场景的核心配置抽象为标准 JSON + Markdown 的 `Scene Bundle`；通用定制功能（如 `leaderboard`、`reset-monitor`）沉淀在公共 `modules/` 库中，由各场景按需勾选启用并传入参数。
- **分级热生效，最小化扰动**：基于 Release Diff 自动选择生效级别：
  - **L1（0 重启、0 构建）**：信源与运营配置通过 Admin API / DB 实时同步；
  - **L2（2~5s 轻量重启）**：提示词、门槛、用词、模型路由、主题目录变更，原子切链后热重启 `api` 并优雅排水重启 `worker`（尊重 AIHOT `515s` `stop_grace_period`）；
  - **L3（30~60s 增量构建 + 切换）**：站名、分类、品牌、条款页或启用模块变更，增量构建 `apps/web`（必要时重新生成报头字）后原子切换产物并滚动重启。
- **轻量校验 + 不可变快照回滚**：发布前执行 JSON Schema、提示词模板语法/引用与跨文件引用一致性校验；每个版本为不可变快照（Release Snapshot），出现问题可一键人工回滚至历史版本。
- **双向兼容**：支持将现有业务分支（如 `dev`、`nba`）逆向提取为标准 `Scene Bundle` 导入平台，也支持导出给本地 AI Agent 批量调优后导回。

## 技术栈

与上游 AIHOT 保持同栈，降低团队维护心智负担：

- **运行环境**：Node.js 24 · TypeScript（后端直接运行 TS）
- **控制面后端**：Fastify · PostgreSQL 17
- **控制面前端**：React
- **编排与网关**：Docker Compose · Caddy 2（按场景动态加载域名路由与 HTTPS）
- **数据面引擎**：未修改（或仅叠加公共模块库）的上游 `aihot-base:<engine-version>` 镜像

## 文档目录

| 文档 | 内容说明 |
|---|---|
| [架构设计](docs/architecture.md) | 已确认的设计决策、总体架构图、宿主机目录与挂载覆盖策略、控制面数据库 Schema、上游同步与引擎升级流程 |
| [场景插件包与模块规范](docs/scene-bundle-spec.md) | `scene-bundle/` 标准目录与 AIHOT 文件映射、JSON → TS/MD 编译器规则、公共 `modules/` 参数化规范、轻量校验规则与导入导出流程 |
| [Sidecar 与分级热生效协议](docs/hot-reload-protocol.md) | L1/L2/L3 变更分类与执行流程、`worker` 优雅排水保护、控制面 ↔ Sidecar 通信协议、原子切换与一键回滚 |
| [分阶段实施计划](docs/implementation-plan.md) | `AIHOT-Studio` 目标工程目录结构、Phase 1~4 任务拆解、交付物与验收标准 |

## 路线图概览

| 阶段 | 周期参考 | 核心目标 |
|---|---|---|
| **Phase 1：编译器与编排原型** | 1 周 | 定义 `Scene Bundle` Schema、实现确定性编译器与分支逆向提取脚本，验证单基础镜像同时拉起 `ai` 与 `nba` 双场景 |
| **Phase 2：Sidecar 与分级生效** | 1 周 | 实现 `scene-sidecar`（拉取校验、原子落盘、Diff 分级、L1 信源同步、L2 优雅重启、L3 增量构建、回滚） |
| **Phase 3：控制面平台** | 2 周 | 搭建控制面 API 与 Web 控制台（场景管理、表单编辑、提示词编辑、模块勾选、轻量校验、快照发布与回滚、状态监控） |
| **Phase 4：生态增强（按需）** | 按需 | AI 辅助生成新场景草稿、可选集成 SelectBench 样本评测、多宿主机部署适配器 |

## 与上游仓库的关系

- **上游引擎仓库**：`KKKKhazix/AIHOT`（本地参考路径如 `/Users/huhua/study/ai/AIHOT`）
- **本仓库（控制面）**：`https://github.com/huhua1990/AIHOT-Studio.git`
- 本仓库与上游仓库完全解耦，不直接包含上游业务代码与任何场景密钥。
