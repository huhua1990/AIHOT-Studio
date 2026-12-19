# Sidecar 与分级热生效协议

本文档定义控制面（`AIHOT-Studio`）与各场景运行实例中 `scene-sidecar` 的通信协议、Diff 分级生效（L1/L2/L3）策略、`worker` 优雅排水保护机制以及版本回滚流程。

## 1. 分级热生效策略（L1 / L2 / L3）

虽然采用对 AIHOT 核心代码零侵入的 Sidecar 落盘模式，但依托 AIHOT 本身的运行时特性（后端 Node 24 直接运行 TS 无需构建、只有 `apps/web` 需要 Vite 构建、信源存储在 PG），平台按变更文件集合自动选择最小扰动级别：

```mermaid
flowchart LR
  P["发布 Release vN"] --> D["计算与 v(N-1) 的文件 Diff"]
  D -->|"仅 sources.json / 运营参数"| L1["L1 秒级热生效 (0 重启 / 0 构建)"]
  D -->|"prompts / selection / wording / models / topics / public"| L2["L2 轻量重启 (2~5s / 0 构建)"]
  D -->|"site / taxonomy / english / brand / pages / modules / changelog"| L3["L3 增量构建 + 原子切换 (30~60s)"]

  L1 --> A1["调 Admin API 或同步脚本 upsert + pause 信源"]
  L2 --> A2["原子切换 current 软链 → 重启 api → 优雅重启 worker"]
  L3 --> A3["(可选) 生成报头字 → 构建 apps/web → 模块迁移 → 原子切换 → 滚动重启 → (可选) reload Caddy"]
```

### 各级别详细行为

| 级别 | 触发变更范围 | 执行动作 | 对线上影响 |
|---|---|---|---|
| **L1** | `sources.json`、运营预算/速率等运行时设置 | 调用场景内部 Admin API 或运行同步脚本执行信源 `upsert` / `pause`；同步写入 `releases/vN` 保持快照一致 | **0 重启、0 构建**，秒级生效 |
| **L2** | `prompts/*.md`、`selection.json`、`wording.json`、`models.json`、`topics.json`、`public/*` | 复用上一版本 `web-build`（硬链/软链）；原子切换 `current -> releases/vN`；先重启 `api`，再向 `worker` 发送 `SIGTERM` 优雅重启 | `api` 闪断 1~3 秒；`worker` 按 `515s` 优雅排水 |
| **L3** | `site.json`、`taxonomy.json`、`english.json`、`brand/*`、`pages/*`、`changelog.json`、`modules.json`、域名或 `engineVersion` | 若行业词变化先跑 `scripts/nameplates.ts`；在隔离构建目录执行 `npm run build -w @aihot/web`；若启用模块变化执行 `scripts/migrate.ts`；全部成功后原子切换 `current -> releases/vN`；滚动重启 `api` 与优雅重启 `worker`；若域名变更同步更新 Caddy 配置并 `caddy reload` | 构建阶段不影响旧版本服务；切换时 `api` 闪断 1~3 秒 |

### 为什么 `sources.json` 必须走 L1 专门同步？

上游 AIHOT 的 `scripts/seed.ts` 设计为**只补增库里没有的信源，不覆盖已有信源，也不会停用从文件里删掉的信源**。因此 L1 同步阶段必须通过场景 Admin/运维接口执行差异对比：

- 新增信源：插入 `sources` 表（含 `kind`、`config`、`tier`、`owner_entity_id`、`participation_mode`、`site_fulltext`、`syndicate_fulltext`）；
- 修改信源：更新对应字段（保留历史抓取游标与运行记录）；
- 移除信源：默认将状态置为 `paused`（不物理删除，防止破坏历史文章的来源追溯外键）；若需恢复则重新启用。

## 2. 保护 `worker` 付费调用的优雅重启机制

上游 AIHOT 的 `docker-compose.yml` 为 `worker` 配置了 `stop_grace_period: 515s`（用于等待备份和进行中的付费模型调用完成 `STOP_TIMEOUT_MS = 470s` 并写入回执 `providers/receipts.ts`）。

Sidecar 在 L2 / L3 重启时必须遵守以下顺序：

1. **先切 `api`，后切 `worker`**：`api` 无长耗时模型调用任务，可在 1~3 秒内完成切换并立即对外提供新配置。
2. **尊重 `stop_grace_period`**：向 `worker` 发送 `SIGTERM` 或使用 `docker compose up -d --no-deps worker`（不要传极短的 `--timeout` 强杀），等待正在进行的任务安全排水并退出后再启动新容器。
3. **版本切换异步化**：Sidecar 在 `api` 切换并健康检查通过后即向控制面上报 `api_applied`，`worker` 排水期间状态标记为 `worker_draining`，全部就绪后上报 `applied`，避免控制台误报超时。
4. **连续发布合并（Coalescing）**：若在 `worker` 排水期间又发布了 `v(N+1)`，Sidecar 仅保留最新目标版本，避免无意义的多次重启动作。

