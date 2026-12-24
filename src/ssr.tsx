import { defineSsrPlugin, type SsrRegistryService } from "@openrin/plugin-kernel/ssr";
import { getActiveReadTraceDeps, traceJsonSettingRead } from "@openrin/server/input-provenance";
import {
  buildPublicCommentMetaItems,
  COMMENT_META_EXTRAS_KEY,
  COMMENT_META_SETTING_KEY,
  COMMENT_META_TABLE_PROVENANCE,
  type CommentClientMetaRow,
  type CommentMetaItem,
  parseCommentMetaConfigJson,
} from "./lib/types.ts";

interface OptionalCacheService {
  registerTableProvenance?(rule: typeof COMMENT_META_TABLE_PROVENANCE): () => void;
}

export const commentMetaSsrPlugin = defineSsrPlugin({
  id: "comment-meta",
  inject: { required: ["ssr"], optional: ["cache"] },
  apply(ctx) {
    const ssr = ctx.require("ssr") as SsrRegistryService;

    if (typeof ctx.inject === "function") {
      ctx.inject(["cache"], (cacheCtx) => {
        const cache = cacheCtx.require("cache") as OptionalCacheService | undefined;
        if (cache?.registerTableProvenance) {
          cacheCtx.onDispose(cache.registerTableProvenance(COMMENT_META_TABLE_PROVENANCE));
        }
      });
    }

    ctx.onDispose(
      ssr.extendPageBatch("entry", ({ db, params }) => {
        const subQuery = typeof params.subQuery === "string" ? params.subQuery : undefined;
        const bindArgs = Array.isArray(params.bindArgs) ? params.bindArgs : undefined;
        if (!subQuery || !bindArgs) return null;
        const traceDeps = getActiveReadTraceDeps(db);

        return {
          statements: [
            db
              .prepare("SELECT value_json FROM site_settings WHERE key = ? LIMIT 1")
              .bind(COMMENT_META_SETTING_KEY),
            // Public SSR explicitly never selects ip_display and skips password-protected entries.
            db
              .prepare(
                `SELECT m.comment_id, m.os, m.browser, m.country, m.region, m.city FROM comment_client_meta m INNER JOIN comments c ON c.id = m.comment_id INNER JOIN entries e ON e.id = c.entry_id WHERE c.entry_id = ${subQuery} AND c.status = 'approved' AND e.password_hash IS NULL`,
              )
              .bind(...bindArgs),
          ],
          parse(results, state) {
            const cfgRow = results[0]?.results?.[0] as { value_json?: string } | undefined;
            const config = traceJsonSettingRead(
              COMMENT_META_SETTING_KEY,
              parseCommentMetaConfigJson(cfgRow?.value_json),
              traceDeps,
            );
            const rows = (results[1]?.results ?? []) as unknown as CommentClientMetaRow[];
            if (rows.length === 0) return;

            if (!state.extras || typeof state.extras !== "object") {
              state.extras = {};
            }
            const extras = state.extras as Record<string, unknown>;
            const existing = extras[COMMENT_META_EXTRAS_KEY];
            const byId: Record<number, CommentMetaItem[]> =
              existing && typeof existing === "object" && !Array.isArray(existing)
                ? { ...(existing as Record<number, CommentMetaItem[]>) }
                : {};

            for (const row of rows) {
              const publicItems = buildPublicCommentMetaItems(row, config);
              if (publicItems.length === 0) continue;
              const prev = Object.hasOwn(byId, row.comment_id) ? (byId[row.comment_id] ?? []) : [];
              byId[row.comment_id] = [...prev, ...publicItems];
            }

            extras[COMMENT_META_EXTRAS_KEY] = byId;
          },
        };
      }),
    );
  },
});

export default commentMetaSsrPlugin;
