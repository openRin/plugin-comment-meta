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

function isMissingSiteSettingsError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /no such table:\s*(?:main\.)?site_settings\b/i.test(msg);
}

export async function readCommentMetaConfig(db: RinD1Database): Promise<CommentMetaConfig> {
  let row: { value_json?: string } | null = null;
  try {
    row = await db
      .prepare("SELECT value_json FROM site_settings WHERE key = ? LIMIT 1")
      .bind(COMMENT_META_SETTING_KEY)
      .first<{ value_json?: string }>();
  } catch (err) {
    if (!isMissingSiteSettingsError(err)) throw err;
  }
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
  let prev: { value_json?: string } | null = null;
  try {
    prev = await db
      .prepare("SELECT value_json FROM site_settings WHERE key = ? LIMIT 1")
      .bind(COMMENT_META_SETTING_KEY)
      .first<{ value_json?: string }>();
  } catch (err) {
    if (!isMissingSiteSettingsError(err)) throw err;
  }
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
