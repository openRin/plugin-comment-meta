import type { AssertExactDictionary, FlattenDictionaryKeys } from "@openrin/i18n";
import { commentMetaAdmin as enAdmin } from "./dictionaries/en.ts";
import { commentMetaAdmin as jaAdmin } from "./dictionaries/ja.ts";
import { commentMetaAdmin as zhCNAdmin } from "./dictionaries/zh-CN.ts";
import { commentMetaAdmin as zhTWAdmin } from "./dictionaries/zh-TW.ts";

type _ExactZhCN = AssertExactDictionary<typeof enAdmin, typeof zhCNAdmin>;
type _ExactZhTW = AssertExactDictionary<typeof enAdmin, typeof zhTWAdmin>;
type _ExactJa = AssertExactDictionary<typeof enAdmin, typeof jaAdmin>;

export type _CommentMetaAdminParityChecked = [_ExactZhCN, _ExactZhTW, _ExactJa];
export type CommentMetaTranslationKey = FlattenDictionaryKeys<typeof enAdmin>;

type CommentMetaKeyMap = {
  readonly [K in CommentMetaTranslationKey]: true;
};

declare module "@openrin/i18n" {
  interface I18nKeyRegistry extends CommentMetaKeyMap {}
}

export const COMMENT_META_ADMIN_DICTIONARIES = {
  en: enAdmin,
  "zh-CN": zhCNAdmin,
  "zh-TW": zhTWAdmin,
  ja: jaAdmin,
} as const;
