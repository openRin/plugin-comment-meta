import type { AssertExactDictionary, FlattenDictionaryKeys } from "@openrin/i18n";
import { commentMetaAdmin as enRaw } from "./dictionaries/en.ts";
import { commentMetaAdmin as jaRaw } from "./dictionaries/ja.ts";
import { commentMetaAdmin as zhCNRaw } from "./dictionaries/zh-CN.ts";
import { commentMetaAdmin as zhTWRaw } from "./dictionaries/zh-TW.ts";

const enAdmin = { commentMeta: enRaw } as const;
const zhCNAdmin = { commentMeta: zhCNRaw } as const;
const zhTWAdmin = { commentMeta: zhTWRaw } as const;
const jaAdmin = { commentMeta: jaRaw } as const;

type _ExactZhCN = AssertExactDictionary<typeof enAdmin, typeof zhCNAdmin>;
type _ExactZhTW = AssertExactDictionary<typeof enAdmin, typeof zhTWAdmin>;
type _ExactJa = AssertExactDictionary<typeof enAdmin, typeof jaAdmin>;

export type _CommentMetaAdminParityChecked = [_ExactZhCN, _ExactZhTW, _ExactJa];
export type CommentMetaTranslationKey = FlattenDictionaryKeys<typeof enAdmin>;

export const COMMENT_META_ADMIN_DICTIONARIES = {
  en: enAdmin,
  "zh-CN": zhCNAdmin,
  "zh-TW": zhTWAdmin,
  ja: jaAdmin,
} as const;
