import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { validateModuleMeta } from "../apps/control-api/src/marketplace.ts";
import { createControlServer } from "../apps/control-api/src/server.ts";
import { scaffoldPlugin } from "../scripts/create-plugin.ts";

const execFileAsync = promisify(execFile);

test("validateModuleMeta rejects invalid plugin names and missing fields", () => {
  assert.throws(() => validateModuleMeta({ name: "../evil", packageName: "x", version: "1.0.0" }));
  assert.throws(() =>
    validateModuleMeta({
      name: "bad_name",
      packageName: "@x/bad",
      version: "1.0.0",
      displayName: "Bad",
      description: "desc",
      engineCompat: ">=1.0.0",
      entries: { module: "@x/bad/module" },
    }),
  );
  assert.throws(() =>
    validateModuleMeta({
      name: "ok-name",
      packageName: "@x/ok",
      version: "not-semver",
      displayName: "Ok",
      description: "desc",
      engineCompat: ">=1.0.0",
      entries: { module: "@x/ok/module" },
    }),
  );
});

test("scaffoldPlugin generates valid plugin manifest passing validateModuleMeta", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "aihot-studio-scaffold-"));
  try {
    const res = await scaffoldPlugin({
      name: "topic-radar",
      displayName: "话题雷达",
      description: "实时聚合多站热点趋势",
      outDir: tmpDir,
    });
    const raw = JSON.parse(await readFile(path.join(res.pluginDir, "module-meta.json"), "utf8")) as unknown;
    const validated = validateModuleMeta(raw);
    assert.equal(validated.name, "topic-radar");
    assert.equal(validated.displayName, "话题雷达");
    assert.equal(validated.exports.module, "topicRadarModule");
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test("Control API marketplace supports builtin modules, Git install, usage guard, and community blueprints", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "aihot-studio-market-"));
  const repoDir = path.join(tmpDir, "community-plugin-repo");

  const { app, store } = await createControlServer({
    dataDir: path.join(tmpDir, "data"),
    registryDir: path.resolve("registry/modules"),
    disableScheduler: true,
  });

  try {
    // 1. Verify all 9 built-in official modules are loaded
    const modListRes = await app.inject({ method: "GET", url: "/api/studio/v1/modules" });
    assert.equal(modListRes.statusCode, 200);
    const modNames = (modListRes.json() as { modules: Array<{ name: string; origin: string }> }).modules.map((m) => m.name);
    for (const expected of [
      "anime-calendar",
      "cve-radar",
      "distribution",
      "ev-tracker",
      "github-radar",
      "leaderboard",
      "nba",
      "policy-timeline",
      "reset-monitor",
    ]) {
      assert.ok(modNames.includes(expected), `Expected built-in module "${expected}"`);
    }

    // 2. Scaffold a plugin, commit to a temporary local Git repo, and install via file:// URL
    const scaffolded = await scaffoldPlugin({
      name: "sentiment-pulse",
      displayName: "舆情脉搏",
      description: "追踪多源情绪变化",
      outDir: tmpDir,
    });
    await execFileAsync("git", ["init", repoDir]);
    await execFileAsync("git", ["-C", repoDir, "config", "user.email", "test@example.com"]);
    await execFileAsync("git", ["-C", repoDir, "config", "user.name", "Test"]);
    const metaContent = await readFile(path.join(scaffolded.pluginDir, "module-meta.json"), "utf8");
    await writeFile(path.join(repoDir, "module-meta.json"), metaContent, "utf8");
    await execFileAsync("git", ["-C", repoDir, "add", "module-meta.json"]);
    await execFileAsync("git", ["-C", repoDir, "commit", "-m", "init plugin"]);

    const installRes = await app.inject({
      method: "POST",
      url: "/api/studio/v1/modules/install",
      payload: { mode: "git", gitUrl: `file://${repoDir}` },
    });
    assert.equal(installRes.statusCode, 201);
    const installed = (installRes.json() as { module: { name: string; origin: string } }).module;
    assert.equal(installed.name, "sentiment-pulse");
    assert.equal(installed.origin, "community");

    // 3. Create a scene enabling the community plugin -> verify uninstall is blocked (409)
    const sceneRes = await app.inject({
      method: "POST",
      url: "/api/studio/v1/scenes",
      payload: { mode: "template", sceneId: "alpha-news", domain: "alpha.example.com", name: "阿尔法早报" },
    });
    assert.equal(sceneRes.statusCode, 201);
    const draft = await store.getDraft("alpha-news");
    assert.ok(draft);
    await store.saveDraft({
      ...draft,
      revision: draft.revision + 1,
      bundle: {
        ...draft.bundle,
        manifest: { ...draft.bundle.manifest, enabledModules: ["sentiment-pulse"] },
        modules: { enabled: { "sentiment-pulse": { title: "舆情脉搏" } } },
      },
      updatedAt: new Date().toISOString(),
    });

    const blockedDel = await app.inject({ method: "DELETE", url: "/api/studio/v1/modules/sentiment-pulse" });
    assert.equal(blockedDel.statusCode, 409);

    // 4. Save scene as a community blueprint -> verify listing -> create another scene from it
    const saveBpRes = await app.inject({
      method: "POST",
      url: "/api/studio/v1/scenes/alpha-news/save-blueprint",
      payload: { blueprintId: "alpha-custom-bp", name: "阿尔法行业蓝图", description: "自定义复刻蓝图" },
    });
    assert.equal(saveBpRes.statusCode, 201);

    const bpListRes = await app.inject({ method: "GET", url: "/api/studio/v1/blueprints" });
    const bps = (bpListRes.json() as { blueprints: Array<{ id: string; origin: string }> }).blueprints;
    assert.ok(bps.some((b) => b.id === "alpha-custom-bp" && b.origin === "community"));
    assert.ok(bps.filter((b) => b.origin === "builtin").length === 14);

    const cloneBpScene = await app.inject({
      method: "POST",
      url: "/api/studio/v1/scenes",
      payload: {
        mode: "blueprint",
        blueprintId: "alpha-custom-bp",
        sceneId: "beta-news",
        domain: "beta.example.com",
        name: "贝塔早报",
      },
    });
    assert.equal(cloneBpScene.statusCode, 201);

    // 5. Detach community module from both scenes and uninstall cleanly
    for (const sid of ["alpha-news", "beta-news"]) {
      const d = await store.getDraft(sid);
      assert.ok(d);
      await store.saveDraft({
        ...d,
        revision: d.revision + 1,
        bundle: {
          ...d.bundle,
          manifest: { ...d.bundle.manifest, enabledModules: [] },
          modules: { enabled: {} },
        },
        updatedAt: new Date().toISOString(),
      });
    }
    const okDel = await app.inject({ method: "DELETE", url: "/api/studio/v1/modules/sentiment-pulse" });
    assert.equal(okDel.statusCode, 200);

    // 6. Delete community blueprint (and verify built-in cannot be deleted)
    const delBuiltin = await app.inject({ method: "DELETE", url: "/api/studio/v1/blueprints/ai-frontier" });
    assert.equal(delBuiltin.statusCode, 400);
    const delBp = await app.inject({ method: "DELETE", url: "/api/studio/v1/blueprints/alpha-custom-bp" });
    assert.equal(delBp.statusCode, 200);
  } finally {
    await app.close();
    await rm(tmpDir, { recursive: true, force: true });
  }
});
