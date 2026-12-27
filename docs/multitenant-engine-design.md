# AIHOT Studio v4 原生多租户引擎架构与分阶段改造方案

> **文档状态**：设计草案（待评审确认，暂不改动业务代码）  
> **核心目标**：在 `AIHOT` 的 `multi-tenant` 分支上将内核演进为**单进程原生多租户引擎**（**Schema-per-Scene + AsyncLocalStorage + Proxy 透明上下文**），配合 `AIHOT-Studio` 新增 `RUNTIME_MODE=multitenant` 模式，实现 **1 套 API 进程 + 1 套 Worker 进程 + 1 个共享 PG 连接池** 原生并发承载 **20～100+ 个行业热点站**，同时最大化降低与上游 `KKKKhazix/AIHOT` 同步时的冲突面。

---

## 1. 现状瓶颈与实测基线

### 1.1 本机 6 场景在线实测数据（16.0 GB RAM Mac）

以下数据采自本机当前运行中的 6 个场景（`ai`、`nba`、`chips`、`ev`、`github-hot`、`agent-skills`）：

| 组件 | 进程数 | 实测 RSS 内存 | OS 线程数 | 实测备注 |
| --- | :---: | :---: | :---: | --- |
| `control-api`（控制面） | 1 | `69.3 MB` | 12 | 管理 UI、调度与驾驶舱 |
| `sidecar`（每场景 1 个） | 6 | `293.7 MB` | 66 | 单进程 `33～64 MB` · 11 线程 |
| `api`（每场景 1 个） | 6 | `583.8 MB` | 72 | 静置 `31～35 MB`，活跃/刚启 `80～223 MB` · 12 线程 |
| `worker`（每场景 1 个） | 6 | `864.8 MB` | 72 | 单进程 `84～203 MB` · 12 线程 |
| `aihot-dev-db`（PG 17 容器） | 1 容器 | `671.5 MB` | — | **已触发 `FATAL: sorry, too many clients already`** |
| **当前 6 场景合计** | **19 Node 进程 + 1 PG** | **≈ 2.44 GB** | **222 线程** | **磁盘 `aihot-scenes/` 合计 `1.82 GB`（~303 MB/站）** |

- **单场景均摊成本**：约 `405 MB` 内存（含 PG 后端进程）、`3` 个 Node 进程、`35` 个 OS 线程、`~303 MB` 磁盘。
- **Node 内存构成**：`worker` 占 **48%**、`api` 占 **32%**、`sidecar` 占 **16%**、`control-api` 占 **4%**。
- **PG 连接打满根因**：上游 `packages/backend/src/db.ts` 默认 `DATABASE_POOL_MAX || 10`，叠加 `packages/backend/src/jobs/queue.ts` 中 `PgBoss` 固定 `max: 4`，单场景峰值可申请 `2 × (10 + 4) = 28` 条 PG 连接，**6 个场景即击穿 PG 默认 `max_connections = 100`**。

### 1.2 扩展性对比：现状 vs v4 原生多租户目标

| 指标 | 当前架构（一场景一栈） | **v4 原生多租户目标（Route B）** | 提升幅度 |
| --- | :---: | :---: | :---: |
| **PG 连接数上限（20 站）** | 峰值 **560**（第 6 站即崩溃） | **共享单池 ≤ 24**（API `12` + Worker `8` + Boss `4`） | **-96%** |
| **常驻 Node 进程数（20 站）** | **61** 进程 | **3** 进程（`control-api` + `mt-api` + `mt-worker`） | **-95%** |
| **OS 线程数（20 站）** | **~700** 线程 | **~36** 线程 | **-95%** |
| **总内存占用（20 站）** | **≈ 8.1 GB**（峰值 10+ GB） | **≈ 450～650 MB**（含共享缓存） | **-92%** |
| **总内存占用（50 站）** | 不可用（需 20+ GB） | **≤ 750 MB** | — |
| **磁盘占用（20 站）** | **≈ 6.0 GB**（20 份 `node_modules`） | **≈ 350 MB**（1 份引擎代码 + 1 份构建产物） | **-94%** |
| **新建场景耗时** | 1～3 分钟（`worktree` + `npm install` + `vite build`） | **< 1 秒**（建 Schema + 热注册场景配置） | **百倍提速** |
| **L1 / L2 / L3 发布扰动** | L3 需完整 Vite 构建与重启 | **全级别 0 构建 · 秒级热加载** | — |

