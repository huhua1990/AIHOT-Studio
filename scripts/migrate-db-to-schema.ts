import { execFile, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

function deriveSchema(sceneId: string): string {
  const safe = sceneId.toLowerCase().replace(/[^a-z0-9_]/g, "_");
  if (!safe) throw new Error(`Invalid sceneId: ${sceneId}`);
  return `scene_${safe}`;
}

function parseArgs(argv: string[]) {
  const out: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith("--")) {
      out[key] = next;
      i++;
    } else {
      out[key] = true;
    }
  }
  return out;
}

const SKIP_DDL_PATTERNS = [
  /^CREATE SCHEMA public;/i,
  /^ALTER SCHEMA public\b.*;/i,
  /^COMMENT ON SCHEMA public\b.*;/i,
  /^CREATE EXTENSION\b.*\bpg_trgm\b.*;/i,
  /^COMMENT ON EXTENSION pg_trgm\b.*;/i,
];

const PRESERVE_PUBLIC_SYMBOLS = new Set([
  "gin_trgm_ops",
  "gist_trgm_ops",
  "gtrgm",
  "show_trgm",
  "show_limit",
  "set_limit",
  "similarity",
  "word_similarity",
  "strict_word_similarity",
]);

function rewriteDdlLine(line: string, schema: string): string | null {
  for (const pat of SKIP_DDL_PATTERNS) {
    if (pat.test(line)) return null;
  }

  let out = line.replace(
    /SELECT pg_catalog\.set_config\('search_path',\s*'([^']*)',\s*false\);/,
    `SELECT pg_catalog.set_config('search_path', '"${schema}", public', false);`,
  );

  // Replace `public.<ident>` except known pg_trgm extension objects living in `public`.
  out = out.replace(/\bpublic\.([a-zA-Z_][a-zA-Z0-9_]*)/g, (match, ident: string) => {
    if (PRESERVE_PUBLIC_SYMBOLS.has(ident.toLowerCase())) {
      return match;
    }
    return `"${schema}".${ident}`;
  });

  // Catch quoted or bare `search_path = public` directives.
  out = out.replace(/\bsearch_path\s*=\s*public\b/g, `search_path = "${schema}", public`);

  return out;
}

