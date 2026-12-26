import { Router, type RouterContext } from "@openrin/contracts/router";
import type { ServerEnv } from "@openrin/server";
import { requirePermission } from "@openrin/server/auth";
import { skipD1Bookmark } from "@openrin/server/d1-session";
import {
  isD1ReadOnlyOrQuotaError,
  localizedErrorPayload,
  validateJson,
} from "@openrin/server/errors";
import { type CommentMetaConfig, CommentMetaConfigSchema } from "../lib/types.ts";
import { withCommentMetaSchema } from "../migrations.ts";
import { registerCommentMetaServerErrors } from "./errors.ts";
import { readCommentMetaConfig, writeCommentMetaConfig } from "./storage.ts";

async function d1QuotaResponse(c: RouterContext<ServerEnv>) {
  skipD1Bookmark(c);
  return c.json(
    await localizedErrorPayload(c, "SERVICE_UNAVAILABLE", "common.d1QuotaExceeded"),
    503,
    { "X-Rin-Degraded": "d1-write-quota" },
  );
}

export function createCommentMetaRoutes() {
  registerCommentMetaServerErrors();
  const app = new Router<ServerEnv>();
  app.use("*", requirePermission("site:manage"));

  app.get("/config", async (c) => {
    const config = await readCommentMetaConfig(c.get("rawDb"));
    return c.json(config);
  });

  app.put(
    "/config",
    validateJson(CommentMetaConfigSchema, "commentMeta.invalidConfig"),
    async (c) => {
      const input = c.req.valid<CommentMetaConfig>("json");
      try {
        const saved = await writeCommentMetaConfig(c.get("rawDb"), input);
        return c.json(saved);
      } catch (err) {
        if (isD1ReadOnlyOrQuotaError(err)) {
          console.warn("[comment-meta] config save degraded due to D1 quota/read-only:", err);
          return d1QuotaResponse(c);
        }
        throw err;
      }
    },
  );

  app.post("/purge-ips", async (c) => {
    const db = c.get("rawDb");
    try {
      const result = await withCommentMetaSchema(db, async () => {
        const res = await db
          .prepare("UPDATE comment_client_meta SET ip_display = NULL WHERE ip_display IS NOT NULL")
          .run();
        return Number(res.meta?.changes ?? 0);
      });
      return c.json({ ok: true, purged: result });
    } catch (err) {
      if (isD1ReadOnlyOrQuotaError(err)) {
        console.warn("[comment-meta] purge-ips degraded due to D1 quota/read-only:", err);
        return d1QuotaResponse(c);
      }
      throw err;
    }
  });

  return app;
}