---

## 2. 上游 AIHOT 单例现状审计

基于对 `/Users/huhua/study/ai/AIHOT` 当前源码的静态扫描，上游共有 **4 类单实例强绑定点** 阻碍原生多租户运行：

| 绑定类别 | 关键文件 / 统计 | 现状问题 |
| --- | --- | --- |
| **1. 全局数据库连接池** | `packages/backend/src/db.ts`（L12） | 模块顶层创建唯一 `export const sql = postgres(config.databaseUrl, ...)`，绑定单一数据库。 |
| **2. 全局任务队列** | `packages/backend/src/jobs/queue.ts`（L108） | 模块顶层持有单例 `boss: PgBoss`，固定 `schema: "pgboss"` 与 `max: 4`，Job Payload 不含租户标识。 |
| **3. 静态站点与行业配置导入** | **101 处** `from "@aihot/site"` + **25 处** `from "@aihot/industry"` | 涵盖 `packages/contracts`、`packages/backend`（`editorial/*`、`publication/*`、`notify/*`、`reports/*`）与 `apps/web`，全部在模块加载期写死静态绑定。 |
| **4. 静态前端与进程级缓存** | `apps/api/src/main.ts`、`apps/worker/src/main.ts`、`apps/web` | `originCache`、`l0Snapshots`、`searchIndex`、`hotImageCache`、`installModules(SERVER_MODULES)` 均为进程全局单例；`apps/web` 在构建期打死单站品牌与配置。 |

> [!NOTE]
> 上游的 `db.ts` 与 `queue.ts` 虽然是单实例，但**全部业务 SQL 均为不带 schema 前缀的相对表名**（如 `FROM articles`、`FROM selected_state`、`FROM reports`）。这使 **Schema-per-Scene（`SET LOCAL search_path`）** 成为改造成本最低、与上游 rebase 冲突最少的理想方案。

---

## 3. 目标架构总览

```mermaid
flowchart TB
  User["用户浏览器 / RSS / API 客户端"] --> Gateway["Multi-Tenant API (单进程 · :3000)"]
  Studio["AIHOT Studio 控制面 (:4100)"] -->|"热注册 / 配置发布 / 启停"| Gateway
  Studio -->|"热更新调度计划"| Worker["Multi-Tenant Worker (单进程)"]

  subgraph Core["AIHOT multi-tenant 内核（仅 1 份代码 + 1 份通用 SPA）"]
    Gateway --> TenantMW["租户解析中间件<br/>(Host / X-AIHOT-Scene / 路径前缀)"]
    TenantMW --> ALS["AsyncLocalStorage&lt;SceneRuntime&gt;"]
    ALS --> Proxy["Proxy 透明代理<br/>(@aihot/site & @aihot/industry)"]
    ALS --> ScopedDB["租户事务包装器<br/>(SET LOCAL search_path = scene_xxx, public)"]
    Gateway --> SPA["通用 Web SPA<br/>(运行时注入 window.__AIHOT_SCENE__)"]
    Worker --> Boss["共享 PgBoss (schema: pgboss, max: 4)"]
    Boss --> WorkerALS["消费前 enterWith(sceneId)"]
    WorkerALS --> Proxy
    WorkerALS --> ScopedDB
  end

  ScopedDB --> Pool["共享 PG 连接池<br/>(API max=12 / Worker max=8)"]
  Pool --> PG[("PostgreSQL 17 单库<br/>public: 租户注册表<br/>pgboss: 共享任务队列<br/>scene_ai / scene_nba / scene_ev ...")]
```

### 3.1 请求与任务生命周期

