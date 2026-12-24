import type { RinD1Database } from "@openrin/contracts";
import { isStoredJsonUnchanged, upsertSiteSettingsWithEpochBump } from "@openrin/core";
import { getActiveReadTraceDeps, traceJsonSettingRead } from "@openrin/server/input-provenance";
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
  const config = row
    ? parseCommentMetaConfigJson(row.value_json)
    : { ...DEFAULT_COMMENT_META_CONFIG };
  return traceJsonSettingRead(COMMENT_META_SETTING_KEY, config, getActiveReadTraceDeps(db));
}

export async function writeCommentMetaConfig(
  db: RinD1Database,
  input: CommentMetaConfig,
): Promise<CommentMetaConfig> {
  const normalized = normalizeCommentMetaConfig(input);
  const prev = await db
    .prepare("SELECT value_json FROM site_settings WHERE key = ? LIMIT 1")
    .bind(COMMENT_META_SETTING_KEY)
    .first<{ value_json?: string }>();
  if (isStoredJsonUnchanged(prev?.value_json ?? undefined, normalized)) {
    return normalized;
  }
  await upsertSiteSettingsWithEpochBump(db as unknown as D1Database, [
    {
      key: COMMENT_META_SETTING_KEY,
      value: normalized,
      isPublic: false,
    },
  ]);
  return normalized;
}
