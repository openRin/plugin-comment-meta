import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { Router } from "@openrin/contracts/router";
import { createKernel } from "@openrin/plugin-kernel";
import {
  createWriteProvenanceTracker,
  recordWriteForStatement,
  registerTableProvenance,
  resetProvenanceRegistry,
  wrapD1ForReadTrace,
} from "@openrin/server/input-provenance";
import {
  buildPublicCommentMetaItems,
  COMMENT_META_EXTRAS_KEY,
  COMMENT_META_PLUGIN_ID,
  COMMENT_META_SETTING_KEY,
  COMMENT_META_TABLE_PROVENANCE,
  type CommentMetaConfig,
  DEFAULT_COMMENT_META_CONFIG,
  formatStoredIp,
  maskIpAddress,
} from "../lib/types.ts";
import { parseClientDevice } from "../lib/ua-parser.ts";
import { ensureCommentMetaTables } from "../migrations.ts";
import { createCommentMetaRoutes } from "../server/routes.ts";
import { readCommentMetaConfig, writeCommentMetaConfig } from "../server/storage.ts";
import commentMetaServerPlugin from "../server.ts";
import commentMetaSsrPlugin from "../ssr.tsx";

const DDL_OR_WRITE_RE = /^\s*(CREATE|ALTER|DROP|PRAGMA|INSERT|UPDATE|DELETE|REPLACE)\b/i;

function createD1FromSqlite(
  sqlite: Database,
  options?: {
    executedSql?: string[];
    isReadOnly?: () => boolean;
  },
) {
  const assertWritable = (sql: string) => {
    options?.executedSql?.push(sql);
    if (options?.isReadOnly?.() && DDL_OR_WRITE_RE.test(sql)) {
      throw new Error("D1_ERROR: daily row write limit exceeded");
    }
  };
  const wrap = (sql: string, args: unknown[] = []) => ({
    bind: (...next: unknown[]) => wrap(sql, next),
    all: async () => {
      assertWritable(sql);
      return { results: sqlite.prepare(sql).all(...(args as never[])) };
    },
    first: async () => {
      assertWritable(sql);
      return sqlite.prepare(sql).get(...(args as never[])) ?? null;
    },
    run: async () => {
      assertWritable(sql);
      const info = sqlite.prepare(sql).run(...(args as never[]));
      return { meta: { changes: info.changes } };
    },
  });
  return {
    prepare: (sql: string) => wrap(sql),
    batch: async (stmts: Array<{ all: () => Promise<{ results: unknown[] }> }>) => {
      const out = [];
      for (const s of stmts) out.push(await s.all());
      return out;
    },
  };
}

function setupDb(options?: { executedSql?: string[]; isReadOnly?: () => boolean }) {
  const sqlite = new Database(":memory:");
  sqlite.exec(`
    CREATE TABLE entries (id INTEGER PRIMARY KEY, password_hash TEXT);
    CREATE TABLE comments (id INTEGER PRIMARY KEY, entry_id INTEGER, status TEXT);
    CREATE TABLE site_settings (key TEXT PRIMARY KEY, value_json TEXT NOT NULL, is_public INTEGER DEFAULT 0, updated_at TEXT);
  `);
  const d1 = createD1FromSqlite(sqlite, options);
  return { sqlite, d1 };
}

