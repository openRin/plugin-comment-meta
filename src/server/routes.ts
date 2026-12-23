import { Router } from "@openrin/contracts/router";
import type { ServerEnv } from "@openrin/server";
import { requirePermission } from "@openrin/server/auth";
import { validateJson } from "@openrin/server/errors";
import { type CommentMetaConfig, CommentMetaConfigSchema } from "../lib/types.ts";
import { withCommentMetaSchema } from "../migrations.ts";
import { registerCommentMetaServerErrors } from "./errors.ts";
import { readCommentMetaConfig, writeCommentMetaConfig } from "./storage.ts";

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
      const saved = await writeCommentMetaConfig(c.get("rawDb"), input);
      return c.json(saved);
    },
  );

  app.post("/purge-ips", async (c) => {
    const db = c.get("rawDb");
    const result = await withCommentMetaSchema(db, async () => {
      const res = await db
        .prepare("UPDATE comment_client_meta SET ip_display = NULL WHERE ip_display IS NOT NULL")
        .run();
      return Number(res.meta?.changes ?? 0);
    });
    return c.json({ ok: true, purged: result });
  });

  return app;
}