1. **HTTP 请求（API 进程）**：
   - Fastify `onRequest` 从 `Host`（如 `ev.example.com`）或调试头 `X-AIHOT-Scene`（或本地端口映射）解析 `sceneId`。
   - 从内存 `SceneRegistry` 取出预编译的 `SceneRuntime`（含 `site`、`industry`、`prompts`、`enabledModules`、`secrets`），若不存在则返回 `404`。
   - 调用 `runInSceneContext(runtime, () => ...)` 包裹后续路由处理，所有 `@aihot/site` / `@aihot/industry` 读取与数据库查询自动绑定到当前场景。
2. **后台任务（Worker 进程）**：
   - 全局调度器为每个活跃场景注册带 `sceneId` 的 cron/job（例如 `sources.fetch` 的 payload 为 `{ sceneId: "ev", sourceId: "electrek-feed" }`）。
   - Worker 消费者取出 Job 后，先校验 `sceneId` 仍处于启用态，再进入 `runInSceneContext(runtime, () => handler(job))` 执行抓源、分析、归聚、生成日报。
3. **热发布与热更新**：
   - `AIHOT-Studio` 发布新版配置后，通过内部接口（如 `POST /internal/scenes/:sceneId/reload`）推送新 `SceneBundle`（或通知拉取最新快照）。
   - `mt-api` 与 `mt-worker` 原子替换 `SceneRegistry` 中的 `SceneRuntime` 对象，清理该 `sceneId` 对应的缓存命名空间，**无需重启进程、无需重建前端**。

---

## 4. 五大核心技术设计

### 4.1 数据库隔离：单库多 Schema（Schema-per-Scene）

- **Schema 命名规范**：
  - `public`：全局共享控制表（`mt_scenes`、`mt_domains`、`mt_scene_releases`）。
  - `pgboss`：全局共享任务队列表。
  - `scene_<safeId>`：每个场景独享业务 schema（表结构与上游 `AIHOT` 100% 一致，`CREATE SCHEMA "scene_<id>"` 后在该 `search_path` 下顺序执行上游迁移脚本）。
- **核心事务封装**：
  ```ts
  export async function withSceneDb<T>(schema: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return rootSql.begin(async (tx) => {
      await tx.unsafe(`SET LOCAL search_path TO "${schema}", public`);
      return fn(tx);
    });
  }
  ```

> [!CAUTION]
> **必须规避的致命工程坑：`postgres.js` 预处理语句跨租户串库！**  
> 上游 `packages/backend/src/db.ts` 使用 `postgres.js`，**默认开启 `prepare: true`（服务端 Prepared Statement 缓存）**。在共享连接池上切换 `SET LOCAL search_path` 时，PostgreSQL 对同一条 SQL 文本的已缓存 Prepared Statement 会**沿用第一次解析时绑定的表 OID**——即 A 租户先执行的 `SELECT * FROM articles`，被 B 租户在同一物理连接上复用时**可能直接读到 A 租户的表数据**！  
>
> **强制解决措施**：
> 1. 多租户共享池**必须显式设置 `prepare: false`**（彻底杜绝跨 schema OID 缓存污染）。
> 2. 所有 SQL 入口强制经 `withSceneDb` 显式开启事务并使用 `SET LOCAL`（事务结束自动复位，绝不使用会话级 `SET search_path`）。
> 3. **补充自动化防串库单测**：构造 `scene_a` 与 `scene_b` 同表不同数据，并发 200 次交错读写断言 0 串库。

### 4.2 零侵入 126 处静态导入：`AsyncLocalStorage` + `Proxy` 透明代理

如果直接把 101 处 `@aihot/site` 和 25 处 `@aihot/industry` 导入全改成传参 `ctx.site`，未来每次同步上游都会产生上百个冲突。

**推荐方案（仅改 ~6 个底座文件，业务代码 0 改动）**：
1. 新增 `packages/backend/src/tenant/context.ts`：
   ```ts
   import { AsyncLocalStorage } from "node:async_hooks";

   export interface SceneRuntime {
     sceneId: string;
     schema: string;
     domain: string;
     version: number;
     site: Record<string, unknown>;
     industry: Record<string, unknown>;
     prompts: Record<string, string>;
     secrets: Record<string, string>;
     enabledModules: string[];
   }

   export const sceneStorage = new AsyncLocalStorage<SceneRuntime>();

   export function currentScene(): SceneRuntime {
     const ctx = sceneStorage.getStore();
     if (!ctx) throw new Error("Missing SceneRuntime context (called outside runInSceneContext)");
     return ctx;
   }
   ```