describe("plugin-comment-meta", () => {
  test("parses Client Hints and User-Agent without regex backtracking", () => {
    expect(
      parseClientDevice({
        headers: {
          "sec-ch-ua-platform": '"macOS"',
          "sec-ch-ua": '"Google Chrome";v="130", "Chromium";v="130"',
          "user-agent": "Mozilla/5.0",
        },
      }),
    ).toEqual({ os: "macOS", browser: "Chrome" });

    expect(
      parseClientDevice({
        headers: {
          "user-agent":
            "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1",
        },
      }),
    ).toEqual({ os: "iOS", browser: "Safari" });

    expect(
      parseClientDevice({
        headers: {
          "user-agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36 Edg/130.0",
        },
      }),
    ).toEqual({ os: "Windows", browser: "Edge" });

    expect(
      parseClientDevice({
        headers: {
          "user-agent": "Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0",
        },
      }),
    ).toEqual({ os: "Linux", browser: "Firefox" });
  });

  test("masks IPv4 /24, IPv4-mapped IPv6, and IPv6 /48 cleanly", () => {
    expect(maskIpAddress("203.0.113.45")).toBe("203.0.113.*");
    expect(maskIpAddress("::ffff:198.51.100.9")).toBe("198.51.100.*");
    expect(maskIpAddress("0:0:0:0:0:ffff:203.0.113.45")).toBe("203.0.113.*");
    expect(maskIpAddress("::ffff:cb00:710a")).toBe("203.0.113.*");
    expect(maskIpAddress("::198.51.100.9")).toBe("198.51.100.*");
    expect(maskIpAddress("2001:0db8:85a3:0000:0000:8a2e:0370:7334")).toBe("2001:db8:85a3::*");
    expect(maskIpAddress("2001:db8::1234:5678")).toBe("2001:db8:0::*");
    expect(maskIpAddress("fe80::1234:5678")).toBe("fe80:0:0::*");
    expect(maskIpAddress("203.0.113.45:12345")).toBeNull();
    expect(maskIpAddress("999.0.0.1")).toBeNull();
    expect(maskIpAddress("anon")).toBeNull();
    expect(formatStoredIp("203.0.113.45", "off")).toBeNull();
    expect(formatStoredIp("203.0.113.45", "masked")).toBe("203.0.113.*");
    expect(formatStoredIp("203.0.113.45", "full")).toBe("203.0.113.45");
  });

  test("public items never include IP and obey location granularity", () => {
    const row = { os: "macOS", browser: "Chrome", country: "JP", region: "Tokyo", city: "Shibuya" };
    expect(
      buildPublicCommentMetaItems(row, {
        ...DEFAULT_COMMENT_META_CONFIG,
        locationGranularity: "off",
      }),
    ).toEqual([
      { key: "os", label: "macOS" },
      { key: "browser", label: "Chrome" },
    ]);
    expect(
      buildPublicCommentMetaItems(row, {
        ...DEFAULT_COMMENT_META_CONFIG,
        locationGranularity: "country",
        showBrowser: false,
      }),
    ).toEqual([
      { key: "geo", label: "JP", title: "JP" },
      { key: "os", label: "macOS" },
    ]);
    expect(
      buildPublicCommentMetaItems(row, {
        ...DEFAULT_COMMENT_META_CONFIG,
        locationGranularity: "region",
        showBrowser: false,
      }),
    ).toEqual([
      { key: "geo", label: "Tokyo, JP", title: "JP · Tokyo" },
      { key: "os", label: "macOS" },
    ]);
  });

  test("lifecycle hooks capture public-only meta, separate admin IP, chunk >80 IDs, and clean up on delete", async () => {
    const { sqlite, d1 } = setupDb();
    await ensureCommentMetaTables(d1 as never);
    sqlite.prepare("INSERT INTO entries (id, password_hash) VALUES (10, NULL)").run();
    sqlite
      .prepare(
        "INSERT INTO comments (id, entry_id, status) VALUES (1, 10, 'approved'), (2, 10, 'approved')",
      )
      .run();
    const cfg: CommentMetaConfig = {
      locationGranularity: "city",
      showOs: true,
      showBrowser: true,
      adminIpMode: "masked",
    };
    sqlite
      .prepare("INSERT INTO site_settings (key, value_json, is_public) VALUES (?, ?, 0)")
      .run(COMMENT_META_SETTING_KEY, JSON.stringify(cfg));

    const kernel = createKernel();
    kernel.provide("db", { raw: d1 } as never);
    kernel.provide("router", {
      route: () => () => {},
      use: () => () => {},
      lazy: () => () => {},
    } as never);
    await kernel.mount(COMMENT_META_PLUGIN_ID, commentMetaServerPlugin);

    // Admin self-created comment must be skipped
    await kernel.events.parallel("comment:after-create", {
      db: d1 as never,
      commentId: 2,
      source: "admin",
      request: { ip: "10.0.0.1", headers: { "user-agent": "Chrome/130" }, header: () => undefined },
    });
    expect(
      sqlite.prepare("SELECT * FROM comment_client_meta WHERE comment_id = 2").get(),
    ).toBeNull();

    // Public comment captures geo/OS/browser + masked IP, but comment.meta NEVER has IP
    const commentObj: {
      id: number;
      meta?: Array<{ key?: string; label: string; title?: string }>;
    } = {
      id: 1,
    };
    await kernel.events.parallel("comment:after-create", {
      db: d1 as never,
      commentId: 1,
      source: "public",
      comment: commentObj,
      request: {
        ip: "203.0.113.88",
        headers: {
          "sec-ch-ua-platform": '"macOS"',
          "sec-ch-ua": '"Google Chrome";v="130"',
        } as Record<string, string>,
        cf: { country: "SG", region: "Central", city: "Singapore" },
        header(name: string) {
          return (this.headers as Record<string, string>)[name.toLowerCase()];
        },
      },
    });
    expect(commentObj.meta).toEqual([
      { key: "geo", label: "Singapore, SG", title: "SG · Central · Singapore" },
      { key: "os", label: "macOS" },
      { key: "browser", label: "Chrome" },
    ]);
    expect(JSON.stringify(commentObj.meta)).not.toContain("203.0.113");

    // Public hydrate omits ip_display completely
    const pubStmts: unknown[] = [];
    const pubAppliers: Array<
      (
        res: ReadonlyArray<{ results?: unknown[] }>,
        off: number,
        items: Array<Record<string, unknown>>,
      ) => number
    > = [];
    await kernel.events.serial("comments:hydrate-batch-plan", {
      db: d1 as never,
      scope: "public",
      commentIds: Array.from({ length: 120 }, (_, i) => i + 1),
      statements: pubStmts,
      applyResults: pubAppliers,
    });
    expect(pubStmts.length).toBe(3); // 1 settings + 2 chunks
    const pubRes = await d1.batch(pubStmts as never);
    const pubItems: Array<Record<string, unknown>> = [{ id: 1 }];
    pubAppliers[0]!(pubRes, 0, pubItems);
    expect(pubItems[0]?.pluginMeta).toBeUndefined();
    expect(JSON.stringify(pubItems[0]?.meta)).not.toContain("203.0.113");

    // Admin hydrate includes masked ipDisplay inside pluginMeta["comment-meta"]
    const admStmts: unknown[] = [];
    const admAppliers: Array<
      (
        res: ReadonlyArray<{ results?: unknown[] }>,
        off: number,
        items: Array<Record<string, unknown>>,
      ) => number
    > = [];
    await kernel.events.serial("comments:hydrate-batch-plan", {
      db: d1 as never,
      scope: "admin",
      commentIds: [1],
      statements: admStmts,
      applyResults: admAppliers,
    });
    const admRes = await d1.batch(admStmts as never);
    const admItems: Array<Record<string, unknown>> = [{ id: 1 }];
    admAppliers[0]!(admRes, 0, admItems);
    const adminMeta = (admItems[0]?.pluginMeta as Record<string, unknown> | undefined)?.[
      COMMENT_META_PLUGIN_ID
    ] as { ipDisplay?: string | null } | undefined;
    expect(adminMeta?.ipDisplay).toBe("203.0.113.*");

    // SSR batch never selects ip_display and populates extras.commentMetaById
    let ssrBatchFn:
      | ((ctx: { db: typeof d1; params: Record<string, unknown> }) => {
          statements: unknown[];
          parse: (
            res: ReadonlyArray<{ results?: unknown[] }>,
            state: Record<string, unknown>,
          ) => void;
        } | null)
      | undefined;
    const ssrKernel = createKernel();
    ssrKernel.provide("ssr", {
      extendPageBatch: (_page: string, fn: typeof ssrBatchFn) => {
        ssrBatchFn = fn;
        return () => {};
      },
      addSlot: () => () => {},
    } as never);
    await ssrKernel.mount(COMMENT_META_PLUGIN_ID, commentMetaSsrPlugin);
    const plan = ssrBatchFn!({
      db: d1,
      params: { subQuery: "10", bindArgs: [] },
    })!;
    const ssrRes = await d1.batch(plan.statements as never);
    const state: Record<string, unknown> = {};
    plan.parse(ssrRes, state);
    const extras = state.extras as Record<string, Record<number, unknown>>;
    expect(extras[COMMENT_META_EXTRAS_KEY]?.[1]).toEqual([
      { key: "geo", label: "Singapore, SG", title: "SG · Central · Singapore" },
      { key: "os", label: "macOS" },
      { key: "browser", label: "Chrome" },
    ]);
    expect(JSON.stringify(extras)).not.toContain("203.0.113");

    // Delete cleans up metadata row
    await kernel.events.parallel("comment:after-delete", { db: d1 as never, commentId: 1 });
    const remaining = sqlite.prepare("SELECT COUNT(*) AS c FROM comment_client_meta").get() as {
      c: number;
    };
    expect(remaining.c).toBe(0);
  });

  test("comments:hydrate-batch-plan executes zero DDL/writes when table exists and caches sqlite_master check", async () => {
    const executedSql: string[] = [];
    const { sqlite, d1 } = setupDb({
      executedSql,
      isReadOnly: () => true,
    });
    sqlite.exec(`
      CREATE TABLE comment_client_meta (
        comment_id INTEGER PRIMARY KEY NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
        os TEXT,
        browser TEXT,
        country TEXT,
        region TEXT,
        city TEXT,
        ip_display TEXT,
        created_at TEXT NOT NULL
      );
      INSERT INTO entries (id, password_hash) VALUES (10, NULL);
      INSERT INTO comments (id, entry_id, status) VALUES (1, 10, 'approved');
      INSERT INTO comment_client_meta (comment_id, os, browser, country, region, city, ip_display, created_at)
      VALUES (1, 'macOS', 'Chrome', 'JP', 'Tokyo', 'Shibuya', '203.0.113.*', '2026-01-01T00:00:00.000Z');
    `);

    const kernel = createKernel();
    kernel.provide("db", { raw: d1 } as never);
    kernel.provide("router", {
      route: () => () => {},
      use: () => () => {},
      lazy: () => () => {},
    } as never);
    await kernel.mount(COMMENT_META_PLUGIN_ID, commentMetaServerPlugin);

    type Applier = (
      res: ReadonlyArray<{ results?: unknown[] }>,
      off: number,
      items: Array<Record<string, unknown>>,
    ) => number;

    const stmts1: unknown[] = [];
    const appliers1: Applier[] = [];
    const stmts2: unknown[] = [];
    const appliers2: Applier[] = [];

    // Concurrent calls on an uncached DB coalesce to a single sqlite_master query and 0 DDL/writes.
    await Promise.all([
      kernel.events.serial("comments:hydrate-batch-plan", {
        db: d1 as never,
        scope: "public",
        commentIds: [1],
        statements: stmts1,
        applyResults: appliers1,
      }),
      kernel.events.serial("comments:hydrate-batch-plan", {
        db: d1 as never,
        scope: "public",
        commentIds: [1],
        statements: stmts2,
        applyResults: appliers2,
      }),
    ]);

    expect(executedSql.filter((sql) => DDL_OR_WRITE_RE.test(sql))).toEqual([]);
    expect(executedSql.filter((sql) => sql.includes("sqlite_master")).length).toBe(1);
    expect(stmts1.length).toBe(2);
    expect(stmts2.length).toBe(2);

    const res1 = await d1.batch(stmts1 as never);
    const items1: Array<Record<string, unknown>> = [{ id: 1 }];
    appliers1[0]!(res1, 0, items1);
    expect(items1[0]?.meta).toEqual([
      { key: "geo", label: "Shibuya, JP", title: "JP · Tokyo · Shibuya" },
      { key: "os", label: "macOS" },
      { key: "browser", label: "Chrome" },
    ]);

    // Subsequent read on cached DB executes 0 sqlite_master queries and 0 DDL/writes.
    const sqlCountBeforeCachedRead = executedSql.length;
    const stmts3: unknown[] = [];
    const appliers3: Applier[] = [];
    await kernel.events.serial("comments:hydrate-batch-plan", {
      db: d1 as never,
      scope: "public",
      commentIds: [1],
      statements: stmts3,
      applyResults: appliers3,
    });

    expect(executedSql.slice(sqlCountBeforeCachedRead)).toEqual([]);
    const res3 = await d1.batch(stmts3 as never);
    const items3: Array<Record<string, unknown>> = [{ id: 1 }];
    appliers3[0]!(res3, 0, items3);
    expect(items3[0]?.meta).toEqual([
      { key: "geo", label: "Shibuya, JP", title: "JP · Tokyo · Shibuya" },
      { key: "os", label: "macOS" },
      { key: "browser", label: "Chrome" },
    ]);
  });

  test("comments:hydrate-batch-plan executes zero DDL on unmigrated DB and hydrates once write creates table", async () => {
    let readOnly = true;
    const executedSql: string[] = [];
    const { sqlite, d1 } = setupDb({
      executedSql,
      isReadOnly: () => readOnly,
    });
    sqlite.exec(`
      INSERT INTO entries (id, password_hash) VALUES (10, NULL);
      INSERT INTO comments (id, entry_id, status) VALUES (1, 10, 'approved');
    `);

    const kernel = createKernel();
    kernel.provide("db", { raw: d1 } as never);
    kernel.provide("router", {
      route: () => () => {},
      use: () => () => {},
      lazy: () => () => {},
    } as never);
    await kernel.mount(COMMENT_META_PLUGIN_ID, commentMetaServerPlugin);

    // Table does not exist yet: read path must execute 0 DDL and return cleanly.
    const unmigratedStmts: unknown[] = [];
    const unmigratedAppliers: Array<
      (
        res: ReadonlyArray<{ results?: unknown[] }>,
        off: number,
        items: Array<Record<string, unknown>>,
      ) => number
    > = [];
    await kernel.events.serial("comments:hydrate-batch-plan", {
      db: d1 as never,
      scope: "public",
      commentIds: [1],
      statements: unmigratedStmts,
      applyResults: unmigratedAppliers,
    });
    expect(unmigratedStmts).toEqual([]);
    expect(unmigratedAppliers).toEqual([]);
    expect(executedSql.filter((sql) => DDL_OR_WRITE_RE.test(sql))).toEqual([]);

    // Write path creates comment_client_meta via ensureCommentMetaTables and marks DB present.
    readOnly = false;
    await kernel.events.parallel("comment:after-create", {
      db: d1 as never,
      commentId: 1,
      source: "public",
      request: {
        ip: "203.0.113.88",
        headers: {
          "sec-ch-ua-platform": '"macOS"',
          "sec-ch-ua": '"Google Chrome";v="130"',
        } as Record<string, string>,
        cf: { country: "JP", region: "Tokyo", city: "Shibuya" },
        header(name: string) {
          return (this.headers as Record<string, string>)[name.toLowerCase()];
        },
      },
    });

    // Switch back to read-only guard: hydrate-batch-plan must execute 0 DDL, 0 sqlite_master, and hydrate meta.
    readOnly = true;
    const sqlCountBeforeRead = executedSql.length;
    const migratedStmts: unknown[] = [];
    const migratedAppliers: Array<
      (
        res: ReadonlyArray<{ results?: unknown[] }>,
        off: number,
        items: Array<Record<string, unknown>>,
      ) => number
    > = [];
    await kernel.events.serial("comments:hydrate-batch-plan", {
      db: d1 as never,
      scope: "public",
      commentIds: [1],
      statements: migratedStmts,
      applyResults: migratedAppliers,
    });

    expect(executedSql.slice(sqlCountBeforeRead)).toEqual([]);
    expect(migratedStmts.length).toBe(2);
    const res = await d1.batch(migratedStmts as never);
    const items: Array<Record<string, unknown>> = [{ id: 1 }];
    migratedAppliers[0]!(res, 0, items);
    expect(items[0]?.meta).toEqual([
      { key: "geo", label: "Shibuya, JP", title: "JP · Tokyo · Shibuya" },
      { key: "os", label: "macOS" },
      { key: "browser", label: "Chrome" },
    ]);
  });

  test("writeCommentMetaConfig skips D1 write and cache.epoch bump when JSON is unchanged", async () => {
    const executedSql: string[] = [];
    const { sqlite, d1 } = setupDb({ executedSql });
    const initial: CommentMetaConfig = {
      locationGranularity: "region",
      showOs: true,
      showBrowser: false,
      adminIpMode: "off",
    };

    await writeCommentMetaConfig(d1 as never, initial);
    const writesAfterFirst = executedSql.filter((sql) => DDL_OR_WRITE_RE.test(sql)).length;
    expect(writesAfterFirst).toBe(2); // site_settings upsert + cache.epoch bump

    const epochBefore = sqlite
      .prepare("SELECT value_json FROM site_settings WHERE key = 'cache.epoch'")
      .get() as { value_json: string } | null;

    // Saving identical config (even with different key order) must be a no-op.
    const sqlCountBeforeNoop = executedSql.length;
    await writeCommentMetaConfig(d1 as never, {
      adminIpMode: "off",
      showBrowser: false,
      showOs: true,
      locationGranularity: "region",
    });
    expect(
      executedSql.slice(sqlCountBeforeNoop).filter((sql) => DDL_OR_WRITE_RE.test(sql)),
    ).toEqual([]);
    const epochAfterNoop = sqlite
      .prepare("SELECT value_json FROM site_settings WHERE key = 'cache.epoch'")
      .get() as { value_json: string } | null;
    expect(epochAfterNoop?.value_json).toBe(epochBefore?.value_json);

    // Changing a field writes and bumps cache.epoch.
    const sqlCountBeforeUpdate = executedSql.length;
    await writeCommentMetaConfig(d1 as never, { ...initial, showBrowser: true });
    expect(
      executedSql.slice(sqlCountBeforeUpdate).filter((sql) => DDL_OR_WRITE_RE.test(sql)).length,
    ).toBe(2);
  });

  test("server and SSR register matching table provenance rules and trace config fields", async () => {
    const serverRules: unknown[] = [];
    const ssrRules: unknown[] = [];

    const kernel = createKernel();
    const { sqlite, d1 } = setupDb();
    await ensureCommentMetaTables(d1 as never);
    sqlite.prepare("INSERT INTO entries (id, password_hash) VALUES (10, NULL)").run();
    sqlite.prepare("INSERT INTO comments (id, entry_id, status) VALUES (1, 10, 'approved')").run();
    sqlite
      .prepare(
        "INSERT INTO comment_client_meta (comment_id, os, browser, country, region, city, ip_display, created_at) VALUES (1, 'macOS', 'Chrome', 'JP', 'Tokyo', 'Shibuya', '203.0.113.*', '2026-01-01T00:00:00.000Z')",
      )
      .run();
    sqlite
      .prepare("INSERT INTO site_settings (key, value_json, is_public) VALUES (?, ?, 0)")
      .run(COMMENT_META_SETTING_KEY, JSON.stringify(DEFAULT_COMMENT_META_CONFIG));

    kernel.provide("db", { raw: d1 } as never);
    kernel.provide("router", {
      route: () => () => {},
      use: () => () => {},
      lazy: () => () => {},
    } as never);
    kernel.provide("cache", {
      invalidateIsolate: () => {},
      registerTableProvenance: (rule: unknown) => {
        serverRules.push(rule);
        return () => {};
      },
    } as never);
    await kernel.mount(COMMENT_META_PLUGIN_ID, commentMetaServerPlugin);

    expect(serverRules).toEqual([COMMENT_META_TABLE_PROVENANCE]);
    expect(COMMENT_META_TABLE_PROVENANCE.publicColumns).toEqual([
      "os",
      "browser",
      "country",
      "region",
      "city",
    ]);

    // Updating only ip_display (e.g. POST /purge-ips) must not invalidate public provenance tags.
    resetProvenanceRegistry();
    const disposeRule = registerTableProvenance(COMMENT_META_TABLE_PROVENANCE);
    try {
      const tracker = createWriteProvenanceTracker();
      recordWriteForStatement(
        "UPDATE comment_client_meta SET ip_display = NULL WHERE ip_display IS NOT NULL",
        [],
        null,
        tracker,
      );
      expect([...tracker.mutatedTags]).toEqual([]);
      expect([...tracker.structuralTables]).toEqual([]);
    } finally {
      disposeRule();
      resetProvenanceRegistry();
    }

    // SSR plugin registers matching provenance rule when optional cache service is present.
    let ssrBatchFn:
      | ((ctx: { db: unknown; params: Record<string, unknown> }) => {
          statements: unknown[];
          parse: (
            res: ReadonlyArray<{ results?: unknown[] }>,
            state: Record<string, unknown>,
          ) => void;
        } | null)
      | undefined;
    const ssrKernel = createKernel();
    ssrKernel.provide("ssr", {
      extendPageBatch: (_page: string, fn: typeof ssrBatchFn) => {
        ssrBatchFn = fn;
        return () => {};
      },
      addSlot: () => () => {},
    } as never);
    ssrKernel.provide("cache", {
      invalidateIsolate: () => {},
      registerTableProvenance: (rule: unknown) => {
        ssrRules.push(rule);
        return () => {};
      },
    } as never);
    await ssrKernel.mount(COMMENT_META_PLUGIN_ID, commentMetaSsrPlugin);
    expect(ssrRules).toEqual([COMMENT_META_TABLE_PROVENANCE]);

    // Field-level tracing replaces coarse setting:comment_meta.config with accessed fields.
    const deps = new Set<string>();
    const tracedDb = wrapD1ForReadTrace(d1 as unknown as D1Database, deps);
    const cfg = await readCommentMetaConfig(tracedDb as never);
    expect(cfg.locationGranularity).toBe("city");
    expect(deps.has(`setting:${COMMENT_META_SETTING_KEY}`)).toBe(false);
    expect(deps.has(`setting:${COMMENT_META_SETTING_KEY}.locationGranularity`)).toBe(true);
    expect(deps.has(`setting:${COMMENT_META_SETTING_KEY}.adminIpMode`)).toBe(false);

    const ssrDeps = new Set<string>();
    const tracedSsrDb = wrapD1ForReadTrace(d1 as unknown as D1Database, ssrDeps);
    const plan = ssrBatchFn!({
      db: tracedSsrDb,
      params: { subQuery: "10", bindArgs: [] },
    })!;
    const ssrRes = await tracedSsrDb.batch(plan.statements as never);
    plan.parse(ssrRes, {});
    expect(ssrDeps.has(`setting:${COMMENT_META_SETTING_KEY}`)).toBe(false);
    expect(ssrDeps.has(`setting:${COMMENT_META_SETTING_KEY}.locationGranularity`)).toBe(true);
    expect(ssrDeps.has(`setting:${COMMENT_META_SETTING_KEY}.showOs`)).toBe(true);
    expect(ssrDeps.has(`setting:${COMMENT_META_SETTING_KEY}.showBrowser`)).toBe(true);
    expect(ssrDeps.has(`setting:${COMMENT_META_SETTING_KEY}.adminIpMode`)).toBe(false);
  });

  test("degrades cleanly on D1 quota/read-only errors for admin routes and comment:after-create", async () => {
    let readOnly = false;
    const { sqlite, d1 } = setupDb({ isReadOnly: () => readOnly });
    await ensureCommentMetaTables(d1 as never);
    sqlite.prepare("INSERT INTO entries (id, password_hash) VALUES (10, NULL)").run();
    sqlite.prepare("INSERT INTO comments (id, entry_id, status) VALUES (1, 10, 'approved')").run();

    // Admin routes return 503 with X-Rin-Degraded: d1-write-quota on D1 write quota error.
    const app = new Router();
    app.use("*", async (c, next) => {
      c.set("rawDb", d1);
      c.set("user", { id: 1, role: "admin" });
      await next();
    });
    app.route("/v1/admin/comment-meta", createCommentMetaRoutes() as never);

    readOnly = true;
    const putRes = await app.request("/v1/admin/comment-meta/config", {
      method: "PUT",
      headers: { "Content-Type": "application/json", "Accept-Language": "en" },
      body: JSON.stringify({
        locationGranularity: "country",
        showOs: true,
        showBrowser: true,
        adminIpMode: "off",
      }),
    });
    expect(putRes.status).toBe(503);
    expect(putRes.headers.get("X-Rin-Degraded")).toBe("d1-write-quota");
    expect(putRes.headers.get("X-Rin-Skip-D1-Bookmark")).toBe("1");

    const purgeRes = await app.request("/v1/admin/comment-meta/purge-ips", {
      method: "POST",
      headers: { "Accept-Language": "en" },
    });
    expect(purgeRes.status).toBe(503);
    expect(purgeRes.headers.get("X-Rin-Degraded")).toBe("d1-write-quota");
    expect(purgeRes.headers.get("X-Rin-Skip-D1-Bookmark")).toBe("1");

    // comment:after-create logs warning and never crashes comment creation.
    const kernel = createKernel();
    kernel.provide("db", { raw: d1 } as never);
    kernel.provide("router", {
      route: () => () => {},
      use: () => () => {},
      lazy: () => () => {},
    } as never);
    await kernel.mount(COMMENT_META_PLUGIN_ID, commentMetaServerPlugin);

    const origWarn = console.warn;
    const warnings: unknown[][] = [];
    console.warn = (...args: unknown[]) => {
      warnings.push(args);
    };
    try {
      await expect(
        kernel.events.parallel("comment:after-create", {
          db: d1 as never,
          commentId: 1,
          source: "public",
          request: {
            ip: "203.0.113.88",
            headers: {
              "sec-ch-ua-platform": '"macOS"',
              "sec-ch-ua": '"Google Chrome";v="130"',
            } as Record<string, string>,
            cf: { country: "JP", region: "Tokyo", city: "Shibuya" },
            header(name: string) {
              return (this.headers as Record<string, string>)[name.toLowerCase()];
            },
          },
        }),
      ).resolves.toBeUndefined();
      expect(warnings.length).toBeGreaterThan(0);
    } finally {
      console.warn = origWarn;
    }
  });

  test("comment:after-delete and comment:after-batch skip missing table with zero DDL and degrade on D1 quota errors", async () => {
    // Missing table: 0 DDL / 0 writes
    const missingSql: string[] = [];
    const { d1: missingDb } = setupDb({
      executedSql: missingSql,
      isReadOnly: () => true,
    });
    const missingKernel = createKernel();
    missingKernel.provide("db", { raw: missingDb } as never);
    missingKernel.provide("router", {
      route: () => () => {},
      use: () => () => {},
      lazy: () => () => {},
    } as never);
    await missingKernel.mount(COMMENT_META_PLUGIN_ID, commentMetaServerPlugin);

    await expect(
      missingKernel.events.parallel("comment:after-delete", {
        db: missingDb as never,
        commentId: 1,
      }),
    ).resolves.toBeUndefined();
    await expect(
      missingKernel.events.parallel("comment:after-batch", {
        db: missingDb as never,
        action: "delete",
        commentIds: [1, 2, 3],
      }),
    ).resolves.toBeUndefined();
    expect(missingSql.filter((sql) => DDL_OR_WRITE_RE.test(sql))).toEqual([]);

    // Existing table + D1 write quota error: logs warning and does not throw
    let readOnly = false;
    const { sqlite, d1: quotaDb } = setupDb({ isReadOnly: () => readOnly });
    await ensureCommentMetaTables(quotaDb as never);
    sqlite.prepare("INSERT INTO entries (id, password_hash) VALUES (10, NULL)").run();
    sqlite.prepare("INSERT INTO comments (id, entry_id, status) VALUES (1, 10, 'approved')").run();
    readOnly = true;

    const quotaKernel = createKernel();
    quotaKernel.provide("db", { raw: quotaDb } as never);
    quotaKernel.provide("router", {
      route: () => () => {},
      use: () => () => {},
      lazy: () => () => {},
    } as never);
    await quotaKernel.mount(COMMENT_META_PLUGIN_ID, commentMetaServerPlugin);

    const origWarn = console.warn;
    const warnings: unknown[][] = [];
    console.warn = (...args: unknown[]) => {
      warnings.push(args);
    };
    try {
      await expect(
        quotaKernel.events.parallel("comment:after-delete", {
          db: quotaDb as never,
          commentId: 1,
        }),
      ).resolves.toBeUndefined();
      await expect(
        quotaKernel.events.parallel("comment:after-batch", {
          db: quotaDb as never,
          action: "delete",
          commentIds: [1, 2],
        }),
      ).resolves.toBeUndefined();
      expect(warnings.length).toBe(2);
    } finally {
      console.warn = origWarn;
    }
  });

  test("GET /config returns default config when site_settings table is missing", async () => {
    const emptySqlite = new Database(":memory:");
    const emptyD1 = createD1FromSqlite(emptySqlite);

    const app = new Router();
    app.use("*", async (c, next) => {
      c.set("rawDb", emptyD1);
      c.set("user", { id: 1, role: "admin" });
      await next();
    });
    app.route("/v1/admin/comment-meta", createCommentMetaRoutes() as never);

    const res = await app.request("/v1/admin/comment-meta/config", {
      method: "GET",
      headers: { "Accept-Language": "en" },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(DEFAULT_COMMENT_META_CONFIG);
  });

  test("per-request wrapped D1 sessions issue at most one sqlite_master RTT per mount and reset on dropped table", async () => {
    const executedSql: string[] = [];
    const { sqlite, d1 } = setupDb({ executedSql });
    sqlite.exec(`
      CREATE TABLE comment_client_meta (
        comment_id INTEGER PRIMARY KEY NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
        os TEXT,
        browser TEXT,
        country TEXT,
        region TEXT,
        city TEXT,
        ip_display TEXT,
        created_at TEXT NOT NULL
      );
      INSERT INTO entries (id, password_hash) VALUES (10, NULL);
      INSERT INTO comments (id, entry_id, status) VALUES (1, 10, 'approved'), (2, 10, 'approved');
      INSERT INTO comment_client_meta (comment_id, os, browser, country, region, city, ip_display, created_at)
      VALUES (1, 'macOS', 'Chrome', 'JP', 'Tokyo', 'Shibuya', '203.0.113.*', '2026-01-01T00:00:00.000Z');
    `);

    const wrapSession = () => ({
      prepare: (sql: string) => d1.prepare(sql),
      batch: (stmts: Array<{ all: () => Promise<{ results: unknown[] }> }>) => d1.batch(stmts),
    });

    const kernel = createKernel();
    kernel.provide("db", { raw: d1 } as never);
    kernel.provide("router", {
      route: () => () => {},
      use: () => () => {},
      lazy: () => () => {},
    } as never);
    await kernel.mount(COMMENT_META_PLUGIN_ID, commentMetaServerPlugin);

    // Concurrent calls with distinct wrapper objects coalesce to a single sqlite_master query.
    await Promise.all([
      kernel.events.serial("comments:hydrate-batch-plan", {
        db: wrapSession() as never,
        scope: "public",
        commentIds: [1],
        statements: [],
        applyResults: [],
      }),
      kernel.events.serial("comments:hydrate-batch-plan", {
        db: wrapSession() as never,
        scope: "public",
        commentIds: [1],
        statements: [],
        applyResults: [],
      }),
    ]);
    expect(executedSql.filter((sql) => sql.includes("sqlite_master")).length).toBe(1);

    // Subsequent wrapped sessions for hydrate, delete, and batch delete execute 0 sqlite_master queries.
    const stmts: unknown[] = [];
    await kernel.events.serial("comments:hydrate-batch-plan", {
      db: wrapSession() as never,
      scope: "public",
      commentIds: [1],
      statements: stmts,
      applyResults: [],
    });
    expect(stmts.length).toBe(2);

    await kernel.events.parallel("comment:after-delete", {
      db: wrapSession() as never,
      commentId: 1,
    });
    await kernel.events.parallel("comment:after-batch", {
      db: wrapSession() as never,
      action: "delete",
      commentIds: [2],
    });
    expect(executedSql.filter((sql) => sql.includes("sqlite_master")).length).toBe(1);

    // If the table is dropped later, delete catches missing schema and resets the probe.
    sqlite.exec("DROP TABLE comment_client_meta");
    await expect(
      kernel.events.parallel("comment:after-delete", {
        db: wrapSession() as never,
        commentId: 1,
      }),
    ).resolves.toBeUndefined();

    const afterDropStmts: unknown[] = [];
    await kernel.events.serial("comments:hydrate-batch-plan", {
      db: wrapSession() as never,
      scope: "public",
      commentIds: [1],
      statements: afterDropStmts,
      applyResults: [],
    });
    expect(afterDropStmts).toEqual([]);
    expect(executedSql.filter((sql) => sql.includes("sqlite_master")).length).toBe(2);
  });

  test("writeCommentMetaConfig handles missing site_settings on pre-read and propagates non-schema errors", async () => {
    const nextConfig: CommentMetaConfig = {
      locationGranularity: "country",
      showOs: true,
      showBrowser: false,
      adminIpMode: "masked",
    };

    // Pre-read throws missing site_settings (e.g. race before table creation): falls through to upsert.
    const { sqlite, d1 } = setupDb();
    let batchCalls = 0;
    const racingDb = {
      prepare(sql: string) {
        const stmt = d1.prepare(sql);
        if (sql.startsWith("SELECT value_json FROM site_settings")) {
          return {
            bind: (...args: unknown[]) => ({
              ...stmt.bind(...args),
              first: async () => {
                throw new Error("D1_ERROR: no such table: main.site_settings");
              },
            }),
          };
        }
        return stmt;
      },
      batch: async (stmts: Array<{ all: () => Promise<{ results: unknown[] }> }>) => {
        batchCalls += 1;
        return d1.batch(stmts);
      },
    };
    const saved = await writeCommentMetaConfig(racingDb as never, nextConfig);
    expect(saved).toEqual(nextConfig);
    expect(batchCalls).toBe(1);
    const stored = sqlite
      .prepare("SELECT value_json FROM site_settings WHERE key = ?")
      .get(COMMENT_META_SETTING_KEY) as { value_json: string } | null;
    expect(JSON.parse(stored?.value_json ?? "{}")).toEqual(nextConfig);

    // Genuinely missing site_settings on both read and write still rejects (no silent data loss).
    const emptySqlite = new Database(":memory:");
    const emptyD1 = createD1FromSqlite(emptySqlite);
    await expect(writeCommentMetaConfig(emptyD1 as never, nextConfig)).rejects.toThrow(
      /no such table:\s*site_settings/i,
    );

    // Non-schema error on pre-read propagates immediately without attempting upsert.
    let errorBatchCalls = 0;
    const failingDb = {
      prepare: () => ({
        bind: () => ({
          first: async () => {
            throw new Error("D1_ERROR: connection reset");
          },
        }),
      }),
      batch: async () => {
        errorBatchCalls += 1;
        return [];
      },
    };
    await expect(writeCommentMetaConfig(failingDb as never, nextConfig)).rejects.toThrow(
      "D1_ERROR: connection reset",
    );
    expect(errorBatchCalls).toBe(0);

    // Missing unrelated table error on pre-read also propagates without attempting upsert.
    const otherTableDb = {
      prepare: () => ({
        bind: () => ({
          first: async () => {
            throw new Error("no such table: unrelated_table");
          },
        }),
      }),
      batch: async () => {
        errorBatchCalls += 1;
        return [];
      },
    };
    await expect(writeCommentMetaConfig(otherTableDb as never, nextConfig)).rejects.toThrow(
      "no such table: unrelated_table",
    );
    expect(errorBatchCalls).toBe(0);
  });
});
