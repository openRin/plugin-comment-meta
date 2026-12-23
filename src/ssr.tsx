import { defineSsrPlugin, type SsrRegistryService } from "@openrin/plugin-kernel/ssr";
import {
  buildPublicCommentMetaItems,
  COMMENT_META_EXTRAS_KEY,
  COMMENT_META_SETTING_KEY,
  type CommentClientMetaRow,
  type CommentMetaItem,
  parseCommentMetaConfigJson,
} from "./lib/types.ts";

export const commentMetaSsrPlugin = defineSsrPlugin({
  id: "comment-meta",
  inject: ["ssr"],
  apply(ctx) {
    const ssr = ctx.require("ssr") as SsrRegistryService;

    ctx.onDispose(
      ssr.extendPageBatch("entry", ({ db, params }) => {
        const subQuery = typeof params.subQuery === "string" ? params.subQuery : undefined;
        const bindArgs = Array.isArray(params.bindArgs) ? params.bindArgs : undefined;
        if (!subQuery || !bindArgs) return null;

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
            const config = parseCommentMetaConfigJson(cfgRow?.value_json);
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