function normalizeUrlForContainer(dbUrl: string, pgContainer?: string): string {
  return pgContainer ? dbUrl.replace("@localhost:", "@127.0.0.1:") : dbUrl;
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
 *     [--pg-container aihot-dev-db] \
 *     [--force]
 */
async function main() {
  const args = parseArgs(process.argv.slice(2));
  const sceneId = typeof args.scene === "string" ? args.scene.trim() : "";
  const sourceDb = typeof args["source-db"] === "string" ? args["source-db"].trim() : "";
  const targetDb = typeof args["target-db"] === "string" ? args["target-db"].trim() : "";
  const pgContainer = typeof args["pg-container"] === "string" ? args["pg-container"].trim() : undefined;
  const force = args.force === true;

  if (!sceneId || !sourceDb || !targetDb) {
    console.error(
      "用法: node scripts/migrate-db-to-schema.ts --scene <id> --source-db <url> --target-db <url> [--pg-container <name>] [--force]",
    );
    process.exit(1);
  }

  const schema = deriveSchema(sceneId);
  const srcUrl = normalizeUrlForContainer(sourceDb, pgContainer);
  const dstUrl = normalizeUrlForContainer(targetDb, pgContainer);
  console.log(`开始迁移场景 "${sceneId}" → schema "${schema}"${force ? " (force)" : ""} ...`);

  const runPsql = async (dbUrl: string, sql: string) => {
    if (pgContainer) {
      return execFileAsync("docker", ["exec", pgContainer, "psql", dbUrl, "-v", "ON_ERROR_STOP=1", "-c", sql]);
    }
    return execFileAsync("psql", [dbUrl, "-v", "ON_ERROR_STOP=1", "-c", sql]);
  };

  await runPsql(dstUrl, `CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;`);
  if (force) {
    await runPsql(dstUrl, `DROP SCHEMA IF EXISTS "${schema}" CASCADE; CREATE SCHEMA "${schema}";`);
  } else {
    await runPsql(dstUrl, `CREATE SCHEMA IF NOT EXISTS "${schema}";`);
  }

  const dumpProc = pgContainer
    ? spawn("docker", ["exec", pgContainer, "pg_dump", "--no-owner", "--no-privileges", "--schema=public", srcUrl], {
        stdio: ["ignore", "pipe", "pipe"],
      })
    : spawn("pg_dump", ["--no-owner", "--no-privileges", "--schema=public", srcUrl], {
        stdio: ["ignore", "pipe", "pipe"],
      });

  const restoreProc = pgContainer
    ? spawn("docker", ["exec", "-i", pgContainer, "psql", "-v", "ON_ERROR_STOP=1", "-q", dstUrl], {
        stdio: ["pipe", "pipe", "pipe"],
      })
    : spawn("psql", ["-v", "ON_ERROR_STOP=1", "-q", dstUrl], {
        stdio: ["pipe", "pipe", "pipe"],
      });

  let dumpStderr = "";
  let restoreStderr = "";
  dumpProc.stderr.on("data", (c) => {
    dumpStderr += c.toString();
  });
  restoreProc.stderr.on("data", (c) => {
    restoreStderr += c.toString();
  });
  // Drain restore stdout to avoid backpressure.
  restoreProc.stdout.resume();

  const rl = createInterface({ input: dumpProc.stdout, crlfDelay: Infinity });
  let inCopyBlock = false;
  let inDollarQuote = false;

  const writeLine = (text: string): Promise<void> =>
    new Promise((resolve, reject) => {
      const ok = restoreProc.stdin.write(text + "\n", (err) => {
        if (err) reject(err);
      });
      if (ok) resolve();
      else restoreProc.stdin.once("drain", resolve);
    });

  let restoreEarlyError: Error | null = null;
  restoreProc.stdin.on("error", (err) => {
    restoreEarlyError = err;
  });

  const streamPromise = (async () => {
    for await (const line of rl) {
      if (restoreEarlyError) break;

      if (inCopyBlock) {
        await writeLine(line);
        if (line === "\\.") {
          inCopyBlock = false;
        }
        continue;
      }

      if (/^COPY\s+.+\s+FROM\s+stdin;/i.test(line)) {
        const rewritten = rewriteDdlLine(line, schema);
        if (rewritten !== null) await writeLine(rewritten);
        inCopyBlock = true;
        continue;
      }

      // Skip rewriting inside $$...$$ function bodies only if not schema-qualified?
      // Actually keep simple tracking only to avoid breaking string literals inside DDL?
      // Rewrite DDL lines outside COPY blocks.
      if (line.includes("$$")) {
        const count = line.split("$$").length - 1;
        if (count % 2 === 1) inDollarQuote = !inDollarQuote;
      }

      const rewritten = inDollarQuote ? line : rewriteDdlLine(line, schema);
      if (rewritten !== null) {
        await writeLine(rewritten);
      }
    }
    if (!restoreProc.stdin.destroyed) {
      restoreProc.stdin.end();
    }
  })();

  const [dumpCode, restoreCode] = await Promise.all([
    new Promise<number>((resolve, reject) => {
      dumpProc.on("error", reject);
      dumpProc.on("close", (code) => resolve(code ?? 1));
    }),
    new Promise<number>((resolve, reject) => {
      restoreProc.on("error", reject);
      restoreProc.on("close", (code) => resolve(code ?? 1));
    }),
    streamPromise.then(() => 0),
  ]);

  if (dumpCode !== 0) {
    throw new Error(`pg_dump failed (exit ${dumpCode}): ${dumpStderr.trim()}`);
  }
  if (restoreCode !== 0) {
    throw new Error(`psql restore failed (exit ${restoreCode}): ${restoreStderr.trim()}`);
  }
  if (restoreStderr.trim()) {
    console.warn(`[warn] ${restoreStderr.trim()}`);
  }

  console.log(`迁移完成：${sceneId} 已写入 ${schema}。`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
