import type { RinD1Database } from "@openrin/contracts";
import type { PluginMigration } from "@openrin/plugin-kernel/server";

const INIT_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS comment_client_meta (
  comment_id INTEGER PRIMARY KEY NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
  os TEXT,
  browser TEXT,
  country TEXT,
  region TEXT,
  city TEXT,
  ip_display TEXT,
  created_at TEXT NOT NULL
)`,
] as const;

export const COMMENT_META_OWNED_TABLES = ["comment_client_meta"] as const;

export const COMMENT_META_MIGRATIONS: readonly PluginMigration[] = [
  {
    name: "0001_init_comment_meta",
    ownedTables: COMMENT_META_OWNED_TABLES,
    sql: `${INIT_STATEMENTS.join(";\n")};`,
  },
];

const ensuredDbs = new WeakSet<object>();
const inFlightEnsures = new WeakMap<object, Promise<void>>();

async function runEnsure(db: RinD1Database): Promise<void> {
  if (typeof db.batch === "function") {
    await db.batch(INIT_STATEMENTS.map((sql) => db.prepare(sql)));
  } else {
    for (const sql of INIT_STATEMENTS) {
      await db.prepare(sql).run();
    }
  }
  ensuredDbs.add(db);
}

export async function ensureCommentMetaTables(db: RinD1Database): Promise<void> {
  if (ensuredDbs.has(db)) return;
  const existing = inFlightEnsures.get(db);
  if (existing) return existing;
  const task = runEnsure(db).finally(() => {
    inFlightEnsures.delete(db);
  });
  inFlightEnsures.set(db, task);
  return task;
}

/**
 * Checks whether `comment_client_meta` exists using a read-only `sqlite_master`
 * query. Callers handling per-request wrapped D1 bindings should prefer
 * {@link createCommentMetaTableProbe} so existence checks are cached per mount
 * / isolate instead of per wrapper object.
 */
export async function hasCommentMetaTable(db: RinD1Database): Promise<boolean> {
  const row = await db
    .prepare(
      "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'comment_client_meta' LIMIT 1",
    )
    .first();
  return Boolean(row);
}

export interface CommentMetaTableProbe {
  hasTable(db: RinD1Database): Promise<boolean>;
  markPresent(): void;
  markMissing(): void;
}

/**
 * Creates a per-mount/isolate positive cache and single-flight probe for
 * `comment_client_meta`. Keying on the mount lifecycle rather than the D1
 * wrapper object avoids repeated `sqlite_master` round-trips when the host
 * wraps D1 bindings in per-request session or provenance proxies.
 */
export function createCommentMetaTableProbe(): CommentMetaTableProbe {
  let present = false;
  let generation = 0;
  let inFlight: Promise<boolean> | null = null;

  return {
    hasTable(db: RinD1Database) {
      if (present) return Promise.resolve(true);
      if (inFlight) return inFlight;
      const genAtStart = generation;
      const task = hasCommentMetaTable(db)
        .then((exists) => {
          if (exists && generation === genAtStart) {
            present = true;
            return true;
          }
          return present;
        })
        .finally(() => {
          if (inFlight === task) {
            inFlight = null;
          }
        });
      inFlight = task;
      return task;
    },
    markPresent() {
      present = true;
    },
    markMissing() {
      generation += 1;
      present = false;
    },
  };
}

export function isMissingCommentMetaSchemaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /no such (?:table|column)/i.test(msg);
}

export async function withCommentMetaSchema<T>(
  db: RinD1Database,
  fn: () => Promise<T>,
): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (!isMissingCommentMetaSchemaError(err)) throw err;
    await ensureCommentMetaTables(db);
    return fn();
  }
}

export default COMMENT_META_MIGRATIONS;
