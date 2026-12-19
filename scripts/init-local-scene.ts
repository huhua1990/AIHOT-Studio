#!/usr/bin/env node
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { parseArgs, promisify } from "node:util";

const execFileAsync = promisify(execFile);

function printHelp(): void {
  console.log(`初始化本机无 Docker 场景运行目录（基于 git worktree，不修改原 AIHOT 仓库）

用法:
  node scripts/init-local-scene.ts --scene <id> [--repo <path>] [--ref <git-ref>] [--scene-dir <dir>] [--port <num>]

参数:
  --scene       场景标识（必填，例如 ai / nba）
  --repo        AIHOT 本地仓库路径（默认 /Users/huhua/study/ai/AIHOT）
  --ref         检出的分支/标签（默认 dev）
  --scene-dir   场景运行目录（默认 ../aihot-scenes/<scene>）
  --port        本机 API 监听端口（默认 3001）
  --help        查看帮助
`);
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      repo: { type: "string", default: "/Users/huhua/study/ai/AIHOT" },
      ref: { type: "string", default: "dev" },
      scene: { type: "string" },
      "scene-dir": { type: "string" },
      port: { type: "string", default: "3001" },
      help: { type: "boolean", default: false },
    },
  });

  if (values.help || !values.scene) {
    printHelp();
    process.exit(values.help ? 0 : 1);
  }

  const sceneId = values.scene.trim();
  const repoPath = path.resolve(values.repo ?? "/Users/huhua/study/ai/AIHOT");
  const ref = (values.ref ?? "dev").trim();
  const sceneDir = path.resolve(values["scene-dir"] ?? path.join(path.dirname(repoPath), "aihot-scenes", sceneId));
  const engineDir = path.join(sceneDir, "engine");
  const port = Number(values.port ?? "3001") || 3001;

  if (!existsSync(repoPath)) {
    throw new Error(`找不到 AIHOT 仓库目录: ${repoPath}`);
  }

  await mkdir(path.join(sceneDir, "data"), { recursive: true });
  await mkdir(path.join(sceneDir, "logs"), { recursive: true });
  await mkdir(path.join(sceneDir, "pids"), { recursive: true });

  if (!existsSync(engineDir)) {
    console.log(`[init:local] 使用 git worktree 从 ${repoPath} (${ref}) 检出运行副本到 ${engineDir}`);
    await execFileAsync("git", ["-C", repoPath, "worktree", "add", "--detach", engineDir, ref]);
  } else {
    console.log(`[init:local] 运行副本已存在，跳过检出: ${engineDir}`);
  }

  // 在独立运行副本内安装真正的 node_modules，确保 @aihot/site 与 @aihot/industry 等工作区软链指向本副本而非原仓库
  const dstModules = path.join(engineDir, "node_modules");
  if (!existsSync(dstModules)) {
    console.log(`[init:local] 在运行副本内安装独立依赖（npm install --prefer-offline）…`);
    await execFileAsync("npm", ["install", "--prefer-offline", "--no-audit", "--no-fund"], {
      cwd: engineDir,
      maxBuffer: 20 * 1024 * 1024,
    });
  } else {
    console.log(`[init:local] 运行副本 node_modules 已存在，跳过安装`);
  }

  const envDst = path.join(sceneDir, ".env");
  if (!existsSync(envDst)) {
    const srcEnv = path.join(repoPath, ".env");
    const srcExample = path.join(repoPath, ".env.example");
    if (existsSync(srcEnv)) {
      await copyFile(srcEnv, envDst);
      console.log(`[init:local] 已复制 .env 到 ${envDst}（请核对其中的 DATABASE_URL 指向本场景独立库）`);
    } else if (existsSync(srcExample)) {
      await copyFile(srcExample, envDst);
      console.log(`[init:local] 已从 .env.example 生成 ${envDst}（请填写 DATABASE_URL 与模型密钥）`);
    }
  } else {
    console.log(`[init:local] 场景 .env 已存在，保留原文件: ${envDst}`);
  }

  console.log(`\n初始化完成！接下来在 AIHOT-Studio 根目录执行以下命令启动本机 Sidecar：\n`);
  console.log(`RUNTIME_MODE=local \\
SCENE_ID=${sceneId} \\
CONTROL_PLANE_URL=http://localhost:3100 \\
SIDECAR_TOKEN=<从工作台第6步复制的Token> \\
SCENE_DIR=${sceneDir} \\
ENGINE_DIR=${engineDir} \\
API_PORT=${port} \\
POLL_INTERVAL_MS=15000 \\
npm run sidecar\n`);
}

main().catch((err) => {
  console.error(`[init:local] ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