2. 将 `site` / `industry` 入口模块改为动态 `Proxy`（通过 `tsconfig.paths` 或 Node subpath imports 仅在 `multi-tenant` 分支指向代理 shim）：
   ```ts
   function createScopedProxy<T extends object>(selector: (ctx: SceneRuntime) => T): T {
     return new Proxy({} as T, {
       get(_target, prop) {
         const real = selector(currentScene());
         const val = Reflect.get(real, prop, real);
         return typeof val === "function" ? val.bind(real) : val;
       },
       ownKeys() {
         return Reflect.ownKeys(selector(currentScene()));
       },
       getOwnPropertyDescriptor(_target, prop) {
         return Reflect.getOwnPropertyDescriptor(selector(currentScene()), prop);
       },
       has(_target, prop) {
         return prop in selector(currentScene());
       },
     });
   }

   export const SITE = createScopedProxy((ctx) => ctx.site.SITE as object);
   export const ITEM_COPY = createScopedProxy((ctx) => ctx.site.ITEM_COPY as object);
   export const CATEGORIES = createScopedProxy((ctx) => ctx.industry.taxonomy.CATEGORIES as object);
   ```
3. **注意事项**：
   - 在 **模块顶层求值** 时读取 `SITE.xxx` 的极少数静态常量（如 `packages/contracts/src/http-policy.ts`），需改为惰性 getter 函数，避免启动期不在 `AsyncLocalStorage` 内报错。
   - 对 `RegExp` / 函数导出（如 `withSubject`、`subjectAfter`）直接在 Proxy 中透传绑定当前 `SceneRuntime`。
   - 对 `db.ts` 中的 `sql` 同样使用轻量代理或 `currentTx()`，使现有 DAO 在事务内自动命中当前场景 schema。

### 4.3 共享 PgBoss 队列与统一调度器

- **连接数**：全局只启动 **1 个 `PgBoss` 实例**（`schema: "pgboss"`, `max: 4`），可同时支撑 100+ 场景。
- **Job Payload 包装**：
  - 定义 `TenantJob<T> = T & { sceneId: string }`。
  - 入队 helper 自动从 `currentScene().sceneId` 注入 `sceneId`，业务层 `boss.send(QUEUES.fetchSource, { sourceId })` 保持原语义。
  - 出队 worker middleware 统一包裹：
    ```ts
    const runtime = sceneRegistry.get(job.data.sceneId);
    if (!runtime || !runtime.workerEnabled) return; // 场景停用或已删除时静默跳过
    await runInSceneContext(runtime, () => handler(job));
    ```
- **动态调度器与公平性**：
  - 放弃上游每站注册一堆重复 cron 的做法，改为在 `mt-worker` 内维护**单一定时扫描循环（每 30 秒 tick）**：按各场景 `sources` 的 `interval_minutes` 与日报定时时间派发任务到共享队列。
  - 为 `sources.fetch`、`content.analyze` 增加**单租户最大并发配额**（如每场景最多同时跑 2 个分析任务），防止某个大站积压饿死其余 19 个场景。
  - **可选的 LLM 密钥隔离**：在 `receipts` 与 LLM provider 层优先读取 `currentScene().secrets.LLM_API_KEY`，缺失时回退到宿主全局默认 Key，实现「共享池 + 按站独立计费」。

### 4.4 通用前端 SPA（彻底告别每站一次 Vite 构建）

