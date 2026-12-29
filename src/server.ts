import { chunkArray } from "@openrin/db";
import { defineServerPlugin } from "@openrin/plugin-kernel/server";
import { isD1ReadOnlyOrQuotaError } from "@openrin/server/errors";
import { getActiveReadTraceDeps, traceJsonSettingRead } from "@openrin/server/input-provenance";
import {
  buildPublicCommentMetaItems,
  COMMENT_META_PLUGIN_ID,
  COMMENT_META_SETTING_KEY,
  COMMENT_META_TABLE_PROVENANCE,
  type CommentAdminMetaPayload,
  type CommentClientMetaRow,
  type CommentMetaItem,
  formatStoredIp,
  parseCommentMetaConfigJson,
} from "./lib/types.ts";
import { parseClientDevice } from "./lib/ua-parser.ts";
import {
  COMMENT_META_MIGRATIONS,
  COMMENT_META_OWNED_TABLES,
  createCommentMetaTableProbe,
  isMissingCommentMetaSchemaError,
  withCommentMetaSchema,
} from "./migrations.ts";
import { registerCommentMetaServerErrors } from "./server/errors.ts";
import { readCommentMetaConfig } from "./server/storage.ts";

registerCommentMetaServerErrors();

export { COMMENT_META_MIGRATIONS };

