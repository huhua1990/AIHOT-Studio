import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

function deriveSchema(sceneId: string): string {
  const safe = sceneId.toLowerCase().replace(/[^a-z0-9_]/g, "_");
  if (!safe) throw new Error(`Invalid sceneId: ${sceneId}`);
  return `scene_${safe}`;
}

function parseArgs(argv: string[]) {
  const out: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--") && argv[i + 1]) {
      out[a.slice(2)] = argv[++i];
    }
  }
  return out;
}

/**
 * Copies a standalone AIHOT PostgreSQL database (e.g. aihot_ai) into a schema (scene_ai)
 * inside the shared multi-tenant database (e.g. aihot_mt).
 *
 * Usage:
 *   node scripts/migrate-db-to-schema.ts \
 *     --scene ai \
 *     --source-db postgres://aihot:aihot@127.0.0.1:5432/aihot_ai \
 *     --target-db postgres://aihot:aihot@127.0.0.1:5432/aihot_mt \
 *     [--pg-container aihot-dev-db]
 */
async function main() {
  const args = parseArgs(process.argv.slice(2));
  const sceneId = args.scene?.trim();
  const sourceDb = args["source-db"]?.trim();
  const targetDb = args["target-db"]?.trim();
  const pgContainer = args["pg-container"]?.trim();

  if (!sceneId || !sourceDb || !targetDb) {
    console.error("用法: node scripts/migrate-db-to-schema.ts --scene <id> --source-db <url> --target-db <url> [--pg-container <name>]");
    process.exit(1);
  }

  const schema = deriveSchema(sceneId);
  console.log(`开始迁移场景 "${sceneId}" → schema "${schema}" ...`);

  const runPsql = async (dbUrl: string, sql: string) => {
    if (pgContainer) {
      return execFileAsync("docker", ["exec", pgContainer, "psql", dbUrl.replace("@localhost:", "@127.0.0.1:"), "-v", "ON_ERROR_STOP=1", "-c", sql]);
    }
    return execFileAsync("psql", [dbUrl, "-v", "ON_ERROR_STOP=1", "-c", sql]);
  };

  await runPsql(targetDb, `CREATE SCHEMA IF NOT EXISTS "${schema}";`);

  const dumpCmd = pgContainer
    ? `docker exec ${pgContainer} pg_dump --no-owner --no-privileges --schema=public "${sourceDb.replace("@localhost:", "@127.0.0.1:")}"`
    : `pg_dump --no-owner --no-privileges --schema=public "${sourceDb}"`;
  const rewriteFilter = `sed 's/SCHEMA public/SCHEMA "${schema}"/g; s/public\\./"${schema}"./g; s/search_path = public/search_path = "${schema}"/g'`;
  const restoreCmd = pgContainer
    ? `docker exec -i ${pgContainer} psql -v ON_ERROR_STOP=1 "${targetDb.replace("@localhost:", "@127.0.0.1:")}"`
    : `psql -v ON_ERROR_STOP=1 "${targetDb}"`;

  await execFileAsync("sh", ["-c", `${dumpCmd} | ${rewriteFilter} | ${restoreCmd}`], { maxBuffer: 64 * 1024 * 1024 });
  console.log(`迁移完成：${sceneId} 已写入 ${schema}。`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