- **现状问题**：`apps/web` 在构建时静态打入站名、Logo、配色、分类、导航模块，每改一次站点信息都要走 L3 重跑 Vite（耗时 15～40 秒、峰值内存 +600 MB）。
- **改造方案**：
  1. 只执行 **1 次** `npm run build -w @aihot/web`，产出唯一一份静态资源目录。
  2. API 在返回 `index.html` 时（按请求 `Host` 解析租户）内联注入轻量引导 JSON：
     ```html
     <script>window.__AIHOT_SCENE__ = /* { sceneId, site, categories, modules, themeTokens, brandSvg } */;</script>
     ```
     （同时提供 `GET /api/site/bootstrap` 接口供纯 CSR/开发模式调用。）
  3. 品牌 Logo 与报头 SVG 改为静态路由 `/api/site/brand/:file` 动态返回当前租户资产（带 `ETag` 与内存缓存）。
  4. `theme` 配色通过 CSS 变量（`:root { --accent: ... }`）在首帧注入，零闪烁切换。
- **收益**：从此站名、品牌色、Logo、分类、甚至启用模块变更全部实现 **0 构建秒级生效**。

### 4.5 进程级缓存、搜索索引与插件隔离

| 全局单例 | 原问题 | 多租户改造方案 |
| --- | --- | --- |
| `originCache` / `l0Snapshots` | 无租户键，会导致 A/B 站页面缓存互串 | 缓存 Key 统一改为 `${sceneId}:${originalKey}`，设置全局条目 LRU 上限（防内存无限膨胀），支持按 `sceneId` 精准清理。 |
| `searchIndex` | 单站全文索引常驻内存 | 按 `sceneId` 懒加载并受 LRU 数量限制（如最多热驻 20 份索引，或直接下推 PostgreSQL `pg_trgm`/`tsvector`）。 |
| `hotImageCache` | 图片字节缓冲占用堆内存 | 统一设置全局总字节上限（如 `64 MB` LRU）或走本地磁盘缓存。 |
| `SERVER_MODULES`（插件模块） | 启动期全局 `installModules` | 注册所有可用模块定义到全局目录；路由中间件与 Worker 调度根据 `currentScene().enabledModules` 动态门禁（未启用该模块的场景访问对应 API 返回 `404`）。 |
| `LISTEN/NOTIFY` 缓存广播 | 各自监听单一频道 | 共享 **1 条** PG 监听连接，payload 携带 `{ sceneId, scope }` 定向失效对应租户缓存。 |

---

## 5. `AIHOT-Studio` 侧配合改动

1. **新增运行模式**：`RUNTIME_MODE=multitenant`（与现有 `local` 和 `docker` 模式并列，完全向后兼容）。
2. **控制面 → 多租户引擎协议**：
   - `POST /internal/scenes/:sceneId/sync`：下发最新 `SceneBundle`（含加密解密后的运行期密钥），引擎自动执行 `CREATE SCHEMA` / 增量迁移 / 原子切换 `SceneRuntime` / 刷新信源表。
   - `POST /internal/scenes/:sceneId/worker`：实时开关该场景的 `workerEnabled` 标志（0 重启、毫秒级生效）。
   - `DELETE /internal/scenes/:sceneId`：下线场景（可选保留或 `DROP SCHEMA`）。
   - `GET /internal/health`：上报活跃场景数、全局内存、PG 连接池使用率、各租户队列积压深度。
3. **驾驶舱升级**：增加「全局连接池 / 内存 / 队列积压」仪表卡，原有单场景 `24h 抓取量 / 精选率 / 调用费用` 改为单次跨 Schema 聚合查询（速度更快且零连接风暴）。
4. **平滑迁移脚本**：提供 `scripts/migrate-db-to-schema.ts`，支持把现有独立库（如 `aihot_ai`、`aihot_nba`、`aihot_chips`）通过 `pg_dump --no-owner` 一键无损导入共享库对应的 `scene_<id>` schema。

---

## 6. 分阶段实施路线图与验收标准

