# Multi-Scene Deployment Templates (Phase 1 PoC)

这些模板用于验证 **单一 `aihot-base` 基础镜像 + 共享 PostgreSQL 17（按场景分库） + 统一 Caddy 网关 + 挂载编译后的 `site/` 与 `industry/`** 在同一宿主机上同时运行多个 AIHOT 场景（例如 `ai` 与 `nba`）。

## 1. 构建通用基础镜像

在纯净的 AIHOT 引擎仓库根目录执行：

```bash
docker build \
  -f /Users/huhua/study/ai/AIHOT-Studio/deploy/base-image/Dockerfile.base \
  -t aihot-base:1.0.0 .
```

## 2. 启动共享底座（PostgreSQL 17 + Caddy）

```bash
# 1) 共享数据库
cd deploy/shared-pg
POSTGRES_SUPERPASSWORD=<strong-password> docker compose up -d

# 2) 统一网关
cd ../caddy
docker compose up -d
```

## 3. 提取并编译场景包（示例：ai 与 nba）

```bash
# 从 AIHOT 仓库分别提取 dev 与 nba（使用 git archive，不改动原仓库工作区）
node scripts/studio.ts extract --repo /Users/huhua/study/ai/AIHOT --ref dev --scene ai --domain ai.example.com --out /srv/aihot-platform/bundles/ai
node scripts/studio.ts extract --repo /Users/huhua/study/ai/AIHOT --ref nba --scene nba --domain nba.example.com --out /srv/aihot-platform/bundles/nba

# 编译到不可变发布目录并建立 current 软链
node scripts/studio.ts compile --bundle /srv/aihot-platform/bundles/ai --out /srv/aihot-platform/scenes/ai/releases/v1
ln -sfn releases/v1 /srv/aihot-platform/scenes/ai/current

node scripts/studio.ts compile --bundle /srv/aihot-platform/bundles/nba --out /srv/aihot-platform/scenes/nba/releases/v1
ln -sfn releases/v1 /srv/aihot-platform/scenes/nba/current
```

## 4. 初始化场景数据库并启动实例

```bash
# 幂等创建独立数据库与账号
./deploy/shared-pg/init-scene-db.sh ai <ai-db-password>
./deploy/shared-pg/init-scene-db.sh nba <nba-db-password>

# 根据 deploy/scene-template/docker-compose.yml.tmpl 渲染各场景 docker-compose.yml 与 .env 后启动
docker compose -f /srv/aihot-platform/scenes/ai/docker-compose.yml up -d
docker compose -f /srv/aihot-platform/scenes/nba/docker-compose.yml up -d

# 写入 deploy/caddy/scene.caddy.tmpl 渲染结果到 deploy/caddy/Caddyfile.d/ 后零停机重载
docker exec aihot-caddy-caddy-1 caddy reload --config /etc/caddy/Caddyfile
```