## 3. 原子落盘与防读半截文件设计

每个场景目录下维护不可变快照目录与原子软链：

```text
/srv/aihot-platform/scenes/<sceneId>/
├── releases/
│   ├── v11/
│   │   ├── site/
│   │   ├── industry/
│   │   ├── web-build/
│   │   ├── .release-meta.json     # 版本号、SHA-256、diffLevel、createdAt
│   │   └── .ready                 # 校验与构建全部完成后的标记文件
│   └── v12/
│       └── ...
└── current -> releases/v12        # POSIX rename(2) 原子替换软链
```

- 下载、解压、校验 SHA-256 与 L3 构建均在临时目录 `releases/.staging-v12-<nonce>/` 中完成；
- 只有全部成功并写入 `.ready` 后，才 `rename` 为 `releases/v12`；
- 使用 `ln -sfn releases/v12 current.tmp && mv -Tf current.tmp current` 完成原子软链切换；
- Sidecar 默认保留最近 `N` 个历史版本（如 5 个）用于秒级回滚，更早版本在磁盘清理时移除（仍可从控制面存储重新拉取）。

> [!WARNING]
> Docker bind mount 在某些场景下对宿主机“软链替换”不会自动刷新容器内已打开的目录 inode。因此在执行 L2/L3 时，容器挂载 `current` 的父路径并配合容器重建/重启（`docker compose up -d --no-deps --force-recreate api`）以确保新进程解析到最新的 `current` 目标。

## 4. 控制面 ↔ Sidecar 通信协议

### 4.1 鉴权

每个 `scene-sidecar` 持有控制面签发的专属 `SIDECAR_TOKEN`（仅限访问自身 `sceneId` 的接口），所有请求携带 `Authorization: Bearer <token>`，通信仅走内部网络 `aihot-control` 或 HTTPS。

### 4.2 事件推送与兜底轮询

- **主通道（低延迟）**：Sidecar 维持与控制面的 SSE 长连接 `GET /api/sidecar/v1/scenes/:sceneId/events`（或由控制面调用 Sidecar Webhook）；
- **兜底通道**：断线重连或每 `30s` 轮询一次 `GET /api/sidecar/v1/scenes/:sceneId/target`，确保网络抖动时不丢发布事件。

### 4.3 核心接口契约

| 方向 | 方法与路径 | 说明 |
|---|---|---|
| Sidecar → 控制面 | `GET /api/sidecar/v1/scenes/:sceneId/target` | 获取当前期望的 `releaseId`、`version`、`manifestHash`、`diffLevel`、下载 URL、域名与 `engineVersion` |
| Sidecar → 控制面 | `GET /api/sidecar/v1/scenes/:sceneId/events` | SSE 事件流，推送 `release.published`、`release.rollback`、`scene.restart` |
| Sidecar → 控制面 | `GET /api/sidecar/v1/releases/:releaseId/bundle` | 下载编译后的 Release Snapshot tarball（响应头带 `X-Release-Sha256`） |
| Sidecar → 控制面 | `GET /api/sidecar/v1/scenes/:sceneId/secrets` | 拉取当前场景解密后的运行时环境变量（仅用于内存渲染 `.env`，不打日志） |
| Sidecar → 控制面 | `POST /api/sidecar/v1/scenes/:sceneId/status` | 上报心跳及发布状态：`downloading` / `building` / `migrating` / `api_applied` / `worker_draining` / `applied` / `failed` + 摘要日志 |

### 4.4 目标状态载荷示例

```json
{
  "sceneId": "nba",
  "target": {
    "releaseId": "rel_01JXYZ...",
    "version": 12,
    "manifestHash": "sha256:8f3c...e91a",
    "engineVersion": "1.2.0",
    "domain": "nba.example.com",
    "diffLevel": "L2",
    "changedFiles": ["industry/prompts/selection-score.md", "industry/selection.ts"],
    "requiresNameplates": false,
    "requiresMigrate": false,
    "bundleUrl": "/api/sidecar/v1/releases/rel_01JXYZ.../bundle"
  }
}
```

## 5. 一键人工回滚流程

由于每个 `Release` 是不可变快照且本地保留最近版本：

1. 运维人员在控制面打开“发布历史”，选中目标历史版本 `v10`，点击“回滚到此版本”；
2. 控制面更新 `scenes.active_release_id = v10`，以当前运行版本 `v12` 与目标版本 `v10` 计算真实 Diff 级别（L1/L2/L3），并推送 `release.rollback` 事件；
3. Sidecar 若在本地 `releases/v10` 命中缓存且 SHA-256 校验通过，直接跳过下载与（同版本已存在时的）构建，原子切回 `current -> releases/v10` 并按级别执行同步/重启；
4. 若本地缓存已清理，则从控制面重新拉取 `v10` 快照并执行标准生效流程；
5. 若回滚涉及 `sources.json`，同样执行 L1 差异同步以恢复信源配置。