export const commentMetaServerPlugin = defineServerPlugin({
  id: COMMENT_META_PLUGIN_ID,
  name: "Commenter Geo & Device",
  version: "1.0.0",
  description:
    "Privacy-conscious commenter region, OS, and browser display with optional admin IP retention",
  defaultEnabled: true,
  ownedTables: COMMENT_META_OWNED_TABLES,
  migrations: COMMENT_META_MIGRATIONS,
  inject: { required: ["db", "router"], optional: ["cache"] },
  apply(ctx) {
    registerCommentMetaServerErrors();
    const dbService = ctx.require("db");
    const router = ctx.require("router");
    const tableProbe = createCommentMetaTableProbe();

    ctx.onDispose(
      router.lazy("/v1/admin/comment-meta", () =>
        import("./server/routes.ts").then((m) => m.createCommentMetaRoutes()),
      ),
    );

    ctx.inject(["cache"], (cacheCtx) => {
      const cache = cacheCtx.require("cache");
      if (cache.registerTableProvenance) {
        cacheCtx.onDispose(cache.registerTableProvenance(COMMENT_META_TABLE_PROVENANCE));
      }
    });

    ctx.on("comment:after-create", async (payload) => {
      if (payload.source === "admin" || !payload.request || !payload.commentId) return;

      const targetDb = payload.db ?? dbService.raw;
      const config = await readCommentMetaConfig(targetDb);
      const { os, browser } = parseClientDevice(payload.request);
      const country = payload.request.cf?.country?.trim().toUpperCase().slice(0, 8) || null;
      const region = payload.request.cf?.region?.trim().slice(0, 64) || null;
      const city = payload.request.cf?.city?.trim().slice(0, 64) || null;
      const ipDisplay = formatStoredIp(payload.request.ip, config.adminIpMode);
      const nowIso = new Date().toISOString();

      try {
        await withCommentMetaSchema(targetDb, async () => {
          await targetDb
            .prepare(
              "INSERT INTO comment_client_meta (comment_id, os, browser, country, region, city, ip_display, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(comment_id) DO UPDATE SET os = excluded.os, browser = excluded.browser, country = excluded.country, region = excluded.region, city = excluded.city, ip_display = excluded.ip_display",
            )
            .bind(payload.commentId, os, browser, country, region, city, ipDisplay, nowIso)
            .run();
        });
        tableProbe.markPresent();
      } catch (err) {
        if (isD1ReadOnlyOrQuotaError(err)) {
          console.warn("[comment-meta] skipping metadata write due to D1 quota/read-only:", err);
          return;
        }
        throw err;
      }

      if (payload.comment) {
        const publicItems = buildPublicCommentMetaItems(
          { os, browser, country, region, city },
          config,
        );
        if (publicItems.length > 0) {
          payload.comment.meta = [...(payload.comment.meta ?? []), ...publicItems];
        }
      }
    });

    ctx.on("comments:hydrate-batch-plan", async (payload) => {
      const uniqueIds = [
        ...new Set(payload.commentIds.filter((id) => Number.isInteger(id) && id > 0)),
      ];
      if (uniqueIds.length === 0) return;

      if (!(await tableProbe.hasTable(payload.db))) return;
      const chunks = chunkArray(uniqueIds, 80);
      payload.statements.push(
        payload.db
          .prepare("SELECT value_json FROM site_settings WHERE key = ? LIMIT 1")
          .bind(COMMENT_META_SETTING_KEY),
      );

      const cols =
        payload.scope === "admin"
          ? "comment_id, os, browser, country, region, city, ip_display"
          : "comment_id, os, browser, country, region, city";

      for (const chunk of chunks) {
        const placeholders = chunk.map(() => "?").join(", ");
        payload.statements.push(
          payload.db
            .prepare(
              `SELECT ${cols} FROM comment_client_meta WHERE comment_id IN (${placeholders})`,
            )
            .bind(...chunk),
        );
      }

      const stmtCount = 1 + chunks.length;
      const traceDeps = getActiveReadTraceDeps(payload.db);
      payload.applyResults.push((results, offset, comments) => {
        const cfgRow = results[offset]?.results?.[0] as { value_json?: string } | undefined;
        const config = traceJsonSettingRead(
          COMMENT_META_SETTING_KEY,
          parseCommentMetaConfigJson(cfgRow?.value_json),
          traceDeps,
        );
        const byId = new Map<number, CommentClientMetaRow>();

        for (let i = 1; i < stmtCount; i++) {
          const rows = (results[offset + i]?.results ?? []) as CommentClientMetaRow[];
          for (const row of rows) {
            byId.set(Number(row.comment_id), row);
          }
        }

        for (const comment of comments) {
          const id = Number(comment.id);
          const row = byId.get(id);
          if (!row) continue;

          const publicItems = buildPublicCommentMetaItems(row, config);
          if (publicItems.length > 0) {
            const existing = Array.isArray(comment.meta) ? (comment.meta as CommentMetaItem[]) : [];
            comment.meta = [...existing, ...publicItems];
          }

          if (payload.scope === "admin") {
            const existingMeta =
              comment.pluginMeta && typeof comment.pluginMeta === "object"
                ? (comment.pluginMeta as Record<string, unknown>)
                : {};
            const adminMeta: CommentAdminMetaPayload = {
              os: row.os ?? null,
              browser: row.browser ?? null,
              country: row.country ?? null,
              region: row.region ?? null,
              city: row.city ?? null,
              ipDisplay: row.ip_display ?? null,
            };
            comment.pluginMeta = { ...existingMeta, [COMMENT_META_PLUGIN_ID]: adminMeta };
          }
        }
        return stmtCount;
      });
    });

    ctx.on("comment:after-delete", async (payload) => {
      if (!payload.commentId) return;
      const targetDb = payload.db ?? dbService.raw;
      if (!(await tableProbe.hasTable(targetDb))) return;
      try {
        await targetDb
          .prepare("DELETE FROM comment_client_meta WHERE comment_id = ?")
          .bind(payload.commentId)
          .run();
      } catch (err) {
        if (isMissingCommentMetaSchemaError(err)) {
          tableProbe.markMissing();
          return;
        }
        if (isD1ReadOnlyOrQuotaError(err)) {
          console.warn("[comment-meta] skipping metadata delete due to D1 quota/read-only:", err);
          return;
        }
        throw err;
      }
    });

    ctx.on("comment:after-batch", async (payload) => {
      if (payload.action !== "delete" || !payload.commentIds?.length) return;
      const targetDb = payload.db ?? dbService.raw;
      const validIds = [
        ...new Set(payload.commentIds.filter((id) => Number.isInteger(id) && id > 0)),
      ];
      if (validIds.length === 0) return;
      if (!(await tableProbe.hasTable(targetDb))) return;
      const chunks = chunkArray(validIds, 80);
      try {
        for (const chunk of chunks) {
          const placeholders = chunk.map(() => "?").join(", ");
          await targetDb
            .prepare(`DELETE FROM comment_client_meta WHERE comment_id IN (${placeholders})`)
            .bind(...chunk)
            .run();
        }
      } catch (err) {
        if (isMissingCommentMetaSchemaError(err)) {
          tableProbe.markMissing();
          return;
        }
        if (isD1ReadOnlyOrQuotaError(err)) {
          console.warn(
            "[comment-meta] skipping batch metadata delete due to D1 quota/read-only:",
            err,
          );
          return;
        }
        throw err;
      }
    });
  },
});

export default commentMetaServerPlugin;
