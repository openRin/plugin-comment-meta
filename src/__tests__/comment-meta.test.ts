import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { createKernel } from "@openrin/plugin-kernel";
import {
  buildPublicCommentMetaItems,
  COMMENT_META_EXTRAS_KEY,
  COMMENT_META_PLUGIN_ID,
  COMMENT_META_SETTING_KEY,
  type CommentMetaConfig,
  DEFAULT_COMMENT_META_CONFIG,
  formatStoredIp,
  maskIpAddress,
} from "../lib/types.ts";
import { parseClientDevice } from "../lib/ua-parser.ts";
import { ensureCommentMetaTables } from "../migrations.ts";
import commentMetaServerPlugin from "../server.ts";
import commentMetaSsrPlugin from "../ssr.tsx";

function createD1FromSqlite(sqlite: Database) {
  const wrap = (sql: string, args: unknown[] = []) => ({
    bind: (...next: unknown[]) => wrap(sql, next),
    all: async () => ({ results: sqlite.prepare(sql).all(...(args as never[])) }),
    first: async () => sqlite.prepare(sql).get(...(args as never[])) ?? null,
    run: async () => {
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

function setupDb() {
  const sqlite = new Database(":memory:");
  sqlite.exec(`
    CREATE TABLE entries (id INTEGER PRIMARY KEY, password_hash TEXT);
    CREATE TABLE comments (id INTEGER PRIMARY KEY, entry_id INTEGER, status TEXT);
    CREATE TABLE site_settings (key TEXT PRIMARY KEY, value_json TEXT NOT NULL, is_public INTEGER DEFAULT 0, updated_at TEXT);
  `);
  const d1 = createD1FromSqlite(sqlite);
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
});
