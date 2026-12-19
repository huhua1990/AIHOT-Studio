#!/usr/bin/env node
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createControlServer } from "./server.ts";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

async function main(): Promise<void> {
  const host = process.env.HOST?.trim() || "127.0.0.1";
  const port = Number(process.env.PORT || "4100");
  const dataDir = path.resolve(process.env.STUDIO_DATA_DIR || path.join(REPO_ROOT, ".data", "studio"));
  const registryDir = path.resolve(process.env.STUDIO_REGISTRY_DIR || path.join(REPO_ROOT, "registry", "modules"));
  const webDistDir = path.resolve(process.env.STUDIO_WEB_DIST || path.join(REPO_ROOT, "apps", "control-web", "dist"));

  const { app } = await createControlServer({
    dataDir,
    registryDir,
    webDistDir,
    masterKey: process.env.STUDIO_MASTER_KEY,
  });

  await app.listen({ host, port });
  console.log(`AIHOT Studio Control Plane listening on http://${host}:${port}`);
  console.log(`  dataDir:     ${dataDir}`);
  console.log(`  registryDir: ${registryDir}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
