import type { RinD1Database } from "@openrin/contracts";
import { upsertSiteSettingsWithEpochBump } from "@openrin/core";
import {
  COMMENT_META_SETTING_KEY,
  type CommentMetaConfig,
  DEFAULT_COMMENT_META_CONFIG,
  normalizeCommentMetaConfig,
  parseCommentMetaConfigJson,
} from "../lib/types.ts";

export async function readCommentMetaConfig(db: RinD1Database): Promise<CommentMetaConfig> {
  const row = await db
    .prepare("SELECT value_json FROM site_settings WHERE key = ? LIMIT 1")
    .bind(COMMENT_META_SETTING_KEY)
    .first<{ value_json?: string }>();
  if (!row) return { ...DEFAULT_COMMENT_META_CONFIG };
  return parseCommentMetaConfigJson(row.value_json);
}

export async function writeCommentMetaConfig(
  db: RinD1Database,
  input: CommentMetaConfig,
): Promise<CommentMetaConfig> {
  const normalized = normalizeCommentMetaConfig(input);
  await upsertSiteSettingsWithEpochBump(db as unknown as D1Database, [
    {
      key: COMMENT_META_SETTING_KEY,
      value: normalized,
      isPublic: false,
    },
  ]);
  return normalized;
}
