import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildCockpitQuerySql } from "../apps/control-api/src/cockpit.ts";
import { buildMtSyncPayload, deriveMtSchema } from "../apps/control-api/src/multitenant-client.ts";
import { createControlServer } from "../apps/control-api/src/server.ts";

test("deriveMtSchema and buildCockpitQuerySql scope queries cleanly by schema", () => {
  assert.equal(deriveMtSchema("ai-news"), "scene_ai_news");
  const sqlDefault = buildCockpitQuerySql();
  assert.ok(!sqlDefault.includes("SET search_path"));

  const sqlScoped = buildCockpitQuerySql("scene_ai_news");
  assert.ok(sqlScoped.startsWith('SET search_path TO "scene_ai_news", public; '));

  // Unsafe schema names are ignored safely
  const sqlUnsafe = buildCockpitQuerySql('bad"; DROP TABLE x;');
  assert.ok(!sqlUnsafe.includes("SET search_path"));
});

test("Control API orchestrates multitenant host lifecycle (start, hot sync, worker toggle, stop)", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "aihot-studio-mt-"));
  const calls: Array<{ url: string; method: string; body?: Record<string, unknown> }> = [];

  const mockMtFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
    calls.push({ url, method, body });

    if (url.endsWith("/sync")) {
      return new Response(
        JSON.stringify({
          ok: true,
          sceneId: "mt-demo",
          schema: "scene_mt_demo",
          version: body?.version ?? 1,
          migrationsApplied: 0,
          sourcesSynced: 1,
          elapsedMs: 12,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (url.endsWith("/worker")) {
      return new Response(
        JSON.stringify({ ok: true, workerEnabled: Boolean(body?.enabled) }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    return new Response(JSON.stringify({ ok: true, removed: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  const { app, store } = await createControlServer({
    dataDir: tmpDir,
    registryDir: path.resolve("registry/modules"),
    disableScheduler: true,
    mtFetch: mockMtFetch,
  });

  try {
    // 1. Register a multitenant host
    const hostRes = await app.inject({
      method: "POST",
      url: "/api/studio/v1/hosts",
      payload: {
        id: "mt-local",
        label: "多租户共享节点",
        kind: "local",
        runtimeMode: "multitenant",
        mtApiUrl: "http://127.0.0.1:3100",
        mtControlToken: "tok-mt",
        mtDatabaseUrl: "postgres://aihot:aihot@127.0.0.1:5432/aihot_mt",
        scenesRoot: tmpDir,
      },
    });
    assert.equal(hostRes.statusCode, 201);

    // 2. Create a scene from blueprint
    const sceneRes = await app.inject({
      method: "POST",
      url: "/api/studio/v1/scenes",
      payload: {
        mode: "blueprint",
        blueprintId: "anime-pulse",
        sceneId: "mt-demo",
        domain: "anime.example.com",
        name: "番剧情报局",
      },
    });
    assert.equal(sceneRes.statusCode, 201);

    // Confirm sync payload builder extracts real blueprint data
    const draft = await store.getDraft("mt-demo");
    assert.ok(draft);
    const samplePayload = buildMtSyncPayload({
      sceneId: "mt-demo",
      domain: "anime.example.com",
      version: 1,
      workerEnabled: true,
      bundle: draft.bundle,
    });
    assert.ok(samplePayload.sources.length >= 4);
    assert.equal((samplePayload.site.SITE as { name: string }).name, "番剧情报局");

    // 3. Start scene on multitenant host (auto-publishes v1 & hot-syncs)
    const startRes = await app.inject({
      method: "POST",
      url: "/api/studio/v1/scenes/mt-demo/start",
      payload: { hostId: "mt-local", workerEnabled: true },
    });
    assert.equal(startRes.statusCode, 200);
    const startJson = startRes.json() as { runtimeMode: string; schema: string; autoPublished: boolean };
    assert.equal(startJson.runtimeMode, "multitenant");
    assert.equal(startJson.schema, "scene_mt_demo");
    assert.equal(startJson.autoPublished, true);

    // 4. Toggle worker with zero restart
    const workerRes = await app.inject({
      method: "POST",
      url: "/api/studio/v1/scenes/mt-demo/worker",
      payload: { enabled: false },
    });
    assert.equal(workerRes.statusCode, 200);
    assert.equal((workerRes.json() as { workerEnabled: boolean; restarted: boolean }).workerEnabled, false);
    assert.equal((workerRes.json() as { restarted: boolean }).restarted, false);

    // 5. Stop scene cleanly
    const stopRes = await app.inject({ method: "POST", url: "/api/studio/v1/scenes/mt-demo/stop" });
    assert.equal(stopRes.statusCode, 200);

    assert.ok(calls.some((c) => c.url === "http://127.0.0.1:3100/internal/mt/scenes/mt-demo/sync"));
    assert.ok(calls.some((c) => c.url === "http://127.0.0.1:3100/internal/mt/scenes/mt-demo/worker"));
    assert.ok(calls.some((c) => c.method === "DELETE" && c.url.includes("/internal/mt/scenes/mt-demo")));
  } finally {
    await app.close();
    await rm(tmpDir, { recursive: true, force: true });
  }
});