| 阶段 | 核心工作 | 预计改动面 | 验收标准（Exit Criteria） |
| :---: | --- | --- | --- |
| **Phase 4.1**<br/>底座与防串库 | 在 `AIHOT` 仓库切出 `multi-tenant` 分支；落地 `SceneContext`（`AsyncLocalStorage`）、`db.ts` 多 Schema 包装器（`prepare: false`）、`@aihot/site` & `@aihot/industry` Proxy shim 与顶层静态求值治理。 | ~10 个底座文件 | 并发压测单测：2 个 Schema 交错读写 200 次 **0 串库**；现有 `AIHOT` 业务单测在 `default` 单租户上下文下全绿。 |
| **Phase 4.2**<br/>MT-API 与通用 SPA | Fastify 接入租户解析中间件；`/api/site/bootstrap` + HTML 内联注入 `window.__AIHOT_SCENE__`；品牌资产动态路由；缓存 Key 租户命名空间化。 | ~15 个 API/Web 文件 | **1 个 API 进程**同时服务 5 个不同品牌/分类/域名的站点，互不串色、互不串数据，改配置免构建秒生效。 |
| **Phase 4.3**<br/>MT-Worker 与共享队列 | `PgBoss` payload 注入 `sceneId`；Worker 消费中间件自动绑定上下文；动态统一调度器 + 单租户并发上限；按场景门禁插件模块。 | ~12 个 Worker/Job 文件 | **1 个 Worker 进程**同时调度 10 个场景抓取与分析；关停单个场景 Worker 不影响其他 9 个场景；PG 总连接数 ≤ 24。 |
| **Phase 4.4**<br/>Studio 对接与 20 站压测 | `AIHOT-Studio` 落地 `RUNTIME_MODE=multitenant`、`migrate-db-to-schema.ts` 迁移脚本；本机拉起 **20 个真实蓝图场景** 压测。 | Studio 控制面 + 测试 | 20 场景同时在线稳态运行 1 小时：**总内存 ≤ 800 MB、PG 连接数 ≤ 24、0 孤儿进程、0 串库、新增第 21 站 < 1 秒上线**。 |

---

## 7. 风险矩阵与上游同步策略

| 风险 | 等级 | 缓解措施 |
| --- | :---: | --- |
| **`prepare: false` 带来轻微查询规划开销** | 低 | 本项目以短查询和索引命中为主；如个别重查询变慢，可在事务外针对只读公共表保留缓存，或配合 PgBouncer 事务池评估。 |
| **异步回调丢失 `AsyncLocalStorage` 上下文** | 中 | 常见于手工 `setTimeout` / `EventEmitter`；统一通过 `AsyncResource.bind` 或在定时调度入口显式 `runInSceneContext` 兜底，并让 `currentScene()` 无上下文时 fail-fast 报错而非静默回退。 |
| **单一 Worker/API 崩溃影响全部场景** | 中 | 进程级加 `unhandledRejection` 隔离 + 租户级 `try/catch` 错误边界（单站坏源/坏提示词绝不拖垮进程）+ Studio/systemd 守护秒级自动拉起。 |
| **后续同步上游 `KKKKhazix/AIHOT` 冲突** | 中 | 严格遵循 **“改底座不改业务”** 原则：仅维护 `multi-tenant` 分支上的 `tenant/`、`Proxy shim` 和路由入口层，业务 SQL 与页面逻辑保持与上游同构，支持定期 `git rebase upstream/main`。 |
| **回退预案** | 低 | `AIHOT-Studio` 完整保留 `RUNTIME_MODE=local` 与 `docker` 双模，高价值重度独立站（如需要独立物理容灾）仍可随时单独切换回隔离实例运行。 |

---

## 8. 评审确认清单

在进入 Phase 4.1 编码前，请确认以下 3 项边界：

1. **分支策略**：已确认在 `/Users/huhua/study/ai/AIHOT` 中基于 **`main-dev`（`785c432`）** 新建 `multi-tenant` 分支（不动原 `main-dev` / `dev` 分支）。
2. **默认池大小**：确认 `mt-api` `DATABASE_POOL_MAX=12`、`mt-worker` `DATABASE_POOL_MAX=8`、`pg-boss` `max=4`（合计 **24 条** 连接，默认 PG 100 上限下仍有 76 条安全余量）。
3. **推进顺序**：按 **Phase 4.1 → 4.2 → 4.3 → 4.4** 逐阶段提交并附带自动化防串库与 20 场景压测报告。
